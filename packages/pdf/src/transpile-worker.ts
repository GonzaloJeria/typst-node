/**
 * Worker thread entry: compiles Tailwind and converts HTML to the Typst IR
 * off the main thread, so a large or hostile document neither blocks the
 * event loop nor outlives its timeout (the worker is terminated). See
 * `TranspilePool`.
 */
import { parentPort } from "node:worker_threads";
import type { ComposeInput, TranspileOptions } from "@typdf/html-to-typst";
import { convertInput } from "./tailwind-input.js";

export interface TranspileJob {
  id: number;
  input: string | ComposeInput;
  options: TranspileOptions;
  tailwind?: { baseDir?: string | undefined } | undefined;
}

parentPort?.on("message", async ({ id, input, options, tailwind }: TranspileJob) => {
  try {
    const result = await convertInput(input, options, tailwind);
    parentPort!.postMessage({ id, ok: true, result });
  } catch (err) {
    const e = err as Error & { warnings?: string[]; limit?: string; max?: number; actual?: number };
    parentPort!.postMessage({ id, ok: false, error: { name: e.name, message: e.message, stack: e.stack, warnings: e.warnings, limit: e.limit, max: e.max, actual: e.actual } });
  }
});
