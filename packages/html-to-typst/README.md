# @typdf/html-to-typst

Transpiles HTML and CSS to [Typst](https://typst.app) source, with its own CSS
engine: cascade, specificity, inheritance, variables, `calc()`, paged media,
tables, flex and grid.

It powers [`@typdf/pdf`](https://www.npmjs.com/package/@typdf/pdf), which is
what you want to generate PDFs. Use this package directly to inspect or
post-process the generated Typst.

```ts
import { htmlToTypst } from "@typdf/html-to-typst";

const { source, warnings, assets } = htmlToTypst(html, { css: extraCss });
// source: Typst markup. assets: the images to give the compiler as files.
```

Every text run is emitted as a Typst string literal, so no HTML input can
inject Typst code. Anything that can't be rendered is reported in `warnings`.

Hosted HTML to PDF API: [typdf.dev](https://typdf.dev).

MIT © Gonzalo Jeria
