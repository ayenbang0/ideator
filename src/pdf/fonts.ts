/**
 * OFL font registration and text preparation for PDF export.
 *
 * Fonts live in `public/fonts/` (Noto families, SIL Open Font License; each
 * family ships its `*-OFL.txt`). Registration is lazy-per-family at render
 * time in the sense that @react-pdf/renderer only downloads a family that a
 * rendered text run actually uses (see `segmentRuns` in text.tsx), so a
 * Latin-only export never fetches the CJK fonts.
 */
import { Font } from "@react-pdf/renderer";
import { withBase } from "@/lib/base-path";

export const FAMILY_BASE = "Noto Sans";
/** National Park (OFL, see NationalPark-OFL.txt): display face for Latin headings only. */
export const FAMILY_DISPLAY = "National Park";
export const FAMILY_SC = "Noto Sans SC";
export const FAMILY_KR = "Noto Sans KR";
export const FAMILY_ARABIC = "Noto Sans Arabic";
export const FAMILY_HEBREW = "Noto Sans Hebrew";
export const FAMILY_DEVANAGARI = "Noto Sans Devanagari";
export const FAMILY_EMOJI = "Noto Emoji";

/** Visible replacement for a character no shipped font covers. Never silent. */
export const REPLACEMENT_CHAR = "\uFFFD";
/** Soft hyphen: react-pdf breaks long tokens at it instead of clipping them. */
export const SOFT_HYPHEN = "\u00AD";

type FontFile = { family: string; file: string; weight: 400 | 500 | 700 | 800; style: "normal" | "italic" };

const FONT_FILES: readonly FontFile[] = [
  { family: FAMILY_BASE, file: "NotoSans-Regular.ttf", weight: 400, style: "normal" },
  { family: FAMILY_BASE, file: "NotoSans-Bold.ttf", weight: 700, style: "normal" },
  { family: FAMILY_BASE, file: "NotoSans-Italic.ttf", weight: 400, style: "italic" },
  { family: FAMILY_BASE, file: "NotoSans-BoldItalic.ttf", weight: 700, style: "italic" },
  { family: FAMILY_SC, file: "NotoSansSC-Regular.ttf", weight: 400, style: "normal" },
  { family: FAMILY_SC, file: "NotoSansSC-Bold.ttf", weight: 700, style: "normal" },
  { family: FAMILY_KR, file: "NotoSansKR-Regular.ttf", weight: 400, style: "normal" },
  { family: FAMILY_KR, file: "NotoSansKR-Bold.ttf", weight: 700, style: "normal" },
  { family: FAMILY_ARABIC, file: "NotoSansArabic-Regular.ttf", weight: 400, style: "normal" },
  { family: FAMILY_ARABIC, file: "NotoSansArabic-Bold.ttf", weight: 700, style: "normal" },
  { family: FAMILY_HEBREW, file: "NotoSansHebrew-Regular.ttf", weight: 400, style: "normal" },
  { family: FAMILY_HEBREW, file: "NotoSansHebrew-Bold.ttf", weight: 700, style: "normal" },
  { family: FAMILY_DEVANAGARI, file: "NotoSansDevanagari-Regular.ttf", weight: 400, style: "normal" },
  { family: FAMILY_DEVANAGARI, file: "NotoSansDevanagari-Bold.ttf", weight: 700, style: "normal" },
  { family: FAMILY_EMOJI, file: "NotoEmoji-Regular.ttf", weight: 400, style: "normal" },
  { family: FAMILY_DISPLAY, file: "NationalPark-Medium.ttf", weight: 500, style: "normal" },
  { family: FAMILY_DISPLAY, file: "NationalPark-Bold.ttf", weight: 700, style: "normal" },
  { family: FAMILY_DISPLAY, file: "NationalPark-ExtraBold.ttf", weight: 800, style: "normal" },
];

/**
 * Resolve a font file for the current runtime.
 * Browser: the static `/fonts/...` URL. Node (tests, SSR-less render):
 * the absolute path under `public/fonts/` derived from this module's URL,
 * which @react-pdf/renderer opens from disk via fontkit.
 */
function fontSrc(file: string): string {
  if (typeof window !== "undefined") return withBase(`/fonts/${file}`);
  const url = new URL(`../../public/fonts/${file}`, import.meta.url);
  let path = decodeURIComponent(url.pathname);
  if (/^\/[a-zA-Z]:\//.test(path)) path = path.slice(1);
  return path;
}

let registered = false;

/** Register every shipped family exactly once. Idempotent. */
export function registerPdfFonts(): void {
  if (registered) return;
  registered = true;
  const byFamily = new Map<string, FontFile[]>();
  for (const def of FONT_FILES) {
    const list = byFamily.get(def.family) ?? [];
    list.push(def);
    byFamily.set(def.family, list);
  }
  for (const [family, files] of byFamily) {
    Font.register({
      family,
      fonts: files.map((f) => ({ src: fontSrc(f.file), fontWeight: f.weight, fontStyle: f.style })),
    });
  }
}

/**
 * Code-point ranges the shipped National Park cuts actually contain
 * (verified with fontkit against the TTFs). Latin basic and Latin
 * Extended-A, plus the punctuation the catalog uses. The soft hyphen
 * (U+00AD) is deliberately absent: display runs must keep it in Noto Sans
 * so long headings still wrap.
 */
export const DISPLAY_COVERAGE: readonly (readonly [number, number])[] = [
  [0x20, 0x7e],
  [0xa0, 0xac],
  [0xae, 0x148],
  [0x14a, 0x17e],
  [0x1a0, 0x1a1],
  [0x1af, 0x1b0],
  [0x1c4, 0x1cc],
  [0x1e6, 0x1e7],
  [0x1ea, 0x1eb],
  [0x1fa, 0x21b],
  [0x22a, 0x22d],
  [0x230, 0x233],
  [0x2b9, 0x2ba],
  [0x2c6, 0x2c7],
  [0x2d8, 0x2dd],
  [0x2013, 0x2014],
  [0x2018, 0x201a],
  [0x201c, 0x201e],
  [0x2020, 0x2022],
  [0x2026, 0x2026],
];

/** True when the display face has a glyph for `cp` (see DISPLAY_COVERAGE). */
export function isDisplayCovered(cp: number): boolean {
  return DISPLAY_COVERAGE.some(([lo, hi]) => cp >= lo && cp <= hi);
}

/** The shipped font families a code point can be routed to. */
export type ScriptFamilyName = "base" | "sc" | "kr" | "arabic" | "hebrew" | "devanagari" | "emoji";

/**
 * The single coverage table: `[lo, hi, family]` ranges, verified against
 * the shipped fonts' actual glyphs (fontkit). Both `isCovered` (does any
 * font have this glyph?) and run segmentation (which font sets it?) read
 * this table, so the two can never disagree. Anything outside is replaced
 * with REPLACEMENT_CHAR by cleanPdfText, so an unsupported character shows
 * as an explicit � instead of a missing-glyph box, a dropped character,
 * or a renderer crash.
 *
 * Routing notes (glyph checks, not guesses): the Latin base font has no
 * arrows, math operators, box-drawing or geometric shapes, so those go to
 * SC; CJK punctuation and compatibility jamo likewise; the emoji font
 * covers the pictograph ranges except ✔ (U+2713), which SC has.
 * CJK Ext. B is deliberately absent: no shipped font covers it.
 */
export const COVERAGE: readonly (readonly [number, number, ScriptFamilyName])[] = [
  [0x20, 0x7e, "base"], // ASCII printable
  [0xa0, 0x2ff, "base"], // Latin-1 supplement, Latin Extended-A/B, IPA-ish
  [0x300, 0x36f, "base"], // combining diacritics
  [0x370, 0x3ff, "base"], // Greek
  [0x400, 0x52f, "base"], // Cyrillic
  [0x590, 0x5ff, "hebrew"], // Hebrew
  [0x600, 0x6ff, "arabic"], // Arabic
  [0x750, 0x77f, "arabic"], // Arabic supplement
  [0x8a0, 0x8ff, "arabic"], // Arabic extended-A
  [0x900, 0x97f, "devanagari"], // Devanagari
  [0x1e00, 0x1eff, "base"], // Latin Extended Additional
  [0x1f00, 0x1fff, "base"], // Greek Extended
  [0x2000, 0x206f, "base"], // general punctuation (quotes, dashes, ellipsis, ZWSP/ZWNJ/ZWJ)
  [0x20a0, 0x20bf, "base"], // currency symbols
  [0x20d0, 0x20ff, "base"], // combining marks for symbols (keycap U+20E3)
  [0x2100, 0x214f, "base"], // letterlike symbols
  [0x2190, 0x21ff, "sc"], // arrows (→ U+2192 ...)
  [0x2200, 0x22ff, "sc"], // mathematical operators (≤ U+2264 ...)
  [0x2300, 0x23ff, "emoji"], // miscellaneous technical (watch, hourglass, ...)
  [0x2500, 0x25ff, "sc"], // box drawing, block elements, geometric shapes (─ U+2500, ● U+25CF)
  [0x2713, 0x2713, "sc"], // ✔ check mark (the emoji font lacks it)
  [0x2600, 0x27bf, "emoji"], // miscellaneous symbols, dingbats
  [0x2b00, 0x2bff, "emoji"], // miscellaneous symbols and arrows
  [0x3000, 0x303f, "sc"], // CJK punctuation (、。 ...)
  [0x3040, 0x30ff, "sc"], // Hiragana, Katakana
  [0x3100, 0x312f, "sc"], // Bopomofo
  [0x3130, 0x318f, "kr"], // Hangul compatibility jamo (ㅋ U+314B ...)
  [0x3190, 0x33ff, "sc"], // enclosed CJK, CJK compatibility
  [0x3400, 0x4dbf, "sc"], // CJK Ext. A
  [0x4e00, 0x9fff, "sc"], // CJK Unified Ideographs
  [0x1100, 0x11ff, "kr"], // Hangul Jamo
  [0xa960, 0xa97f, "kr"], // Hangul Jamo Ext-A
  [0xac00, 0xd7af, "kr"], // Hangul syllables
  [0xd7b0, 0xd7ff, "kr"], // Hangul Jamo Ext-B
  [0xf900, 0xfaff, "kr"], // CJK Compatibility Ideographs (KR covers far more of these)
  [0xfb00, 0xfb06, "base"], // Latin ligatures
  [0xfb1d, 0xfb4f, "hebrew"], // Hebrew presentation forms
  [0xfb50, 0xfdff, "arabic"], // Arabic presentation forms-A
  [0xfe00, 0xfe0f, "base"], // variation selectors (set via the previous run)
  [0xfe30, 0xfe4f, "sc"], // CJK compatibility forms
  [0xfe50, 0xfe6f, "sc"], // small form variants
  [0xfe70, 0xfeff, "arabic"], // Arabic presentation forms-B, BOM/ZWNBSP
  [0xff00, 0xff9f, "sc"], // fullwidth forms, halfwidth kana
  [0x1f000, 0x1faff, "emoji"], // emoji and pictographs (Noto Emoji)
];

/**
 * The family whose shipped font should set code point `cp`: the first
 * COVERAGE range containing it, or null when no shipped font covers it.
 * @postcondition `isCovered(cp)` is exactly `familyForCodePoint(cp) !== null`.
 */
export function familyForCodePoint(cp: number): ScriptFamilyName | null {
  for (const [lo, hi, family] of COVERAGE) {
    if (cp >= lo && cp <= hi) return family;
  }
  return null;
}

/** True when at least one shipped font is expected to have a glyph for `cp`. */
export function isCovered(cp: number): boolean {
  return familyForCodePoint(cp) !== null;
}

/**
 * Make a user/catalog string safe to embed.
 *
 * - `\n` is kept; tab and other C0/C1 controls become a space.
 * - Code points outside every shipped font (including lone surrogates, which
 *   `for...of` surfaces individually) become REPLACEMENT_CHAR.
 * Postcondition: every remaining code point satisfies isCovered, except the
 * soft hyphens inserted later by breakLongTokens (U+00AD is covered).
 */
export function cleanPdfText(input: string): string {
  let out = "";
  for (const ch of input) {
    const cp = ch.codePointAt(0) ?? 0xfffd;
    if (cp === 0x0a) {
      out += "\n";
    } else if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) {
      out += " ";
    } else {
      out += isCovered(cp) ? ch : REPLACEMENT_CHAR;
    }
  }
  return out;
}

const BREAK_EVERY = 24;
const TOKEN_MIN = 36;

function isCombining(cp: number): boolean {
  return (cp >= 0x300 && cp <= 0x36f) || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0x200d;
}

/**
 * Insert soft hyphens inside long unbroken tokens so the line breaker wraps
 * them instead of overflowing the page. Short tokens (words, URLs that fit)
 * are untouched. A break is never inserted before a combining mark or after
 * a zero-width joiner, so grapheme clusters stay intact.
 */
export function breakLongTokens(input: string): string {
  return input.replace(/\S+/gu, (token) => {
    const chars = [...token];
    if (chars.length <= TOKEN_MIN) return token;
    let out = "";
    chars.forEach((ch, i) => {
      out += ch;
      const count = i + 1;
      if (count % BREAK_EVERY === 0 && i < chars.length - 1) {
        const nextCp = chars[i + 1]?.codePointAt(0) ?? 0;
        const thisCp = ch.codePointAt(0) ?? 0;
        if (!isCombining(nextCp) && thisCp !== 0x200d) out += SOFT_HYPHEN;
      }
    });
    return out;
  });
}

/** Full preparation applied to every rendered string. */
export function preparePdfText(input: string): string {
  return breakLongTokens(cleanPdfText(input));
}
