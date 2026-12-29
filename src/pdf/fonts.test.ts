import { describe, expect, it } from "vitest";
import { cleanPdfText, familyForCodePoint, isCovered, isDisplayCovered, REPLACEMENT_CHAR } from "./fonts";
import { segmentRuns } from "./text";

describe("PDF glyph coverage (B2)", () => {
  // If this fails: CJK punctuation is set in the Latin font, which has no
  // glyph for it, so it drops out of the PDF instead of printing.
  it("routes CJK punctuation to a CJK font and keeps it unreplaced", () => {
    for (const ch of ["、", "。", "「", "」", "・", "ー"]) {
      const cp = ch.codePointAt(0)!;
      expect(isCovered(cp), ch).toBe(true);
      expect(familyForCodePoint(cp), ch).toBe("sc");
      expect(cleanPdfText(ch)).toBe(ch);
    }
    const runs = segmentRuns(cleanPdfText("あ、ㅋ"));
    expect(runs.map((r) => r.family[0])).toContain("Noto Sans SC");
  });

  // If this fails: Hangul compatibility jamo (ㅋ) is set in the Latin font
  // and dropped, because the coverage range existed but routing missed it.
  it("routes Hangul compatibility jamo to the Korean font", () => {
    expect(familyForCodePoint(0x314b)).toBe("kr"); // ㅋ
    expect(cleanPdfText("ㅋㅋ")).toBe("ㅋㅋ");
    const runs = segmentRuns("ㅋ");
    expect(runs[0]!.family[0]).toBe("Noto Sans KR");
  });

  // If this fails: arrows, ≤, box-drawing and ● are claimed covered but set
  // in the Latin font, which has none of those glyphs, so they vanish.
  it("routes arrows, math, box-drawing and geometric shapes to SC", () => {
    for (const [cp, name] of [
      [0x2192, "→"],
      [0x2264, "≤"],
      [0x2500, "─"],
      [0x25cf, "●"],
    ] as const) {
      expect(isCovered(cp), name).toBe(true);
      expect(familyForCodePoint(cp), name).toBe("sc");
      expect(cleanPdfText(name)).toBe(name);
    }
  });

  // If this fails: a heading character the display face lacks (or the soft
  // hyphen that must stay in Noto so long headings wrap) is set in National
  // Park and renders as a missing glyph instead of falling back.
  it("claims display coverage only for glyphs National Park contains", () => {
    expect(isDisplayCovered(0x41)).toBe(true); // A
    expect(isDisplayCovered(0xe9)).toBe(true); // é
    expect(isDisplayCovered(0x2014)).toBe(true); // —
    expect(isDisplayCovered(0xad)).toBe(false); // soft hyphen: stays in Noto Sans
    expect(isDisplayCovered(0x4e16)).toBe(false); // 世: CJK stays in its script font
    expect(isDisplayCovered(0x2713)).toBe(false); // ✓: not in National Park
  });

  // If this fails: CJK Ext. B code points are promised to the user but no
  // shipped font has them, so they render as silent missing glyphs instead
  // of the explicit replacement character.
  it("does not claim CJK Ext. B coverage", () => {
    expect(isCovered(0x20000)).toBe(false);
    expect(familyForCodePoint(0x2a6df)).toBeNull();
    expect(cleanPdfText("\u{20000}")).toBe(REPLACEMENT_CHAR);
  });
});
