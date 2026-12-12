# typdf

**HTML and Tailwind CSS to PDF without a headless browser.**
typdf converts HTML and CSS to [Typst](https://typst.app) and compiles it with
the official Typst engine: about 10 ms per invoice, about 60 MB per worker, and
output that matches Chrome's print to 95–100 % on our test documents.

```sh
npm install @typdf/pdf
```

```ts
import { htmlToPdf } from "@typdf/pdf";

const { pdf, warnings } = await htmlToPdf(
  `<h1 class="text-3xl font-bold text-indigo-600">Invoice 0042</h1>`,
  { tailwind: true },
);
```

**Hosted API:** [typdf.dev](https://typdf.dev) runs the same engine as an HTTP
API, with 100 free PDFs a month. See the [API reference](https://typdf.dev/docs).

## Packages

| Package | What it is |
|---|---|
| [`@typdf/pdf`](packages/pdf) | **The one you install.** `htmlToPdf`, `PdfRenderer`, Handlebars + Tailwind templates, the `typdf` CLI with live preview, and the Typst compiler backends. |
| [`@typdf/html-to-typst`](packages/html-to-typst) | The HTML/CSS → Typst transpiler, with its own CSS engine (cascade, `@page`, tables, flex, grid). |
| [`typst-sidecar`](crates/typst-sidecar) | A Rust binary on the official Typst crates that compiles documents without restarting between them. |
| `@typdf/sidecar-<platform>-<arch>` | The prebuilt sidecar for each platform, installed automatically as an optional dependency. |

## Performance

Independent benchmark by a team that migrated a payroll service from
Puppeteer (4-core arm64, browser kept warm, same Tailwind template):

| Document | Median latency | PDFs/s | Peak memory |
|---|---|---|---|
| 50 rows | **62 ms** vs 214 ms | **15.0** vs 4.7 | **313 MB** vs 1,278 MB |
| 300 rows | **224 ms** vs 516 ms | **4.4** vs 1.9 | **435 MB** vs 1,341 MB |

Puppeteer still wins p95 on long tables requested in parallel. Details and the
Chrome fidelity scores are in the [full guide](docs/guia.md) (Spanish).

## Development

Requires Node ≥ 20.19 and pnpm 10. The official
[`typst`](https://github.com/typst/typst/releases) binary on the `PATH` (or in
`TYPST_PATH`) enables the integration tests.

```sh
pnpm install
pnpm test         # all packages
pnpm typecheck
pnpm build        # ESM + CJS + .d.ts
pnpm test:chrome  # fidelity against Chromium (needs Chromium; not in CI)
```

- **Visual regression:** test fixtures are rendered and compared pixel by pixel
  with goldens. Accept an intended change with `UPDATE_VISUAL=1 pnpm test`.
- **Releases:** record changes with `pnpm changeset`, apply them with
  `pnpm changeset version`, then run **Actions → Release**, which builds the
  sidecar for every platform and publishes to npm.

## License

MIT © Gonzalo Jeria
