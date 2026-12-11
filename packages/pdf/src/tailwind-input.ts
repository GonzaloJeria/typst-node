import { checkBytes, composeToIr, htmlToIr, InputLimitError, type ComposeInput, type IrResult, type TranspileOptions } from "@typdf/html-to-typst";
import { classCandidates, tailwindCss } from "./tailwind.js";

type RenderInput = string | ComposeInput;

/** Moves `<style>` blocks out of the HTML, so their CSS can go through Tailwind. */
function takeStyles(html: string): { html: string; css: string[] } {
  const css: string[] = [];
  const rest = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_, body: string) => (css.push(body), ""));
  return { html: rest, css };
}

/** Compiles Tailwind into the CSS of the document, or of each section. */
export async function withTailwind(input: RenderInput, opts: TranspileOptions & { baseDir?: string | undefined }): Promise<{ input: RenderInput; opts: TranspileOptions; warnings: string[] }> {
  const { baseDir, ...transpile } = opts;
  // The document's own CSS counts against `maxCssBytes`; what Tailwind generates from it does not.
  const { maxCssBytes, ...limits } = transpile.limits ?? {};
  const checked = { ...transpile, ...(transpile.limits ? { limits } : {}) };
  const own = (css: string) => (checkBytes(css, "maxCssBytes", maxCssBytes), css);
  const classes = (html: string) => {
    const n = limits.maxClasses === undefined ? 0 : classCandidates(html).length;
    if (n > limits.maxClasses!) throw new InputLimitError("maxClasses", limits.maxClasses!, n);
    return html;
  };
  if (typeof input === "string") {
    const { html, css } = takeStyles(input);
    checkBytes(input, "maxHtmlBytes", limits.maxHtmlBytes);
    const tw = await tailwindCss(classes(html), own([...css, opts.css ?? ""].join("\n")), baseDir ? { baseDir } : {});
    return { input: html, opts: { ...checked, css: tw.css }, warnings: tw.warnings };
  }
  const warnings: string[] = [];
  const sections = await Promise.all(
    input.sections.map(async (section, i) => {
      const page = { ...input.layout?.page, ...section.page };
      checkBytes(section.html, "maxHtmlBytes", limits.maxHtmlBytes);
      const { html, css } = takeStyles(section.html);
      // Header and footer HTML is placed on the section's pages: their classes count too.
      const decoration = [page.header, page.footer].filter((v): v is string => typeof v === "string").join("\n");
      const size = page.size ? `@page { size: ${page.size} }` : "";
      const source = [size, input.layout?.css ?? "", section.css ?? "", ...css, opts.css ?? ""].join("\n");
      const tw = await tailwindCss(classes(`${html}\n${decoration}`), own(source), baseDir ? { baseDir } : {});
      const label = input.sections.length > 1 ? `[section ${i + 1}] ` : "";
      warnings.push(...tw.warnings.map((w) => label + w));
      return { ...section, html, css: tw.css };
    }),
  );
  const { css: _layoutCss, ...layout } = input.layout ?? {};
  const { css: _css, ...rest } = checked;
  return { input: { ...input, layout, sections }, opts: rest, warnings };
}


/** Tailwind (when asked) and conversion to the IR: what a transpile worker runs. */
export async function convertInput(input: RenderInput, options: TranspileOptions, tailwind?: { baseDir?: string | undefined }): Promise<IrResult> {
  let warnings: string[] = [];
  if (tailwind) ({ input, opts: options, warnings } = await withTailwind(input, { ...options, baseDir: tailwind.baseDir }));
  const ir = typeof input === "string" ? htmlToIr(input, options) : composeToIr(input, options);
  return warnings.length ? { ...ir, warnings: [...warnings, ...ir.warnings] } : ir;
}
