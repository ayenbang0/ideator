/**
 * Acceptance tests for PDF export: render real PDFs in Node with
 * renderToBuffer for a fixture session built from the real catalog (one
 * round per answer kind), then assert on text extracted with pdfjs-dist.
 */
import { renderToBuffer } from "@react-pdf/renderer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { METHODS, methodById } from "../engine/catalog";
import { FORMAT_KINDS, type Answer, type AnswerFormat, type FormatKind } from "../engine/formats";
import { FINAL_METHOD_ID, type Method } from "../engine/method";
import { questionsOfMethod, type Question } from "../engine/questions";
import type { AnsweredRound, Session } from "../engine/session";
import { breakLongTokens, cleanPdfText, isCovered, REPLACEMENT_CHAR, SOFT_HYPHEN } from "./fonts";
import { SessionDocument } from "./SessionDocument";
import { segmentRuns } from "./text";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

let seq = 0;
/** A searchable, ligature-free, distinctive marker string. */
function marker(label: string): string {
  seq += 1;
  return `zzq${label.replace(/[^a-z0-9]/gi, "")}q${seq}zzq`;
}

/**
 * Build a plausible answer for `format`, registering every user-visible
 * string that must survive into the PDF in `expected`.
 */
function answerFor(format: AnswerFormat, expected: string[]): Answer {
  switch (format.kind) {
    case "text": {
      const mixed = `${marker("textanswer")} café 你好世界 こんにちは 안녕하세요 مرحبا שלום 🚀✨`;
      const longToken = `longtoken${"k".repeat(180)}tailzzq`;
      expected.push(mixed.split(" ")[0]!, "你好世界", "こんにちは", "안녕하세요", "مرحبا", "שלום", "café");
      expected.push(longToken);
      return { kind: "text", text: `${mixed} ${longToken}` };
    }
    case "fields": {
      const values: Record<string, string> = {};
      for (const field of format.fields) {
        values[field.id] = marker(`field${field.id}`);
        expected.push(values[field.id]!);
      }
      return { kind: "fields", values };
    }
    case "list": {
      const sections: Record<string, string[]> = {};
      for (const section of format.sections) {
        const a = marker(`list${section.id}a`);
        const b = marker(`list${section.id}b`);
        sections[section.id] = [a, b];
        expected.push(a, b);
      }
      return { kind: "list", sections };
    }
    case "choice": {
      const first = format.options.from === "fixed" ? (format.options.options[0] ?? marker("choicepick")) : marker("choicepick");
      const extra = marker("choiceextra");
      const own = marker("choiceown");
      expected.push(first, extra, own);
      return { kind: "choice", selected: [first, extra], custom: own };
    }
    case "scale": {
      const values: Record<string, number> = {};
      for (const stmt of format.statements) values[stmt.id] = format.min + 1;
      expected.push(format.minLabel, format.maxLabel, `Score ${format.min + 1} of ${format.min}–${format.max}`);
      return { kind: "scale", values };
    }
    case "table": {
      const rowLabels: (string | null)[] =
        format.rows.from === "fixed"
          ? [...format.rows.labels].slice(0, 2)
          : format.rows.from === "open"
            ? [null, null]
            : [marker("tablerowone"), marker("tablerowtwo")];
      for (const label of rowLabels) if (label !== null) expected.push(label);
      const rows = rowLabels.map((label) => {
        const cells: Record<string, string> = {};
        for (const col of format.columns) {
          if (col.type === "text") cells[col.id] = marker(`cell${col.id}`);
          else if (col.type === "choice") cells[col.id] = col.options[0] ?? marker(`cell${col.id}`);
          else cells[col.id] = String(col.min + 1);
          expected.push(cells[col.id]!);
        }
        return { label, cells };
      });
      return { kind: "table", rows };
    }
    case "rank": {
      const order = [marker("rankone"), marker("ranktwo"), marker("rankthree")];
      expected.push(...order);
      return { kind: "rank", order };
    }
    case "combine": {
      const picks: Record<string, string> = {};
      for (const deck of format.decks) {
        picks[deck.id] = marker(`pick${deck.id}`);
        expected.push(picks[deck.id]!);
      }
      const item = marker("combineitem");
      expected.push(item);
      return { kind: "combine", picks, items: [item] };
    }
    case "sketch": {
      const shape = format.shapes[0] ?? "freehand";
      const caption = marker("sketchcaption");
      expected.push(shape, caption);
      return { kind: "sketch", shape, strokes: [[[5, 5], [50, 80], [95, 20]], [[10, 90], [90, 10]]], caption };
    }
    case "photos": {
      const withImage = marker("photocaption");
      const described = marker("photodescribed");
      expected.push(withImage, described);
      return {
        kind: "photos",
        items: [{ caption: withImage, image: TINY_PNG }, { caption: described }],
      };
    }
  }
}

function findQuestion(kind: FormatKind): { method: Method; question: Question } {
  for (const method of METHODS) {
    for (const question of questionsOfMethod(method)) {
      if (question.format.kind === kind) return { method, question };
    }
  }
  throw new Error(`Catalog has no ${kind} question for the PDF fixture`);
}

function buildFixture(): { session: Session; expected: string[]; textMethodTitle: string; textMethodPages: string } {
  seq = 0;
  const expected: string[] = [];
  const history: AnsweredRound[] = [];
  let minute = 0;
  const stamp = (): string => {
    minute += 7;
    return new Date(Date.UTC(2026, 0, 2, 10, minute)).toISOString();
  };

  let textRoundId = "";
  let textMethodTitle = "";
  let textMethodPages = "";
  let textQuote = "";
  for (const kind of FORMAT_KINDS) {
    const { method, question } = findQuestion(kind);
    const answer = answerFor(question.format, expected);
    const asked = marker(`question${kind}`);
    const reason = marker(`judgment${kind}`);
    expected.push(asked, reason, method.title, method.source.pages);
    const id = `round-${kind}`;
    if (kind === "text") {
      textRoundId = id;
      textMethodTitle = method.title;
      textMethodPages = method.source.pages;
      textQuote = (answer as Extract<Answer, { kind: "text" }>).text.split(" ")[0] ?? "";
      expected.push("🚀");
    }
    history.push({
      id,
      methodId: method.id,
      questionId: question.id,
      stage: method.stage,
      question: asked,
      suggestions: [],
      askedAt: stamp(),
      answers: { [question.step.id]: answer },
      skipped: false,
      assessment: { productive: true, reason },
    });
  }

  // A skipped round still exports its question and judgment.
  const skippedQuestion = marker("skippedquestion");
  const skippedReason = marker("skippedreason");
  expected.push(skippedQuestion, skippedReason, "Skipped");
  const textMethod = history.length > 0 ? methodById(history[0]!.methodId) : methodById(FINAL_METHOD_ID);
  const textQuestion = questionsOfMethod(textMethod)[0]!;
  history.push({
    id: "round-skipped",
    methodId: textMethod.id,
    questionId: textQuestion.id,
    stage: textMethod.stage,
    question: skippedQuestion,
    suggestions: [],
    askedAt: stamp(),
    answers: {},
    skipped: true,
    assessment: { productive: false, reason: skippedReason },
  });

  // The finished idea, in the user's words: one round per write-up
  // question, merged by step id in the PDF's finished-idea section.
  const finalMethod = methodById(FINAL_METHOD_ID);
  let finalQuote = "";
  let finalRoundId = "";
  questionsOfMethod(finalMethod).forEach((question, i) => {
    const answer = answerFor(question.format, expected);
    const asked = marker(`finalquestion${i}`);
    const reason = marker(`finaljudgment${i}`);
    expected.push(asked, reason);
    const id = `round-final-${i}`;
    if (i === 0) {
      finalRoundId = id;
      if (answer.kind === "fields") {
        const first = question.format.kind === "fields" ? question.format.fields[0] : undefined;
        if (first !== undefined) finalQuote = answer.values[first.id] ?? "";
        expected.push(finalQuote);
      }
    }
    history.push({
      id,
      methodId: FINAL_METHOD_ID,
      questionId: question.id,
      stage: "final",
      question: asked,
      suggestions: [],
      askedAt: stamp(),
      answers: { [question.step.id]: answer },
      skipped: false,
      assessment: { productive: true, reason },
    });
  });

  const orphanQuote = marker("orphanidea");
  const pivotReason = marker("pivotreason");
  expected.push(textQuote, orphanQuote, pivotReason);
  const pendingQuestion = marker("pendingquestion");
  expected.push(pendingQuestion);

  const session: Session = {
    version: 2,
    id: "pdf-fixture-session",
    prompt: `Aerospace idea ${marker("prompttoken")} 🚀`,
    createdAt: "2026-01-02T09:30:00.000Z",
    stage: "final",
    history,
    pending: { id: "round-pending", methodId: textMethod.id, questionId: textQuestion.id, stage: textMethod.stage, question: pendingQuestion, suggestions: [], askedAt: stamp() },
    ideas: [
      { id: "idea-1", roundId: textRoundId, quote: textQuote },
      { id: "idea-2", roundId: finalRoundId, quote: finalQuote },
      { id: "idea-3", roundId: "missing-round", quote: orphanQuote },
    ],
    pivots: [
      {
        afterRoundId: textRoundId,
        trigger: "stuck-streak",
        reason: pivotReason,
        fromMethodId: textMethod.id,
        toMethodId: FINAL_METHOD_ID,
      },
    ],
  };
  expected.push(session.prompt, "Stuck streak", methodById(textMethod.id).title);
  return { session, expected: expected.filter((s) => s !== ""), textMethodTitle, textMethodPages };
}

/**
 * Join extracted items, undo soft-hyphen breaks and ligature glyphs.
 * Arabic shaping extracts as presentation forms, which NFKC folds back to
 * the standard letters the user typed.
 */
function normalizeExtracted(raw: string): string {
  return raw
    .normalize("NFKC")
    // Arabic shaping can leak a C0 control into ToUnicode before the final
    // alef; the glyphs themselves are correct, so drop controls here.
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")
    .replace(/[-\u00ad]\s*\n\s*/g, "")
    .replaceAll(SOFT_HYPHEN, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeNeedle(needle: string): string {
  return normalizeExtracted(needle);
}

/** RTL runs may extract in visual order; accept a code-point reversal too. */
function containsText(haystack: string, needle: string): boolean {
  const n = normalizeNeedle(needle);
  if (haystack.includes(n)) return true;
  const reversed = [...n].reverse().join("");
  return reversed !== n && haystack.includes(reversed);
}

async function extractText(buffer: Buffer): Promise<string> {
  const pdf = await getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : " "}` : "")).join(""));
  }
  return pages.join("\n");
}

describe("SessionDocument PDF rendering", () => {
  // If this fails: some answer kind, idea, pivot or long-token wrapping is
  // missing/clipped in the export, or a script/emoji run has no glyph.
  it("renders every answer kind, scripts, emoji and long tokens into extractable text", async () => {
    const { session, expected, textMethodTitle, textMethodPages } = buildFixture();
    const buffer = await renderToBuffer(<SessionDocument session={session} />);
    expect(buffer.subarray(0, 4).toString("utf8")).toBe("%PDF");
    const text = normalizeExtracted(await extractText(buffer));
    const missing = expected.filter((needle) => !containsText(text, needle));
    expect(missing, `missing from PDF text: ${JSON.stringify(missing)}`).toEqual([]);
    expect(containsText(text, textMethodTitle)).toBe(true);
    expect(containsText(text, textMethodPages)).toBe(true);
    expect(containsText(text, "Your finished idea")).toBe(true);
    expect(containsText(text, "Ideas captured")).toBe(true);
    expect(containsText(text, "Pivots")).toBe(true);
  }, 180_000);

  // If this fails: the cover legend misstates the session (wrong round or
  // pivot counts, missing skipped/pivot marks), so the printed cross-section
  // cannot be trusted against the record that follows.
  it("draws the cover rings legend with the session's own counts", async () => {
    const { session } = buildFixture();
    const text = normalizeExtracted(await extractText(await renderToBuffer(<SessionDocument session={session} />)));
    expect(containsText(text, `${session.history.length} questions`)).toBe(true);
    expect(containsText(text, "1 pivot")).toBe(true);
    expect(containsText(text, "A knot — the brainstorm changed direction")).toBe(true);
    expect(containsText(text, "Dashed — a question was skipped")).toBe(true);
    expect(containsText(text, "One ring for every question you answered.")).toBe(true);
  }, 120_000);

  // If this fails: the "not written yet" state or empty sections wrongly
  // crash or vanish for a fresh session.
  it("states plainly when there is no finished idea, ideas or pivots yet", async () => {
    const { session } = buildFixture();
    const fresh: Session = { ...session, history: [], ideas: [], pivots: [], pending: null };
    const buffer = await renderToBuffer(<SessionDocument session={fresh} />);
    const text = normalizeExtracted(await extractText(buffer));
    expect(containsText(text, session.prompt)).toBe(true);
    expect(containsText(text, "No finished idea has been written yet.")).toBe(true);
    expect(containsText(text, "No ideas have been captured yet.")).toBe(true);
    expect(containsText(text, "The brainstorm never changed direction.")).toBe(true);
  }, 60_000);
});

describe("PDF text preparation", () => {
  // If this fails: an uncovered character renders as a missing-glyph box or
  // is dropped instead of an explicit replacement, or controls leak through.
  it("replaces uncovered code points and controls explicitly", () => {
    expect(cleanPdfText("a\tbc")).toBe("a b c");
    expect(cleanPdfText("ก")).toBe(REPLACEMENT_CHAR); // Thai: no shipped font covers it
    expect(cleanPdfText("\uD800x")).toBe(`${REPLACEMENT_CHAR}x`); // lone surrogate
    expect(cleanPdfText("你好 مرحبا שלום 🚀 café")).toBe("你好 مرحبا שלום 🚀 café");
  });

  // If this fails: a very long unbroken token clips off the page edge.
  it("breaks only long tokens, at soft hyphens", () => {
    const long = "word".repeat(30);
    const broken = breakLongTokens(long);
    expect(broken).toContain(SOFT_HYPHEN);
    expect(broken.replaceAll(SOFT_HYPHEN, "")).toBe(long);
    expect(breakLongTokens("short words here")).toBe("short words here");
  });

  // If this fails: a script run is set in a font without its glyphs (CJK in
  // the Latin font renders as boxes), or the CJK fonts load unnecessarily.
  it("segments runs by script with joining code points kept together", () => {
    expect(isCovered(0x4e16)).toBe(true); // 世
    expect(isCovered(0x1f680)).toBe(true); // 🚀
    expect(isCovered(0x0e01)).toBe(false); // ก Thai, not shipped
    const runs = segmentRuns("hi 世界 🚀 مرحبا");
    const families = runs.map((r) => r.family[0]);
    expect(families).toContain("Noto Sans");
    expect(families).toContain("Noto Sans SC");
    expect(families).toContain("Noto Emoji");
    expect(families).toContain("Noto Sans Arabic");
    const latinOnly = segmentRuns("plain latin text");
    expect(latinOnly.every((r) => r.family[0] === "Noto Sans")).toBe(true);
  });
});

describe("long exports", () => {
  // If this fails: a brainstorm long enough to span several pages crashes the
  // export ("unsupported number"), so the user cannot download their idea.
  it("renders a history that spans many pages", async () => {
    const { session } = buildFixture();
    const history = Array.from({ length: 6 }, (_, copy) =>
      session.history.map((round) => ({ ...round, id: `${round.id}-${copy}` })),
    ).flat();
    const buffer = await renderToBuffer(<SessionDocument session={{ ...session, history }} />);
    expect(buffer.subarray(0, 4).toString("utf8")).toBe("%PDF");
  }, 120_000);
});

describe("agent Markdown in the PDF", () => {
  // If this fails: tables, checklists or bold from the agent export as raw markup.
  it("draws question markup instead of printing it", async () => {
    const { session } = buildFixture();
    const question = "**Bolded** opening\n\n| Headcell | Other |\n| --- | --- |\n| bodycell | *slanted* |\n\n- [x] taskdone\n\n1. numbered";
    const marked: Session = { ...session, history: session.history.map((r, i) => (i === 0 ? { ...r, question } : r)) };
    const text = normalizeExtracted(await extractText(await renderToBuffer(<SessionDocument session={marked} />)));
    for (const word of ["Bolded", "Headcell", "bodycell", "slanted", "taskdone", "numbered"]) {
      expect(text).toContain(word);
    }
    for (const markup of ["**", "| ---", "[x]", "*slanted*"]) expect(text).not.toContain(markup);
  }, 120_000);
});
