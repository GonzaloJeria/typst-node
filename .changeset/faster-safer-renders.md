---
"@typdf/html-to-typst": minor
"@typdf/pdf": minor
---

Faster renders and limits for untrusted HTML.

- Long tables render about 4x faster with half the Typst memory: only cells
  that can be a column's widest are measured, a line height shared by the
  cells is set once per table, and the Typst source is emitted once (it was
  emitted two or three times). Output PDFs are unchanged.
- Fix: Tailwind reused a compiler across documents, so each document got the
  CSS of every class seen before in the process (slower over time, classes
  mixed between documents). Each document now compiles on its own.
- `limits` (`maxHtmlBytes`, `maxCssBytes`, `maxDepth`, `maxElements`,
  `maxClasses`) fail a document with `InputLimitError`. Nesting is refused
  before parsing, past 256 levels by default.
- Absurd CSS lengths are clamped to 100 000 pt.
- Tailwind now runs in the transpile workers too; `transpileTimeoutMs`
  (`TranspileTimeoutError`), `transpileMemoryMb` (`TranspileMemoryError`) and
  `signal` stop a conversion by terminating its worker.
- `sidecar.maxMemoryMb` caps each Typst process (`TypstMemoryError`); the
  process is replaced and the others keep working.
- New `htmlToIr` and `composeToIr` convert without emitting the source.
