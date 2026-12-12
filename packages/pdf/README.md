# @typdf/pdf

**HTML and Tailwind CSS to PDF in Node.js, without a headless browser.**
HTML and CSS are converted to [Typst](https://typst.app) and compiled by the
official Typst engine: about 10 ms per invoice, about 60 MB per worker.

```sh
npm install @typdf/pdf
```

The Typst engine ships as a prebuilt binary for Linux (x64/arm64, including
Alpine), macOS (x64/arm64) and Windows (x64). No Chromium, no system packages.

> **Prefer an API?** [typdf.dev](https://typdf.dev) runs this engine as a
> hosted HTTP API, with 100 free PDFs a month. See the
> [API reference](https://typdf.dev/docs).

## Quick start

```ts
import { htmlToPdf } from "@typdf/pdf";

const { pdf, warnings } = await htmlToPdf(
  `<div class="p-10">
     <h1 class="text-2xl font-bold text-indigo-600">Invoice 0042</h1>
     <p class="mt-2 text-slate-600">Thank you for your business.</p>
   </div>`,
  { tailwind: true },
);
// pdf: Uint8Array. warnings: everything that was approximated or dropped.
```

## Why typdf

- **Fast and light.** No browser to start or keep warm. In an independent
  benchmark against Puppeteer, a typical 50-row document rendered 3.5× faster
  with 4× less memory.
- **Looks like Chrome.** The Tailwind test documents average 97 % pixel
  similarity with Chrome's print output; the invoice scores 100 %.
- **Tailwind CSS v4 built in.** CSS is generated only for the classes you use.
  `@theme`, `@apply` and `@utility` work. Nothing to install or configure.
- **Nothing fails silently.** Unsupported CSS, misspelled classes and
  breakpoints wider than the page are listed in `warnings`. `strict: true`
  turns them into errors.
- **Safe with untrusted HTML.** Documents can't reach the network or the file
  system unless you allow it, and every resource can be bounded.

## In a server

Create one renderer at startup and reuse it:

```ts
import { PdfRenderer } from "@typdf/pdf";

const renderer = new PdfRenderer({
  sidecar: { processes: 2, timeoutMs: 15_000, maxQueue: 50 },
  defaults: { tailwind: true },
});
await renderer.warmup();

const { pdf, timings } = await renderer.render({
  layout: {
    page: { size: "A4", margin: "20mm", footer: "Page {{page}} of {{pages}}" },
  },
  sections: [
    { html: coverHtml, page: { margin: "0", footer: false } },
    { html: bodyHtml },
  ],
});

process.on("SIGTERM", () => renderer.dispose());
```

- `page`: `size` (`A4`, `Letter`, `"210mm 297mm"`), `margin`, `background`,
  `border`, `padding`, `header` and `footer` (HTML, with `{{page}}` and
  `{{pages}}`).
- `renderer.stats()` reports load for health checks; every result includes
  `timings` for your metrics.
- `maxQueue` refuses excess work at once with `TypstQueueFullError`, so you can
  answer 503 instead of piling up documents in memory.
- `renderPages()` returns PNG or SVG pages for previews and visual tests.

### Untrusted HTML

For a public endpoint, bound every resource. Each limit fails one document
with a typed error and the renderer keeps serving the rest:

```ts
const renderer = new PdfRenderer({
  transpileWorkers: 2,      // conversion off the main thread, so it can be stopped
  transpileMemoryMb: 256,
  sidecar: { processes: 2, maxMemoryMb: 600, maxQueue: 20 },
  defaults: {
    timeoutMs: 10_000,
    transpileTimeoutMs: 5_000,
    limits: { maxHtmlBytes: 512 * 1024, maxCssBytes: 128 * 1024, maxElements: 20_000, maxClasses: 3_000 },
    assets: { allowRemote: false }, // the default
  },
});
```

## Templates

`createTemplates` renders Handlebars + Tailwind templates from files or from
your database, with a live preview CLI.

```sh
npx typdf new invoice   # creates templates/invoice with an example
npx typdf dev           # live preview at http://127.0.0.1:3333
```

```ts
import { createTemplates } from "@typdf/pdf";

const templates = createTemplates({ source: "./templates" });
// Or from a database: source: async (name) => db.templates.findOne({ name })

const { pdf } = await templates.render("invoice", { number: "0042", customer, items });
```

- Data is HTML-escaped (`{{value}}`); helpers for money, numbers, percentages
  and dates, with configurable `locale`, `currency` and `timeZone`.
- Templates are cached by content, so a template edited in the database is
  picked up without a restart.
- `typdf check --strict` renders every template with its sample data and fails
  on warnings: useful in CI.

## What's supported

Cascade, specificity, inheritance and CSS variables; colors, gradients,
opacity; borders, radius, shadows, transforms; `position` (absolute, relative,
fixed, running headers); tables with rowspan/colspan and repeated headers; flex
and grid; multi-column text; `@page` sizes, margins, margin boxes, page
counters, named pages and `:first`; `::before`/`::after`; page breaks.

**Images:** inline `<svg>`, `data:` URIs, files inside `assets.baseDir`, and,
opt-in, HTTP(S) with SSRF protection.

**Fonts:** `sans-serif` is Inter (bundled), `serif` is Libertinus Serif,
`monospace` is DejaVu Sans Mono. Add your own with `sidecar: { fonts: [{ dir }] }`, or load
Google Fonts from a `<link>` in templates.

**Not supported:** JavaScript (generate the HTML on your server), and
`tailwind.config.js` or `@plugin` (configure Tailwind in CSS instead).

## Low-level compiler

The Typst compiler is exported too, for Typst source you write yourself:

```ts
import { SidecarBackend } from "@typdf/pdf";

const typst = new SidecarBackend({ processes: 4, timeoutMs: 10_000 });
const { pdf } = await typst.compile({
  source: '#image("logo.png", width: 3cm)\n= Hello #sys.inputs.name',
  files: new Map([["logo.png", logoBytes]]),
  inputs: { name: "Ada" },
});
await typst.dispose();
```

`SidecarBackend` keeps Typst processes alive between documents; `CliBackend`
runs the official `typst` binary once per document.

## Links

- [typdf.dev](https://typdf.dev): hosted API, guides and templates
- [Source and full guide](https://github.com/GonzaloJeria/typst-node)
- [Issues](https://github.com/GonzaloJeria/typst-node/issues)

## License

MIT © Gonzalo Jeria
