import type { Block, Inline, TableCell } from "./ir.js";

/**
 * Picks the cells of a content-sized table column that can be the widest.
 *
 * CSS automatic table layout needs each column's widest cell, which the
 * emitted Typst finds with `measure` — a full layout of every cell, which
 * roughly doubled the time and memory of a long table. Most cells cannot win:
 * cells with the same structure (styles, padding, inline boxes; only their
 * text differs) are ranked by an estimate of their text width, and only the
 * leaders are measured. Cells of a structure seen once (an image, a badge)
 * are always measured, so the result is the exact maximum unless the
 * estimate misranks a cell by more than the safety margin, which needs a
 * cell of very wide letters among many of narrow ones of similar length.
 */
export function widestCandidates(cells: readonly TableCell[]): TableCell[] {
  if (cells.length <= SMALL) return [...cells];
  const groups = new Map<string, { cell: TableCell; width: number }[]>();
  for (const cell of cells) {
    const shape = { key: "", mono: false };
    structure(cell.children, shape);
    const key = shape.key;
    const width = estimate(cell.children, shape.mono);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = []));
    group.push({ cell, width });
  }
  const keep = new Set<TableCell>();
  for (const group of groups.values()) {
    group.sort((a, b) => b.width - a.width);
    const floor = group[0]!.width * MARGIN;
    // Same structure and same estimate: the same width (up to kerning), so one is measured.
    const seen = new Set<number>();
    for (const g of group) {
      const width = Math.round(g.width * 1000);
      if (seen.has(width)) continue;
      if (seen.size >= TOP && g.width < floor) break;
      seen.add(width);
      keep.add(g.cell);
    }
  }
  // Same order as the input, so the emitted source stays stable.
  return cells.filter((c) => keep.has(c));
}

/**
 * Appends the cell's structure to `out.key`: every field but text values, so
 * cells that differ only in their text get the same key.
 */
function structure(value: unknown, out: { key: string; mono: boolean }): void {
  if (Array.isArray(value)) {
    out.key += "[";
    for (const v of value) structure(v, out);
    out.key += "]";
  } else if (value !== null && typeof value === "object") {
    out.key += "{";
    for (const k in value) {
      const v = (value as Record<string, unknown>)[k];
      if (v === undefined) continue;
      out.key += k + ":";
      if (k === "value") continue;
      if (k === "font" && Array.isArray(v) && v.some((f) => MONO.test(String(f)))) out.mono = true;
      if (k === "kind" && (v === "code" || v === "raw-block")) out.mono = true;
      structure(v, out);
      out.key += ",";
    }
    out.key += "}";
  } else {
    out.key += String(value) + ";";
  }
}

/** Columns this short are measured whole. */
const SMALL = 32;
/** Leaders measured in each structure group… */
const TOP = 16;
/** …plus every cell estimated within this share of the widest. */
const MARGIN = 0.9;
const MONO = /mono|courier|consol|menlo|code/i;

/** Widest line, in rough em units. */
function estimate(blocks: readonly Block[], mono: boolean): number {
  let max = 0;
  let line = 0;
  const end = () => {
    max = Math.max(max, line);
    line = 0;
  };
  const text = (s: string) => {
    for (const ch of s) {
      if (ch === "\n") end();
      else line += mono ? 1 : charWidth(ch);
    }
  };
  const inline = (nodes: readonly Inline[]) => {
    for (const n of nodes) {
      if (n.kind === "text" || n.kind === "code") text(n.value);
      else if (n.kind === "linebreak") end();
      else if ("children" in n) inline(n.children);
    }
  };
  const block = (nodes: readonly Block[]) => {
    for (const b of nodes) {
      if (b.kind === "paragraph" || b.kind === "heading") inline(b.children);
      else if (b.kind === "raw-block") text(b.value);
      else if (b.kind === "list") b.items.forEach(block);
      else if (b.kind === "table") [...(b.header ?? []), ...b.body, ...(b.footer ?? [])].forEach((r) => r.cells.forEach((c) => block(c.children)));
      else if (b.kind === "grid") b.cells.forEach(block);
      else if (b.kind === "flow") b.items.forEach((i) => block(i.children));
      else if ("children" in b) block(b.children as Block[]);
      end();
    }
  };
  block(blocks);
  end();
  return max;
}

/** Advance widths of Inter Regular (the bundled sans-serif), in thousandths of an em. */
const INTER_CHARS = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~\u00a0\u00a1\u00a2\u00a3\u00a4\u00a5\u00a6\u00a7\u00a8\u00a9\u00aa\u00ab\u00ac\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00b8\u00b9\u00ba\u00bb\u00bc\u00bd\u00be\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u00dd\u00de\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff\u0100\u0101\u0102\u0103\u0104\u0105\u0106\u0107\u0108\u0109\u010a\u010b\u010c\u010d\u010e\u010f\u0110\u0111\u0112\u0113\u0114\u0115\u0116\u0117\u0118\u0119\u011a\u011b\u011c\u011d\u011e\u011f\u0120\u0121\u0122\u0123\u0124\u0125\u0126\u0127\u0128\u0129\u012a\u012b\u012c\u012d\u012e\u012f\u0130\u0131\u0132\u0133\u0134\u0135\u0136\u0137\u0138\u0139\u013a\u013b\u013c\u013d\u013e\u013f\u0140\u0141\u0142\u0143\u0144\u0145\u0146\u0147\u0148\u014a\u014b\u014c\u014d\u014e\u014f\u0150\u0151\u0152\u0153\u0154\u0155\u0156\u0157\u0158\u0159\u015a\u015b\u015c\u015d\u015e\u015f\u0160\u0161\u0162\u0163\u0164\u0165\u0166\u0167\u0168\u0169\u016a\u016b\u016c\u016d\u016e\u016f\u0170\u0171\u0172\u0173\u0174\u0175\u0176\u0177\u0178\u0179\u017a\u017b\u017c\u017d\u017e\u017f";
const INTER_WIDTHS = [281,288,466,633,642,982,644,300,365,365,501,662,288,460,288,360,631,407,610,618,646,593,620,566,619,620,288,302,662,662,662,511,966,690,654,730,722,601,590,746,743,269,571,672,565,903,753,765,639,765,644,642,646,744,690,985,682,679,629,365,360,365,471,456,323,562,612,571,612,583,370,613,591,242,242,549,242,876,591,600,612,612,376,528,327,591,562,818,546,562,552,426,333,426,662,281,288,571,611,725,550,270,568,591,914,454,583,662,666,478,456,662,442,446,323,586,603,288,268,304,482,583,802,847,882,511,690,690,690,690,690,690,994,730,601,601,601,601,269,269,269,269,735,753,765,765,765,765,765,662,765,744,744,744,744,679,636,616,562,562,562,562,562,562,917,571,583,583,583,583,242,242,242,242,583,591,600,600,600,600,600,662,600,591,591,591,591,562,612,562,690,562,690,562,690,562,730,571,730,571,730,571,730,571,722,710,735,612,601,583,601,583,601,583,601,583,601,583,746,613,746,613,746,613,746,613,743,591,776,591,269,242,269,242,269,242,269,242,269,242,839,484,571,242,672,549,525,565,242,565,242,565,340,562,359,595,242,753,591,753,591,753,591,753,591,765,600,765,600,765,600,1005,1000,644,376,644,376,644,376,642,528,642,528,642,528,642,528,646,327,646,376,646,327,744,591,744,591,744,591,744,591,744,591,744,591,985,818,679,562,679,629,552,629,552,629,552,314];
const INTER = new Map([...INTER_CHARS].map((ch, i) => [ch, INTER_WIDTHS[i]! / 1000]));

/** Advance in em: Inter's own for Latin text, a rough class for the rest. */
function charWidth(ch: string): number {
  const known = INTER.get(ch);
  if (known !== undefined) return known;
  if (/[\u0300-\u036f\u200b-\u200f]/.test(ch)) return 0;
  // CJK and other full-width characters.
  if (ch.codePointAt(0)! >= 0x2e80) return 1;
  return 0.6;
}
