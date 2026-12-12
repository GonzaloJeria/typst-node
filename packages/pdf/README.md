# @typdf/pdf

HTML/CSS to PDF in Node.js **without Chromium**. HTML and CSS are transpiled to
[Typst](https://typst.app) and compiled by the official Typst engine: ~10 ms per
invoice, ~60 MB per worker, no headless browser.

```sh
npm install @typdf/pdf
```

That's it: the Typst engine comes with the package as a prebuilt binary for
Linux (x64/arm64, any distro including Alpine), macOS (x64/arm64) and Windows
(x64). No Chromium, no Typst install, no system packages.

On other platforms, or if optional dependencies were skipped, it falls back to
the official [`typst`](https://github.com/typst/typst/releases) CLI on the PATH.

## Hosted API

Don't want to run it yourself? [typdf.dev](https://typdf.dev) runs the same
engine as an HTTP API, with 100 free PDFs a month:

```sh
curl https://api.typdf.dev/v1/render \
  -H "Authorization: Bearer $TYPDF_KEY" \
  -H "Content-Type: application/json" \
  -d '{"html": "<h1 class=\"text-3xl font-bold\">Hello</h1>"}' \
  -o hello.pdf
```

See the [API reference](https://typdf.dev/docs) and the
[Node.js invoice guide](https://typdf.dev/guides/invoice-pdf-nodejs).

## Usage

```ts
import { htmlToPdf } from "@typdf/pdf";

const { pdf, warnings } = await htmlToPdf(
  `<div class="p-10">
     <h1 class="text-2xl font-bold text-indigo-600">Invoice 0042</h1>
     <p class="mt-2 text-slate-600">Thank you!</p>
   </div>`,
  { tailwind: true },
);
```

## Tailwind first

**Tailwind CSS v4 is bundled and is the recommended way to style documents.**
Nothing to install or configure: CSS is generated only for the classes the
HTML uses, and `@theme`, `@apply` and `@utility` work in your `<style>`.

- **Closest to Chrome.** Utility CSS is simple and predictable, which is what
  the engine reproduces best: the Tailwind test documents average 97 %
  pixel similarity with Chrome, and the invoice scores 100 %.
- **Mistakes are reported.** `warnings` lists misspelled classes, breakpoints
  wider than the page (`lg:` on A4) and states paper never has (`hover:`,
  `dark:`).
- **One file per template**, easy to store in a database, review and generate
  with AI tools. The Tailwind CDN `<script>` from a browser prototype is simply
  ignored.

Plain CSS and Bootstrap work too. For templates with variables (Handlebars,
from files or a database) use `createTemplates` (see [Templates](#templates)),
which enables Tailwind by default and adds a live preview.

For a server, create one renderer at startup:

```ts
import { PdfRenderer } from "@typdf/pdf";

const renderer = new PdfRenderer({
  sidecar: { processes: 2, timeoutMs: 15_000, fonts: [{ dir: "/app/fonts" }] },
  defaults: {
    tailwind: true,
    genericFamilies: { "sans-serif": ["Inter"] },
    assets: { baseDir: "/app/templates", allowRemote: true, allowedHosts: ["cdn.example.com"] },
  },
});
await renderer.warmup();

const { pdf } = await renderer.render({
  layout: {
    css: "body { font-family: sans-serif }",
    page: { size: "A4", margin: "22mm 18mm", header: '<img src="logo.svg">', footer: "Page {{page}} of {{pages}}" },
  },
  sections: [
    { html: coverHtml, css: coverCss, page: { margin: "0", header: false } },
    { html: termsHtml, css: "body { font-size: 8pt; columns: 2 }" },
  ],
});

process.on("SIGTERM", () => renderer.dispose());
```

`renderPages()` returns PNG or SVG pages for previews and visual tests.

## In production

The library reports what only it knows; your service decides what to do
with it:

- **Bounded queue:** `sidecar: { maxQueue: 50 }` refuses the excess at once
  with `TypstQueueFullError` (answer 503 and retry) instead of piling up
  documents in memory.
- **Health and load:** `renderer.stats()` returns `{ capacity, processes,
  running, queued, completed, failed, rejected }`.
- **Metrics:** every result has `timings: { transpileMs, assetsMs, compileMs,
  totalMs }` for your logger or metrics system.
- **Remote image cache:** `assets.resolve(src)` lets you return the bytes
  from your own cache.
- **Idle memory:** Typst processes stop after `sidecar.idleTimeoutMs` (60 s)
  without work and restart in ~50 ms on the next document.
- **Event loop:** `transpileWorkers: 1` converts large documents in a worker
  thread (~75 MB while alive, stopped when idle). Off by default.

### Untrusted HTML

When strangers send the HTML (a public API), bound every resource. Each
limit fails one document with a typed error, and the renderer keeps serving
the others:

```ts
const renderer = new PdfRenderer({
  // Tailwind and conversion off the main thread, where they can be stopped.
  transpileWorkers: 2,
  transpileMemoryMb: 256, // TranspileMemoryError
  sidecar: {
    processes: 2,
    maxMemoryMb: 600, // TypstMemoryError; the process is replaced
    maxQueue: 20, // TypstQueueFullError: answer 429/503
  },
  defaults: {
    timeoutMs: 10_000, // TypstTimeoutError
    transpileTimeoutMs: 5_000, // TranspileTimeoutError
    limits: {
      maxHtmlBytes: 512 * 1024, // InputLimitError
      maxCssBytes: 128 * 1024,
      maxElements: 20_000,
      maxClasses: 3_000,
      maxDepth: 256, // the default
    },
    // Remote images off (the default); never pass baseDir or allowPrivateNetwork.
    assets: { allowRemote: false },
  },
});
```

- **Nesting** past `maxDepth` is refused before parsing (the HTML parser is
  quadratic in depth); 256 is the default even without `limits`.
- **Absurd lengths** (`height: 1e9px`) are clamped to 100 000 pt (~35 m),
  so they cannot make Typst lay out a million pages.
- **Memory:** a 3000-row table needs ~480 MB in Typst; size `maxMemoryMb`,
  `maxElements` and the machine together (processes × `maxMemoryMb` plus
  ~300 MB for Node must fit in RAM).
- Timeouts and memory caps of the conversion need `transpileWorkers`: an
  inline conversion cannot be interrupted. The memory cap of Typst needs
  the sidecar backend (the CLI backend has none).

## What is supported

Cascade, specificity, inheritance and CSS variables; colors, gradients,
opacity; borders, radius, shadows, transforms; `position` (absolute, relative,
fixed, running headers); tables with rowspan/colspan; flex rows (with `justify-content` and `align-items`) and grids;
multi-column text; `height`/`min-height`; background images; `@page` size,
margins, backgrounds, margin boxes with page counters, named pages and `:first`;
`::before`/`::after`; lists; `line-height` and margins.

Unsupported CSS never disappears silently: every dropped declaration is listed
in `warnings`, and `strict: true` turns them into a `TranspileError`.

Images: inline `<svg>`, data URIs, files inside `assets.baseDir`, and (opt-in) HTTP(S) with SSRF
protection (private IPs blocked at connect time, host allowlist, size and time
limits).

## Fonts

CSS `sans-serif` and `system-ui` resolve to **Inter** (SIL OFL), shipped in this
package; `serif` and `monospace` use Libertinus Serif and DejaVu Sans Mono from
Typst. Renderers add the bundled fonts to the backend they create; for your own
backend, add `{ dir: bundledFontsDir }` to its fonts, or pass
`bundledFonts: false` to opt out.

## Templates

PDFs a partir de templates: HTML con Handlebars y **Tailwind CSS**, desde
archivos o desde tu base de datos, renderizados con Typst (sin Chromium).
Incluye una CLI con vista previa en vivo.

```sh
npm i @typdf/pdf
```

Tailwind CSS v4 viene incluido y activado: no hay nada más que instalar ni
configurar.

### En 1 minuto

```sh
npx typdf new factura     # crea templates/factura con un ejemplo
npx typdf dev             # abre la vista previa en http://127.0.0.1:3333
```

```ts
import { createTemplates } from "@typdf/pdf";

const templates = createTemplates({ source: "./templates" });
await templates.warmup();

const { pdf, warnings } = await templates.render("factura", { numero: "F-0001", cliente, items });
```

### Qué hace por ti

- **Handlebars** con escape automático de los datos, partials y helpers para
  dinero, fechas y números en español de Chile (configurables).
- **Tailwind incluido y activado por defecto**: genera el CSS solo de las
  clases que usa el template, con tu `@theme`, `@apply` y `@utility`. Si el
  HTML trae el `<script src="https://cdn.tailwindcss.com">` (hecho para el
  navegador), simplemente se quita: el CSS ya está generado.
- **Avisos de Tailwind**: clases mal escritas (`txt-red-500`), breakpoints que
  no caben en la página (`lg:` en A4) y estados que no existen en papel
  (`hover:`, `dark:`).
- **Google Fonts**: un `<link href="https://fonts.googleapis.com/css2?family=Roboto…">`
  descarga la fuente en TTF y la usa.
- **HTML del navegador tal cual**: los `<script>` se quitan (con aviso), los
  `<link rel="stylesheet">` locales se incrustan y las imágenes relativas se
  resuelven contra la carpeta del template.
- **Encabezado y pie de página** con número de página, también con variables
  (`{{cliente.nombre}} · {{page}}/{{pages}}`).

### Templates desde la base de datos

Un template es un objeto. Guárdalo como quieras (una fila, un documento) y
entrégalo con `source`:

```ts
import { createTemplates } from "@typdf/pdf";

const templates = createTemplates({
  // Se llama en cada render: lee la versión actual de la base de datos.
  source: async (nombre) => {
    const row = await db.plantillas.findOne({ nombre });
    return row && { html: row.html, css: row.css, page: row.page };
  },
});

const { pdf } = await templates.render("orden-de-compra", datos);
```

Si ya tienes el template cargado, pásalo directamente:

```ts
const { pdf } = await templates.render({ html: row.html, css: row.css }, datos);
```

El Handlebars compilado y el compilador de Tailwind se guardan en caché según
el contenido del template. Leer el template en cada request es barato, y
cuando cambia en la base de datos se usa la versión nueva sin reiniciar.

| Campo | Qué es |
|---|---|
| `html` | HTML con `{{variables}}`: un documento completo o un fragmento |
| `css` | CSS del template (con Tailwind puede usar `@theme`, `@apply`…) |
| `page` | `{ size, margin, background, border, padding, header, footer }`, ver abajo |
| `partials` | `{ nombre: "<html>" }` para `{{> nombre}}` |
| `sample` | datos de ejemplo, para la vista previa y `check` |
| `tailwind` | `true` (por defecto), `false` para templates de CSS puro, o `"auto"` |
| `baseDir` | carpeta para imágenes, fuentes y hojas de estilo relativas |

Para ver y probar templates de la base de datos con la CLI, crea un módulo que
exporte la fuente:

```js
// plantillas.mjs
import { db } from "./db.mjs";
export default {
  get: async (nombre) => db.plantillas.findOne({ nombre }),
  list: async () => (await db.plantillas.find()).map((p) => p.nombre),
};
```

```sh
npx typdf dev --source plantillas.mjs
npx typdf check --source plantillas.mjs
```

### Templates en archivos

```
templates/
  _partials/firma.html        partials compartidos: {{> firma}}
  factura/
    template.html             (o index.html)
    style.css                 opcional
    data.json                 datos de ejemplo (vista previa y check)
    template.json             opcional: { "page": { … } } ("tailwind": false para CSS puro)
    partials/linea.html       partials solo de este template
    logo.png                  imágenes y fuentes, relativas a la carpeta
  informes/mensual/…          se pueden anidar: templates.render("informes/mensual", …)
```

Los archivos se leen en cada render, así que los cambios se ven sin reiniciar.

### Página, encabezado y pie

```json
{
  "page": {
    "size": "A4",
    "margin": "15mm 15mm 20mm",
    "header": "<img src='logo.png' style='height: 10mm'>",
    "footer": "<div style='text-align: right; font-size: 8pt'>{{empresa.nombre}} · Página {{page}} de {{pages}}</div>"
  }
}
```

- **Alineación:** el encabezado y el pie ocupan todo el ancho y están
  centrados por defecto; el HTML decide (`text-left`, `flex justify-between`).
- **Altura:** si el encabezado no cabe en el margen, el margen crece solo.
- **Marco en cada hoja:** `"border": "1px solid #333", "padding": "4mm"` en
  `page` (alrededor del contenido), o `<div class="fixed inset-[4mm] border">`
  dentro del encabezado (alrededor de la hoja completa).

Lo mismo se puede hacer con CSS: `@page { size: A4; margin: 15mm }`. Sin
`@page { margin }` ni `page`, la página no tiene margen, como en el
`page.pdf()` de Puppeteer. En ese caso el diseño lo controla el padding del
HTML.

### Helpers

| Helper | Ejemplo | Resultado |
|---|---|---|
| `money` | `{{money total}}` · `{{money total "USD"}}` | `$1.234.567` · `US$10,50` |
| `number` | `{{number 1234.5}}` · `{{number x 2}}` | `1.234,5` · `3,00` |
| `percent` | `{{percent 0.1896}}` | `18,96 %` |
| `date` | `{{date fecha "dd/MM/yyyy"}}` · `{{date fecha "d 'de' MMMM 'de' yyyy"}}` · `{{date fecha "long"}}` | `05/03/2026` · `5 de marzo de 2026` |
| `upper` `lower` `capitalize` | `{{upper nombre}}` | |
| `default` | `{{default telefono "—"}}` | |
| `join` | `{{join etiquetas ", "}}` | |
| `eq` `ne` `gt` `gte` `lt` `lte` `and` `or` `not` | `{{#if (gt total 0)}}…{{/if}}` | |
| `add` `sub` `mul` `div` `round` | `{{money (mul cantidad precio)}}` | |
| `sum` | `{{money (sum items "total")}}` | suma un campo de una lista |
| `inc` | `{{inc @index}}` | numeración desde 1 |

**Fechas sin hora.** Un día del calendario se muestra siempre en ese día,
con cualquier zona horaria: `"2026-10-02"` o un `Date` a medianoche UTC (como
guarda la base de datos un campo de solo fecha) sale `02/10/2026`. Una fecha
con hora usa `timeZone`.

`{{valor}}` escapa el HTML; `{{{valor}}}` lo inserta sin escapar (solo para HTML
en el que confías). Formato y zona horaria se configuran con
`createTemplates({ locale: "es-CL", currency: "CLP", timeZone: "America/Santiago" })`.
Para agregar tus propios helpers usa `helpers: { iva: (n) => n * 0.19 }`.

### Opciones

```ts
createTemplates({
  source: "./templates",            // carpeta, función (nombre) => template, o { get, list }
  tailwind: true,                   // false: templates de CSS puro, sin el reset de Tailwind
  googleFonts: true,                // descargar fuentes de <link> a Google Fonts
  helpers: {},                      // helpers propios
  partials: {},                     // partials para todos los templates
  strictData: false,                // true: error si falta una variable en los datos
  locale: "es-CL", currency: "CLP", timeZone: undefined,
  renderer,                         // un PdfRenderer existente, o:
  rendererOptions: {                // opciones del renderer (ver PdfRenderer arriba)
    sidecar: { processes: 2, timeoutMs: 15_000, maxQueue: 50 }, // maxQueue: rechaza el exceso con TypstQueueFullError
    defaults: { assets: { allowRemote: true, allowedHosts: ["cdn.miempresa.com"] } },
  },
});
```

| Método | Devuelve |
|---|---|
| `render(nombreOTemplate, datos?, opciones?)` | `{ pdf, warnings, timings, diagnostics, html, css, source }` |
| `renderPages(nombreOTemplate, datos?, { format, ppi })` | una imagen PNG/SVG por página (miniaturas) |
| `html(nombreOTemplate, datos?)` | el HTML y CSS finales, sin generar el PDF |
| `list()` | nombres de los templates de la fuente |
| `warmup()` / `dispose()` | arrancar y cerrar los procesos de Typst |
| `stats()` | carga actual (`processes`, `running`, `queued`, totales), para un health check |

Sin `datos`, se usan los datos de ejemplo del template (`sample` o `data.json`).

### CLI

```
typdf new <nombre> [--plain]     crea templates/<nombre> (Tailwind; --plain: CSS simple)
typdf dev [--port 3333]          vista previa en vivo
typdf render <nombre> [--data datos.json] [--out archivo.pdf]
typdf check [--strict]           renderiza todo con data.json y lista los warnings (útil en CI)

--dir <carpeta>     carpeta de templates (por defecto ./templates)
--source <módulo>   fuente de templates propia (base de datos, API…)
```

**La vista previa** muestra el PDF real junto al mismo HTML en el navegador,
la lista de warnings y los datos como JSON editable. Al cambiar un archivo o
editar los datos, se vuelve a renderizar. El navegador muestra la versión de
pantalla, así que las reglas `@media print` solo se ven en el PDF.

### Tailwind para PDFs

**Recomendamos escribir los templates con Tailwind** (viene activado):

- **El PDF sale como en Chrome.** El CSS que genera Tailwind es predecible
  (una clase, una propiedad, sin selectores complejos), justo lo que el motor
  reproduce mejor: las plantillas Tailwind de prueba promedian 97 % de
  similitud con Chrome y la factura llega a 100 %.
- **Los errores se ven antes de producción.** Una clase mal escrita no da
  error en el navegador, pero aquí aparece en `warnings`, y
  `typdf check --strict` lo detiene en CI.
- **Un template es un solo HTML.** Fácil de guardar en una fila de la base de
  datos, revisar en un PR, editar sin afectar a otros documentos y generar
  con IA o copiar desde un diseño de Tailwind UI.
- **El equipo ya lo conoce.** No hace falta aprender qué CSS soporta el
  motor: las utilidades de Tailwind están probadas.

`typdf new` crea los templates con Tailwind. Para CSS puro existe
`--plain` o `tailwind: false`.

Lo que conviene saber:

- **El ancho de la página es la pantalla.** Una hoja A4 vertical mide 794 px:
  aplican `sm:` (640 px) y `md:` (768 px), pero no `lg:` ni `xl:`. Diseña
  *mobile first* sin prefijo o con `md:`. En A4 horizontal (1123 px) también
  aplica `lg:`. El tamaño se toma de `page.size` o de `@page { size }`.
- **`print:` siempre aplica** (`print:hidden`, `print:text-black`): sirve para
  reutilizar en el PDF un HTML que también se muestra en pantalla.
- **`hover:`, `focus:`, `dark:` y similares nunca aplican**, y lo avisan.
- **Tema propio** en el CSS del template, con `@theme { --color-marca: #0f766e; --font-sans: Marca, sans-serif; }`,
  y componentes con `@apply` o `@utility`. Las fuentes `font-sans`,
  `font-serif` y `font-mono` usan las fuentes del PDF (Inter, Libertinus
  Serif, DejaVu Sans Mono) salvo que las cambies.
- **No se soportan `@plugin` ni `tailwind.config.js`**, porque no se ejecuta
  JavaScript: todo se configura en CSS. Si un template lo usa, el error lo
  explica.
- **CSS puro:** usa `tailwind: false` (en el template o en `createTemplates`).
  Así no se aplica el *preflight* de Tailwind, que quita márgenes y tamaños
  por defecto de `h1`, `p`, listas, etc.

### Seguridad

- **Datos:** `{{valor}}` escapa el HTML; usa `{{{valor}}}` solo con HTML en el
  que confías. Handlebars no permite acceder a propiedades del prototipo.
- **Templates desde la base de datos:** son código (HTML/CSS), trátalos como
  tal. Las rutas relativas (imágenes, `<link>`, `@import`) no salen de
  `baseDir`; sin `baseDir`, los archivos locales se rechazan. Las imágenes
  remotas siguen las reglas de `assets` (desactivadas por defecto, con
  protección SSRF).
- **Google Fonts:** solo se descargan hojas de `fonts.googleapis.com` y
  archivos de `fonts.gstatic.com`, de hasta 10 MB.
- **`typdf dev`** escucha solo en `127.0.0.1`, rechaza otros nombres de
  host (DNS rebinding) y muestra el HTML sin ejecutar scripts. No lo expongas
  en un servidor.

### Buenas prácticas

- **Usa Tailwind** y revisa los avisos: una clase mal escrita no genera CSS y
  no da error en el navegador, pero aquí aparece en `warnings`. Deja el CSS
  propio para `@theme` (colores y fuentes de tu marca) y `@utility`.
- **No nombres campos como un helper** (`number`, `date`, `money`, `sum`…):
  `{{number}}` llama al helper, no al campo, y no muestra nada. La librería
  lo avisa en `warnings`; usa otro nombre (`folio`) o `{{this.number}}`.
- **Margen en la página, no en el HTML.** Con `page.margin` (o
  `@page { margin }`) todas las páginas lo tienen; un `p-10` en el contenedor
  solo separa el inicio y el final del documento. En tablas largas, agrega
  `break-inside-avoid` al bloque de totales.
- **Que el cierre no quede solo en una página.** Pon los subtotales en un
  segundo `<tbody>` y agrega `break-before-avoid` al bloque de total y firma
  que sigue a la tabla: si no cabe, se lleva las últimas filas del detalle a
  la página siguiente en vez de quedar solo.
- **Diseña mirando la vista previa** (`typdf dev`), no el navegador: el PDF
  es lo que verá tu usuario.
- **Calcula en los datos, presenta en el template.** Totales, impuestos y
  textos condicionales complejos quedan más claros en tu código. El template
  solo los formatea.
- **Corre `typdf check --strict` en CI** para detectar CSS no soportado
  antes de desplegar.
- **Usa `allowedHosts`** si los templates cargan imágenes remotas.

Para producción (cola acotada, health check, métricas, caché de imágenes),
ver [qué pone la librería y qué pone tu servicio](https://github.com/GonzaloJeria/typst-node#qué-pone-la-librería-y-qué-pone-tu-servicio).

## Low-level compiler

Compile [Typst](https://typst.app) to PDF, PNG or SVG from Node.js. No runtime
dependencies; two interchangeable backends:

- `CliBackend`: runs the official `typst` binary once per document.
- `SidecarBackend`: keeps [`typst-sidecar`](https://github.com/GonzaloJeria/typst-node/tree/main/crates/typst-sidecar)
  processes alive between documents (several times faster). The binary is
  installed automatically through a platform-specific optional dependency
  (`@typdf/sidecar-<platform>-<arch>`); `resolveSidecarBinary()` finds it.

```ts
import { SidecarBackend } from "@typdf/pdf";

const typst = new SidecarBackend({ processes: 4, timeoutMs: 10_000 });
const { pdf, warnings } = await typst.compile({
  source: '#image("logo.png", width: 3cm)\n= Hello #sys.inputs.name',
  files: new Map([["logo.png", logoBytes]]),
  inputs: { name: "Ada" },
});
await typst.dispose();
```

Both backends support virtual files, extra fonts, `sys.inputs`, timeouts,
`AbortSignal`, bounded concurrency and structured diagnostics.

## License

MIT © Gonzalo Jeria
