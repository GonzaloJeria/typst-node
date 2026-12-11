import type { Node } from "./dom.js";

/**
 * Bounds on the input, checked before conversion so that hostile or runaway
 * documents fail fast with a clear error instead of exhausting the stack,
 * the CPU or the memory of a shared service.
 */
export interface InputLimits {
  /** Max HTML size in bytes (UTF-8), per document or section. Default: unlimited. */
  maxHtmlBytes?: number;
  /** Max CSS size in bytes: `<style>` blocks plus the `css` option. Default: unlimited. */
  maxCssBytes?: number;
  /**
   * Max element nesting. Conversion is recursive and runs out of stack past
   * roughly a thousand levels; real documents stay far below. Default: 256.
   */
  maxDepth?: number;
  /** Max number of elements. Default: unlimited. */
  maxElements?: number;
  /**
   * Max distinct class names Tailwind compiles CSS for (`tailwind: true`):
   * its time grows faster than linearly (40 000 take ~15 s). Default: unlimited.
   */
  maxClasses?: number;
}

export const DEFAULT_MAX_DEPTH = 256;

/** Thrown when the input exceeds one of the `limits`. */
export class InputLimitError extends Error {
  override name = "InputLimitError";
  constructor(
    /** The limit that was exceeded, e.g. `maxDepth`. */
    readonly limit: keyof InputLimits,
    /** Its value. */
    readonly max: number,
    /** What the input had, when known without reading all of it. */
    readonly actual?: number,
  ) {
    super(`Input exceeds ${limit} (${max}${actual === undefined ? "" : `; got ${actual}`})`);
  }
}

export function checkBytes(text: string, limit: "maxHtmlBytes" | "maxCssBytes", max: number | undefined): void {
  if (max === undefined) return;
  // Cheap bounds first: UTF-8 needs at least one and at most three bytes per UTF-16 unit.
  if (text.length * 3 <= max) return;
  const bytes = utf8Length(text);
  if (bytes > max) throw new InputLimitError(limit, max, bytes);
}

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "param", "keygen"]);
/** Elements whose end tag HTML may imply: unclosed ones do not nest. */
const IMPLIED = new Set(["p", "li", "dt", "dd", "option", "optgroup", "tr", "td", "th", "tbody", "thead", "tfoot", "colgroup", "caption", "rb", "rt", "rtc", "rp", "html", "head", "body"]);
const RAW_TEXT = /^(?:script|style|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext)$/;

/**
 * Rejects absurd nesting before parsing: the HTML parser itself is quadratic
 * in nesting depth (50 000 nested elements take ~18 s). Counts open and close
 * tags lexically, skipping void elements, raw text and elements whose end tag
 * HTML implies, so real documents never come close; `checkTree` then checks
 * the parsed tree exactly.
 */
export function checkNesting(html: string, maxDepth: number): void {
  const bound = maxDepth * 2 + 16;
  let depth = 0;
  let lower: string | undefined;
  const tag = /<(\/?)([a-zA-Z][^\s/>]*)[^>]*?(\/?)>|<!--[\s\S]*?-->/g;
  let m: RegExpExecArray | null;
  while ((m = tag.exec(html))) {
    if (!m[2]) continue;
    const name = m[2].toLowerCase();
    if (VOID.has(name) || IMPLIED.has(name)) continue;
    if (m[1]) depth = Math.max(0, depth - 1);
    else if (!m[3]) {
      if (++depth > bound) throw new InputLimitError("maxDepth", maxDepth);
      if (RAW_TEXT.test(name)) {
        const end = (lower ??= html.toLowerCase()).indexOf(`</${name}`, tag.lastIndex);
        if (end === -1) return;
        tag.lastIndex = end;
      }
    }
  }
}

/** Walks the parsed tree without recursion and enforces `maxDepth` and `maxElements`. */
export function checkTree(root: Node, limits: InputLimits): void {
  const maxDepth = limits.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxElements = limits.maxElements ?? Infinity;
  let elements = 0;
  const stack: [Node, number][] = [[root, 0]];
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if ("tagName" in node) {
      if (++elements > maxElements) throw new InputLimitError("maxElements", maxElements);
      if (depth > maxDepth) throw new InputLimitError("maxDepth", maxDepth);
    }
    const children = "childNodes" in node ? node.childNodes : [];
    for (let i = children.length - 1; i >= 0; i--) stack.push([children[i]!, "tagName" in node ? depth + 1 : depth]);
    // <template> content lives outside childNodes.
    if ("content" in node && node.content) stack.push([node.content as Node, depth]);
  }
}
