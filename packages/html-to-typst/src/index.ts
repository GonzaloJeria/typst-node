export type * from "./ir.js";
export { emitBlock, emitDocument, emitInline } from "./emit.js";
export { str as typstString } from "./literals.js";
export { htmlToIr, htmlToTypst, TranspileError, type FontFace, type IrResult, type TranspileOptions, type TranspileResult } from "./transpile.js";
export type { ConvertOptions } from "./convert.js";
export { documentText, mapImages } from "./walk.js";
export { composeToIr, composeToTypst, type ComposeInput, type Layout, type PageOptions, type Section } from "./compose.js";
export { checkBytes, DEFAULT_MAX_DEPTH, InputLimitError, type InputLimits } from "./limits.js";
