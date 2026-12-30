/**
 * The PDF palette, shared by every PDF module so the export has one look.
 * Hex values match the CSS tokens in src/app/globals.css (the forest
 * direction): birch paper, moss, chanterelle amber and heartwood.
 */

/** Page paper: --bg in globals.css. */
export const PAPER = "#e9ecdd";
/** Raised paper: --surface. */
export const SURFACE = "#f5f6ec";
/** Lichen fill for code and table heads: --surface-2. */
export const LICHEN = "#dce2c6";
/** Primary text ink: --fg. */
export const INK = "#15231a";
/** Secondary text: --muted. */
export const MUTED = "#3d4d39";
/** Hairlines: --border. */
export const BORDER = "#b3bd9b";
/** Moss: --accent (idea numbers, rating bars, checked boxes). */
export const ACCENT = "#2f5d34";
/** Text on moss fills: --accent-fg. */
export const ON_ACCENT = "#f5f6ec";
/** Chanterelle: --amber (pivot knots, the finished-idea tick). */
export const AMBER = "#e7a13a";
/** Dark band: --canopy. */
export const CANOPY = "#10231a";
/** Heartwood: --wood (pith, knot fill, the thin bark rim). */
export const WOOD = "#6b4a2f";
/** Deep heartwood: --wood-deep. */
export const WOOD_DEEP = "#33231a";

/** Stage hues of the printed rings; the screen tells stages apart by wood instead. */
export const STAGE_COLORS = {
  survey: "#5c7a26",
  grid: "#8f611c",
  dig: "#8a4f2c",
  sift: "#35705e",
  final: "#7a5200",
} as const;
