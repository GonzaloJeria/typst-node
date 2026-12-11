// Resource benchmark: time, CPU and peak memory per document, per stage.
//
//   pnpm build && node packages/pdf/bench/resources.mjs [--out run.json] [--compare base.json] [--only name,...]
//
// Linux only (reads /proc). Needs the typst-sidecar binary (`pnpm sidecar:build`
// or TYPST_SIDECAR_PATH). Each document gets a fresh sidecar process, so its
// VmHWM (peak resident memory) belongs to that document alone.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PdfRenderer, SidecarBackend, bundledFontsDir } from "../dist/index.js";
import { corpus } from "./corpus.mjs";

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1]; };
const only = flag("--only")?.split(",");
const runs = Number(flag("--runs") ?? 5);

const CLK_TCK = 100;
function procStats(pid) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const cpuMs = ((Number(fields[11]) + Number(fields[12])) * 1000) / CLK_TCK;
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  const kb = (key) => Number(new RegExp(`${key}:\\s+(\\d+)`).exec(status)?.[1] ?? 0);
  return { cpuMs, hwmMb: kb("VmHWM") / 1024, rssMb: kb("VmRSS") / 1024 };
}

function sidecarPid() {
  for (const pid of readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      if (ppid === process.pid && stat.includes("(typst-sidecar)")) return Number(pid);
    } catch {}
  }
  throw new Error("typst-sidecar process not found");
}

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];

const results = {};
for (const doc of corpus()) {
  if (only && !only.includes(doc.name)) continue;
  const backend = new SidecarBackend({ processes: 1, fonts: [{ dir: bundledFontsDir }], idleTimeoutMs: 0, timeoutMs: 120_000 });
  await backend.warmup();
  const pid = sidecarPid();
  const base = procStats(pid);
  const renderer = new PdfRenderer({ backend, defaults: doc.options ?? {} });

  const t = { transpile: [], compile: [], total: [] };
  let res;
  const cpu0 = process.cpuUsage();
  for (let i = 0; i < runs; i++) {
    res = await renderer.render(doc.html);
    t.transpile.push(res.timings.transpileMs);
    t.compile.push(res.timings.compileMs);
    t.total.push(res.timings.totalMs);
  }
  const nodeCpu = process.cpuUsage(cpu0);
  const after = procStats(pid);
  await renderer.dispose();
  await backend.dispose();

  const pages = (Buffer.from(res.pdf).toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  results[doc.name] = {
    pages,
    transpileMs: median(t.transpile),
    compileMs: median(t.compile),
    totalMs: median(t.total),
    typstCpuMs: (after.cpuMs - base.cpuMs) / runs,
    nodeCpuMs: (nodeCpu.user + nodeCpu.system) / 1000 / runs,
    typstPeakMb: after.hwmMb,
    typstIdleMb: base.rssMb,
    pdfKb: res.pdf.length / 1024,
    sourceKb: res.source.length / 1024,
  };
}

const cols = ["pages", "transpileMs", "compileMs", "totalMs", "typstCpuMs", "nodeCpuMs", "typstPeakMb", "pdfKb", "sourceKb"];
const fmt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const baseline = flag("--compare") && JSON.parse(readFileSync(flag("--compare"), "utf8"));
console.log(["doc".padEnd(18), ...cols.map((c) => c.padStart(baseline ? 20 : 12))].join(""));
for (const [name, r] of Object.entries(results)) {
  const cells = cols.map((c) => {
    const b = baseline?.[name]?.[c];
    if (b === undefined) return fmt(r[c]).padStart(baseline ? 20 : 12);
    const pct = b ? ((r[c] - b) / b) * 100 : 0;
    return `${fmt(r[c])} (${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%)`.padStart(20);
  });
  console.log([name.padEnd(18), ...cells].join(""));
}
console.log(`\nnode rss ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB, runs per doc ${runs}`);
if (flag("--out")) writeFileSync(path.resolve(flag("--out")), JSON.stringify(results, null, 2));
