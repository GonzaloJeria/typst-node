import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { InputLimitError, TranspileError, type ComposeInput, type IrResult, type TranspileOptions } from "@typdf/html-to-typst";
import { convertInput } from "./tailwind-input.js";

/** What the renderer needs from a conversion (the Typst source is emitted later, once images are mapped). */
export type Transpiled = IrResult;

/** Conversion (Tailwind included) took longer than `transpileTimeoutMs`; its worker was stopped. */
export class TranspileTimeoutError extends Error {
  override name = "TranspileTimeoutError";
  constructor(readonly timeoutMs: number) {
    super(`HTML conversion exceeded ${timeoutMs} ms and was stopped`);
  }
}

/** Conversion ran out of the worker's memory (`transpileMemoryMb`); its worker was stopped. */
export class TranspileMemoryError extends Error {
  override name = "TranspileMemoryError";
}

export interface RunOptions {
  /** Compile Tailwind first, resolving `@import`s against `baseDir`. */
  tailwind?: { baseDir?: string | undefined } | undefined;
  /** Stop the conversion after this long (workers only; inline conversion cannot be interrupted). */
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

export interface TranspilePoolOptions {
  /** Worker threads; 0 converts on the calling thread. */
  size: number;
  /** V8 heap limit of each worker, in MB. Default: Node's. */
  memoryMb?: number | undefined;
}

interface Pending {
  id: number;
  input: string | ComposeInput;
  options: TranspileOptions;
  run: RunOptions;
  resolve(r: Transpiled): void;
  reject(e: Error): void;
}

interface Slot {
  worker: Worker;
  job?: Pending | undefined;
  timer?: NodeJS.Timeout | undefined;
  idleTimer?: NodeJS.Timeout | undefined;
  /** Why the worker is being terminated: becomes the job's error. */
  reason?: Error | undefined;
}

/** Workers left idle this long are stopped, so a quiet service holds no extra memory. */
const IDLE_MS = 30_000;

const WORKER_FILE = (() => {
  // Built package: dist/transpile-worker.js next to this module. Running from
  // source (tests) there is no compiled worker, and conversion stays inline.
  const file = fileURLToPath(new URL("./transpile-worker.js", import.meta.url));
  return existsSync(file) ? file : undefined;
})();

const TRANSPILE_KEYS = ["css", "rootFontSize", "strict", "genericFamilies", "fontAliases", "limits"] as const;

/** Only the transpiler's own options cross into the worker (asset resolvers and signals cannot). */
export function transpileOptions(o: TranspileOptions): TranspileOptions {
  const out: Record<string, unknown> = {};
  for (const k of TRANSPILE_KEYS) if (o[k] !== undefined) out[k] = o[k];
  return out as TranspileOptions;
}

/**
 * Converts HTML to Typst in worker threads: up to `size` documents at once,
 * without blocking the event loop. A conversion that exceeds its timeout or
 * the worker's memory is stopped by terminating its worker. Workers start on
 * demand and stop after 30 s idle. With `size` 0 (or no compiled worker) it
 * converts inline.
 */
export class TranspilePool {
  readonly size: number;
  readonly #memoryMb: number | undefined;
  readonly #slots: Slot[] = [];
  readonly #queue: Pending[] = [];
  #nextId = 1;
  #disposed = false;

  constructor(options: TranspilePoolOptions) {
    this.size = Math.max(0, Math.floor(options.size));
    this.#memoryMb = options.memoryMb;
  }

  get enabled(): boolean {
    return this.size > 0 && WORKER_FILE !== undefined;
  }

  /** Workers currently running (they stop when idle). */
  get workers(): number {
    return this.#slots.length;
  }

  run(input: string | ComposeInput, options: TranspileOptions, run: RunOptions = {}): Promise<Transpiled> {
    const opts = transpileOptions(options);
    if (!this.enabled || this.#disposed) return convertInput(input, opts, run.tailwind);
    if (run.signal?.aborted) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
      const job: Pending = { id: this.#nextId++, input, options: opts, run, resolve, reject };
      const onAbort = () => {
        const i = this.#queue.indexOf(job);
        if (i !== -1) {
          this.#queue.splice(i, 1);
          reject(abortError());
        } else {
          const slot = this.#slots.find((s) => s.job === job);
          if (slot) this.#stop(slot, abortError());
        }
      };
      run.signal?.addEventListener("abort", onAbort, { once: true });
      const done = <T>(fn: (v: T) => void) => (v: T) => {
        run.signal?.removeEventListener("abort", onAbort);
        fn(v);
      };
      job.resolve = done(resolve);
      job.reject = done(reject);
      this.#queue.push(job);
      this.#pump();
    });
  }

  async dispose(): Promise<void> {
    this.#disposed = true;
    for (const job of this.#queue.splice(0)) job.reject(new Error("Renderer disposed"));
    await Promise.all(
      this.#slots.splice(0).map((s) => {
        clearTimeout(s.idleTimer);
        clearTimeout(s.timer);
        s.job?.reject(new Error("Renderer disposed"));
        s.job = undefined;
        return s.worker.terminate();
      }),
    );
  }

  #pump(): void {
    while (this.#queue.length) {
      let slot = this.#slots.find((s) => !s.job && !s.reason);
      if (!slot && this.#slots.length < this.size) slot = this.#spawn();
      if (!slot) return;
      const job = this.#queue.shift()!;
      clearTimeout(slot.idleTimer);
      slot.job = job;
      slot.worker.ref();
      const target = slot;
      if (job.run.timeoutMs !== undefined) {
        const ms = job.run.timeoutMs;
        slot.timer = setTimeout(() => this.#stop(target, new TranspileTimeoutError(ms)), ms);
      }
      slot.worker.postMessage({ id: job.id, input: job.input, options: job.options, tailwind: job.run.tailwind });
    }
  }

  #spawn(): Slot {
    const worker = new Worker(WORKER_FILE!, this.#memoryMb ? { resourceLimits: { maxOldGenerationSizeMb: this.#memoryMb } } : {});
    const slot: Slot = { worker };
    worker.on("message", (msg: { id: number; ok: boolean; result?: Transpiled; error?: WorkerError }) => {
      const job = slot.job;
      if (!job || job.id !== msg.id || slot.reason) return;
      clearTimeout(slot.timer);
      slot.job = undefined;
      if (msg.ok) job.resolve(msg.result!);
      else job.reject(rebuild(msg.error!));
      this.#idle(slot);
      this.#pump();
    });
    worker.on("error", (err) => {
      const oom = (err as NodeJS.ErrnoException).code === "ERR_WORKER_OUT_OF_MEMORY";
      slot.reason ??= oom ? new TranspileMemoryError(`HTML conversion ran out of memory (${this.#memoryMb ?? "default"} MB) and was stopped`) : err;
    });
    worker.on("exit", (code) => this.#lost(slot, slot.reason ?? new Error(`Transpile worker exited with code ${code}`)));
    this.#slots.push(slot);
    return slot;
  }

  /** Terminates a busy worker: the only way to interrupt a synchronous conversion. */
  #stop(slot: Slot, reason: Error): void {
    if (slot.reason) return;
    slot.reason = reason;
    void slot.worker.terminate();
  }

  /** An idle worker does not keep the process alive, and stops after a while. */
  #idle(slot: Slot): void {
    slot.worker.unref();
    slot.idleTimer = setTimeout(() => {
      const i = this.#slots.indexOf(slot);
      if (i === -1 || slot.job) return;
      this.#slots.splice(i, 1);
      void slot.worker.terminate();
    }, IDLE_MS);
    slot.idleTimer.unref();
  }

  /** A stopped or crashed worker fails its job and is replaced on demand. */
  #lost(slot: Slot, err: Error): void {
    const i = this.#slots.indexOf(slot);
    if (i !== -1) this.#slots.splice(i, 1);
    clearTimeout(slot.idleTimer);
    clearTimeout(slot.timer);
    slot.job?.reject(err);
    slot.job = undefined;
    if (!this.#disposed) this.#pump();
  }
}

interface WorkerError {
  name: string;
  message: string;
  stack?: string;
  warnings?: string[];
  limit?: string;
  max?: number;
  actual?: number;
}

/** Restores the error classes callers check with `instanceof`. */
function rebuild(e: WorkerError): Error {
  if (e.name === "TranspileError") return new TranspileError(e.warnings ?? []);
  if (e.name === "InputLimitError") return new InputLimitError(e.limit as never, e.max!, e.actual);
  return Object.assign(new Error(e.message), { name: e.name, stack: e.stack });
}

function abortError(): Error {
  return Object.assign(new Error("HTML conversion aborted"), { name: "AbortError" });
}
