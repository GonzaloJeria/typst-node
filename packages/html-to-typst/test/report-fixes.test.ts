import { describe, expect, it } from "vitest";
import { htmlToTypst } from "../src/index.js";

const svgOf = (typst: string) => {
  const b64 = typst.match(/data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/)?.[1];
  return b64 ? Buffer.from(b64, "base64").toString("utf8") : "";
};

describe("SVG dash offsets", () => {
  it("rewrites a negative stroke-dashoffset as the equivalent positive one", () => {
    const { source: typst } = htmlToTypst(
      `<svg width="10" height="10"><circle r="60" stroke-dasharray="113 377" stroke-dashoffset="-188"/><circle r="6" style="stroke-dasharray:3;stroke-dashoffset:-1"/></svg>`,
    );
    const svg = svgOf(typst);
    expect(svg).toContain('stroke-dashoffset="302"');
    expect(svg).toContain("stroke-dashoffset:5");
  });

  it("leaves positive offsets alone", () => {
    const { source: typst } = htmlToTypst(`<svg width="10" height="10"><circle stroke-dasharray="4 2" stroke-dashoffset="3"/></svg>`);
    expect(svgOf(typst)).toContain('stroke-dashoffset="3"');
  });
});

describe("flex shrink", () => {
  it("lets a w-full item shrink next to a fixed one", () => {
    const { source: typst } = htmlToTypst(`<div style="display:flex"><div style="width:100%">a</div><div>b</div></div>`);
    expect(typst).toContain("1fr");
    expect(typst).not.toMatch(/columns: \(100%/);
  });
});
