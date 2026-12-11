// Documents for bench/resources.mjs: real fixtures plus generated large tables,
// the case that dominates memory and CPU in a hosted service.
import { readFileSync } from "node:fs";

const here = (p) => new URL(p, import.meta.url);
const read = (p) => readFileSync(here(p), "utf8");

/** Business table with Tailwind classes, `n` body rows. */
export function tableDoc(n, { tailwind = true } = {}) {
  const row = (i) =>
    `<tr class="border-b border-gray-200${i % 2 ? " bg-gray-50" : ""}"><td class="py-1 px-2">${1000 + i}</td><td class="py-1 px-2">Producto de ejemplo número ${i}</td><td class="py-1 px-2 text-right">${(i % 17) + 1}</td><td class="py-1 px-2 text-right">$${((i * 37) % 1000).toFixed(2)}</td></tr>`;
  return `<style>@page { size: A4; margin: 15mm }</style>
<h1 class="text-xl font-bold mb-4">Reporte</h1>
<table class="w-full text-sm">
<thead><tr class="bg-gray-100 font-semibold"><th class="py-1 px-2 text-left">Código</th><th class="py-1 px-2 text-left">Descripción</th><th class="py-1 px-2 text-right">Cant.</th><th class="py-1 px-2 text-right">Total</th></tr></thead>
<tbody>${Array.from({ length: n }, (_, i) => row(i)).join("")}</tbody>
</table>`;
}

/** The Tailwind fixtures compared against Chrome reference `href="tailwind"`. */
function chromeFixture(name) {
  const html = read(`../test/chrome/fixtures/${name}.html`).replace(/<link rel="stylesheet" href="tailwind">/g, "");
  return { name, html, options: { tailwind: true } };
}

export function corpus() {
  const fixtures = ["invoice", "report", "tables", "typography"].map((name) => ({
    name,
    html: read(`../test/fixtures/${name}.html`),
    options: { assets: { baseDir: here("../test/fixtures/").pathname } },
  }));
  return [
    ...fixtures,
    chromeFixture("tailwind-invoice"),
    chromeFixture("tw-report"),
    chromeFixture("tw-statement"),
    { name: "table-500", html: tableDoc(500), options: { tailwind: true } },
    { name: "table-3000", html: tableDoc(3000), options: { tailwind: true } },
  ];
}
