/**
 * Script-aware text for PDF: cleans a string, wraps long tokens, and splits
 * it into runs so each script is set in a font that covers it. Splitting at
 * run level also means a family is only downloaded when a run needs it.
 * The routing itself is the COVERAGE table in fonts.ts.
 */
import { Text, type Styles } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import {
  FAMILY_ARABIC,
  FAMILY_BASE,
  FAMILY_DEVANAGARI,
  FAMILY_DISPLAY,
  FAMILY_EMOJI,
  FAMILY_HEBREW,
  FAMILY_KR,
  FAMILY_SC,
  familyForCodePoint,
  isDisplayCovered,
  preparePdfText,
  SOFT_HYPHEN,
  type ScriptFamilyName,
} from "./fonts";

/** One style entry, as produced by StyleSheet.create. */
export type RichTextStyle = Styles[keyof Styles];

export type Face = { bold: boolean; italic: boolean; display?: boolean };
export const PLAIN: Face = { bold: false, italic: false };

export type ScriptFamily = readonly string[];

/** Family name (from the COVERAGE table) to react-pdf fontFamily fallback list. */
const FAMILIES: Record<ScriptFamilyName, ScriptFamily> = {
  base: [FAMILY_BASE],
  sc: [FAMILY_SC, FAMILY_BASE],
  kr: [FAMILY_KR, FAMILY_BASE],
  arabic: [FAMILY_ARABIC, FAMILY_BASE],
  hebrew: [FAMILY_HEBREW, FAMILY_BASE],
  devanagari: [FAMILY_DEVANAGARI, FAMILY_BASE],
  emoji: [FAMILY_EMOJI, FAMILY_BASE],
};

export type ScriptRun = { text: string; family: ScriptFamily };

/**
 * Split prepared text into maximal runs of one script family.
 * @precondition `text` has been through `preparePdfText` (or equivalent):
 *   uncovered code points are replaced before they reach a font. Joining
 *   code points (ZWJ, variation selectors) keep the previous run's family;
 *   an uncovered code point falls back to the Latin base family.
 */
export function segmentRuns(text: string): ScriptRun[] {
  const runs: ScriptRun[] = [];
  let family: ScriptFamily = FAMILIES.base;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0xfffd;
    if (cp !== 0x200d && !(cp >= 0xfe00 && cp <= 0xfe0f)) {
      family = FAMILIES[familyForCodePoint(cp) ?? "base"];
    }
    const last = runs[runs.length - 1];
    if (last && last.family === family) {
      last.text += ch;
    } else {
      runs.push({ text: ch, family });
    }
  }
  return runs;
}

/**
 * The nested text spans for any string that reaches the page. Bold adds to the
 * inherited weight; italic applies to Latin runs only.
 * @postcondition no code point renders without a glyph (see fonts.ts), and
 *   long unbroken tokens wrap instead of clipping.
 */
export function runSpans(text: string, face: Face): ReactElement[] {
  const spans: ReactElement[] = [];
  let key = 0;
  for (const run of segmentRuns(preparePdfText(text))) {
    const isBase = run.family === FAMILIES.base;
    const parts = face.display && isBase ? displayParts(run.text) : [{ text: run.text, display: false }];
    for (const part of parts) {
      spans.push(
        // Non-Latin families ship no italic cut; an inherited italic would
        // make @react-pdf/renderer throw instead of falling back. The
        // display face likewise has no italic cut.
        <Text
          key={key++}
          style={{
            fontFamily: part.display ? [FAMILY_DISPLAY, FAMILY_BASE] : [...run.family],
            fontStyle: face.italic && isBase && !part.display ? "italic" : "normal",
            ...(face.bold ? { fontWeight: 700 } : {}),
          }}
        >
          {part.text}
        </Text>,
      );
    }
  }
  return spans;
}

/**
 * A text node for any string that reaches the page.
 * @precondition none; empty and hostile strings are handled.
 * @param display set Latin runs the display face covers (headings) in
 *   National Park; every other run keeps its script font, and uncovered
 *   Latin characters (including the soft hyphen) stay in Noto Sans.
 * @param wholeWords never break an ordinary word across lines (titles);
 *   tokens too long for a line still wrap.
 */
export function RichText({
  children,
  style,
  display = false,
  wholeWords = false,
}: {
  children: string;
  style?: RichTextStyle;
  display?: boolean;
  wholeWords?: boolean;
}): ReactElement {
  const spans = runSpans(children, { ...PLAIN, display });
  return (
    <Text style={style} {...(wholeWords ? { hyphenationCallback: keepWords } : {})}>
      {spans.length === 0 ? "" : spans}
    </Text>
  );
}

/** Longest word a title keeps on one line; longer ones use the default breaking. */
const WHOLE_WORD_MAX = 24;

/** Hyphenation that leaves ordinary words whole. */
function keepWords(word: string, fallback: (word: string) => string[]): string[] {
  if (word.length > WHOLE_WORD_MAX || word.includes(SOFT_HYPHEN)) return fallback(word);
  return [word];
}

/** Split one prepared base-family run into display-capable and Noto parts. */
function displayParts(text: string): { text: string; display: boolean }[] {
  const parts: { text: string; display: boolean }[] = [];
  for (const ch of text) {
    const display = isDisplayCovered(ch.codePointAt(0) ?? 0xfffd);
    const last = parts[parts.length - 1];
    if (last && last.display === display) last.text += ch;
    else parts.push({ text: ch, display });
  }
  return parts;
}
