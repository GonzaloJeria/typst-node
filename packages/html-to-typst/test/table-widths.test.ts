import { describe, expect, it } from "vitest";
import type { Block, TableCell } from "../src/ir.js";
import { widestCandidates } from "../src/table-widths.js";
import { htmlToTypst, InputLimitError } from "../src/index.js";

const text = (value: string): TableCell => ({ children: [{ kind: "paragraph", children: [{ kind: "text", value }] }] });
const bold = (value: string): TableCell => ({ children: [{ kind: "paragraph", children: [{ kind: "strong", children: [{ kind: "text", value }] }] }] });

describe("widestCandidates", () => {
  it("keeps every cell of a short column", () => {
    const cells = Array.from({ length: 20 }, (_, i) => text(String(i)));
    expect(widestCandidates(cells)).toHaveLength(20);
  });

  it("keeps the widest text and drops cells that cannot win", () => {
    const cells = [...Array.from({ length: 200 }, () => text("ab")), text("a much longer description")];
    const kept = widestCandidates(cells);
    expect(kept).toContain(cells[200]);
    expect(kept.length).toBeLessThanOrEqual(17);
  });

  it("ranks by letter width, not only length", () => {
    const narrow = Array.from({ length: 100 }, () => text("iiiiiiiiii"));
    const wide = text("MMMMMMMM");
    expect(widestCandidates([...narrow, wide])).toContain(wide);
  });

  it("ranks each structure on its own", () => {
    const plain = Array.from({ length: 100 }, () => text("a long plain value here"));
    const strong = bold("x");
    const image: TableCell = { children: [{ kind: "image", src: "logo.png" } as Block] };
    const kept = widestCandidates([...plain, strong, image]);
    expect(kept).toContain(strong);
    expect(kept).toContain(image);
  });

  it("uses the widest line of a multi-line cell", () => {
    const lines = (a: string, b: string): TableCell => ({ children: [{ kind: "paragraph", children: [{ kind: "text", value: a }, { kind: "linebreak" }, { kind: "text", value: b }] }] });
    const cells = [...Array.from({ length: 50 }, (_, i) => lines("a".repeat(i % 25), "b".repeat(i % 25))), lines("a", "b".repeat(30)), lines("a".repeat(10), "a".repeat(10))];
    const kept = widestCandidates(cells);
    expect(kept).toContain(cells[50]);
    expect(kept).not.toContain(cells[0]);
  });

  it("tells proportional digits apart and measures one cell per width", () => {
    const cells = [...Array.from({ length: 300 }, (_, i) => text(String(1000 + i))), text("4444")];
    const kept = widestCandidates(cells);
    expect(kept).toContain(cells[300]);
    expect(kept.length).toBeLessThan(60);
  });

  it("keeps the input order", () => {
    const cells = Array.from({ length: 100 }, (_, i) => text("x".repeat(i % 7)));
    const kept = widestCandidates(cells);
    expect(kept.map((c) => cells.indexOf(c))).toEqual([...kept.map((c) => cells.indexOf(c))].sort((a, b) => a - b));
  });

  it("measures far fewer cells in a long table", () => {
    const rows = Array.from({ length: 500 }, (_, i) => `<tr><td>${1000 + i}</td><td>Item ${i}</td></tr>`).join("");
    const { source } = htmlToTypst(`<table style="width:100%">${rows}</table>`);
    const measured = /let m0 = \(([^)]*)\)/.exec(source)![1]!.split(",").length;
    expect(measured).toBeLessThan(100);
  });
});

describe("table line height", () => {
  const rows = (cell: string) => Array.from({ length: 8 }, (_, i) => `<tr><td>${cell.replace("$", String(i))}</td></tr>`).join("");

  it("sets a line height shared by the cells once around the table", () => {
    const { source } = htmlToTypst(`<style>body{line-height:1.5} td{line-height:1.25}</style><table>${rows("v$")}</table>`);
    expect(source.match(/css-line-height\(1\.25/g)).toHaveLength(1);
    expect(source).toContain("css-line-height(1.25, table(");
  });

  it("gives cells without their own line height the document's again", () => {
    const { source } = htmlToTypst(`<style>body{line-height:1.5} .s{line-height:1.25}</style><table>${rows('<p class="s">a$</p>')}<tr><td>plain</td></tr></table>`);
    expect(source).toContain("css-line-height(1.25, table(");
    expect(source).toMatch(/css-line-height\(1\.5, "plain"\)/);
  });

  it("leaves tables with lists alone", () => {
    const { source } = htmlToTypst(`<style>td{line-height:1.25}</style><table>${rows("<ul><li>$</li></ul>")}</table>`);
    expect(source).not.toContain("css-line-height(1.25, table(");
  });
});

describe("input limits", () => {
  it("rejects deep nesting before parsing, quickly", () => {
    const t = performance.now();
    expect(() => htmlToTypst("<div>".repeat(50000) + "x")).toThrow(InputLimitError);
    expect(performance.now() - t).toBeLessThan(500);
    expect(() => htmlToTypst("<span>".repeat(300) + "x")).toThrow(/maxDepth \(256\)/);
    expect(() => htmlToTypst("<span>".repeat(300) + "x", { limits: { maxDepth: 400 } })).not.toThrow();
  });

  it("does not count elements whose end tag HTML implies, nor raw text", () => {
    expect(() => htmlToTypst("<p>a".repeat(3000))).not.toThrow();
    expect(() => htmlToTypst("<ul>" + "<li>a".repeat(3000) + "</ul>")).not.toThrow();
    expect(() => htmlToTypst("<script>" + "<div>".repeat(5000) + "</script><p>x</p>")).not.toThrow();
  });

  it("enforces size and element limits", () => {
    expect(() => htmlToTypst("<p>x</p>".repeat(100), { limits: { maxElements: 50 } })).toThrow(expect.objectContaining({ limit: "maxElements" }));
    expect(() => htmlToTypst("ñ".repeat(1000), { limits: { maxHtmlBytes: 1500 } })).toThrow(expect.objectContaining({ limit: "maxHtmlBytes", actual: 2000 }));
    expect(() => htmlToTypst("<style>" + "p{color:red}".repeat(100) + "</style>", { limits: { maxCssBytes: 500 } })).toThrow(expect.objectContaining({ limit: "maxCssBytes" }));
  });

  it("clamps absurd lengths", () => {
    const { source } = htmlToTypst('<div style="height:1e9px;width:calc(1e9px + 2em)">x</div>');
    expect(source).not.toMatch(/\d{7,}/);
    expect(source).toContain("100000pt");
  });
});

describe("list item spacing", () => {
  it("keeps the gap between items that Typst drops at item edges", () => {
    const { source: typst } = htmlToTypst(`<ol><li style="margin-bottom:4px">a</li><li>b</li></ol>`);
    expect(typst).toContain("v(3pt, weak: false)");
    expect(typst.match(/weak: false/g)).toHaveLength(1);
  });
});

describe("page-break and max-width fidelity", () => {
  it("keeps the top margin after a forced page break", () => {
    const { source } = htmlToTypst(`<p>a</p><section style="break-before:page;margin-top:24px">b</section>`);
    expect(source).toMatch(/pagebreak\(weak: true\)\s*\n\s*v\(18pt, weak: false\)/);
  });
  it("caps a full width with max-width", () => {
    const { source } = htmlToTypst(`<div style="width:100%;max-width:200px;border:1px solid">x</div>`);
    expect(source).toContain("let w = calc.min(size.width, 150pt)");
  });
});
