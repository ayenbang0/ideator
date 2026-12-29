import { describe, expect, it } from "vitest";
import { METHODS, methodById } from "./index";
import { FORMAT_KINDS } from "../formats";
import { resolveOptions } from "../options";
import { createSession, submitAnswer } from "../transitions";
import { RUN_MAX, candidates } from "../director";
import { currentRun, mergeAnswers, questionsOfMethod } from "../questions";
import { runTurn } from "../turn";
import { scriptedModel } from "../scripted";
import { FINAL_METHOD_ID, STAGES, optionSources } from "../method";
import type { Answer, AnswerFormat, OptionSource } from "../formats";
import type { Method } from "../method";
import type { Session } from "../session";
import { buildBookFormatsMarkdown } from "./markdown";

function formatsOf(method: Method): AnswerFormat[] {
  return method.steps.map((s) => s.format);
}

describe("catalog basics", () => {
  // If this fails: duplicate or blank method ids (or empty steps/prompts) would break sessions that store method ids.
  it("every method has a unique kebab id and complete fields", () => {
    const ids = METHODS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of METHODS) {
      expect(m.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(m.title.trim()).not.toBe("");
      expect(m.purpose.trim()).not.toBe("");
      expect(m.stuckSignal.trim()).not.toBe("");
      expect(m.source.pages.trim()).not.toBe("");
      expect(m.source.chapter.trim()).not.toBe("");
      expect(STAGES).toContain(m.stage);
      expect(m.steps.length).toBeGreaterThan(0);
      const stepIds = m.steps.map((s) => s.id);
      expect(new Set(stepIds).size).toBe(stepIds.length);
      // If this fails: split question ids (stepId:partId) would collide, so a stored round could map to the wrong question.
      const questionIds = questionsOfMethod(m).map((q) => q.id);
      expect(new Set(questionIds).size).toBe(questionIds.length);
      for (const step of m.steps) {
        expect(step.id.trim()).not.toBe("");
        expect(step.prompt.trim()).not.toBe("");
        if (step.help !== undefined) expect(step.help.trim()).not.toBe("");
      }
    }
  });

  // If this fails: a method id lookup must return the catalog entry (sessions store these ids).
  it("methodById resolves every catalog id", () => {
    for (const m of METHODS) expect(methodById(m.id)).toBe(m);
    expect(() => methodById("__nope__")).toThrow();
  });
});

describe("format specs are consistent", () => {
  // If this fails: some step's format spec is internally impossible (min > max, duplicate ids, empty options...).
  it("every step format is internally consistent", () => {
    const problems: string[] = [];
    const checkIds = (where: string, ids: string[]) => {
      if (new Set(ids).size !== ids.length) problems.push(`${where}: duplicate ids`);
      if (ids.some((id) => id.trim() === "")) problems.push(`${where}: blank id`);
    };
    for (const m of METHODS) {
      for (const step of m.steps) {
        const where = `${m.id}/${step.id}`;
        const f = step.format;
        if ("timerSeconds" in f && f.timerSeconds !== undefined && f.timerSeconds <= 0) {
          problems.push(`${where}: timerSeconds must be positive`);
        }
        switch (f.kind) {
          case "text":
            break;
          case "fields":
            if (f.fields.length === 0) problems.push(`${where}: fields needs at least one field`);
            checkIds(where, f.fields.map((x) => x.id));
            if (f.fields.some((x) => x.label.trim() === "")) problems.push(`${where}: blank field label`);
            break;
          case "list":
            if (f.sections.length === 0) problems.push(`${where}: list needs at least one section`);
            checkIds(where, f.sections.map((x) => x.id));
            if (f.sections.some((x) => x.min < 0)) problems.push(`${where}: list section min must be >= 0`);
            break;
          case "choice":
            if (f.min < 0 || f.max < f.min) problems.push(`${where}: choice min/max impossible`);
            break;
          case "scale":
            if (f.min >= f.max) problems.push(`${where}: scale min must be < max`);
            if (f.statements.length === 0) problems.push(`${where}: scale needs statements`);
            checkIds(where, f.statements.map((x) => x.id));
            break;
          case "table": {
            checkIds(where, f.columns.map((x) => x.id));
            for (const c of f.columns) {
              if (c.type === "choice" && c.options.length === 0) problems.push(`${where}: choice column without options`);
              if (c.type === "scale" && c.min >= c.max) problems.push(`${where}: scale column min >= max`);
            }
            if (f.rows.from === "fixed" && f.rows.labels.length === 0) problems.push(`${where}: fixed table rows empty`);
            if (f.rows.from === "open" && f.rows.min < 1) problems.push(`${where}: open table min < 1`);
            if (f.rows.from === "options" && f.rows.max < 1) problems.push(`${where}: options table max < 1`);
            break;
          }
          case "rank":
            if (f.top !== undefined && f.top < 1) problems.push(`${where}: rank top < 1`);
            break;
          case "combine":
            if (f.decks.length === 0) problems.push(`${where}: combine needs decks`);
            checkIds(where, f.decks.map((x) => x.id));
            if (f.min < 0) problems.push(`${where}: combine min < 0`);
            break;
          case "sketch":
            if (f.shapes.length === 0) problems.push(`${where}: sketch needs shapes`);
            break;
          case "photos":
            if (f.min < 0 || f.max < f.min) problems.push(`${where}: photos min/max impossible`);
            break;
        }
        for (const { source } of optionSources(m).filter((s) => s.stepId === step.id)) {
          if (source.from === "fixed") {
            if (source.options.length === 0) problems.push(`${where}: fixed source has no options`);
            const cleaned = source.options.map((o) => o.trim());
            if (cleaned.some((o) => o === "")) problems.push(`${where}: fixed source has a blank option`);
            if (new Set(cleaned).size !== cleaned.length) problems.push(`${where}: fixed source has duplicate options`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("option source references", () => {
  // If this fails: a `round` source points at a method or step that does not exist in the catalog.
  it("every round source resolves to an existing method and step", () => {
    const problems: string[] = [];
    for (const m of METHODS) {
      for (const { stepId, source } of optionSources(m)) {
        if (source.from !== "round") continue;
        const target = METHODS.find((x) => x.id === source.methodId);
        if (target === undefined) {
          problems.push(`${m.id}/${stepId}: round source ${source.methodId} does not exist`);
        } else if (!target.steps.some((s) => s.id === source.stepId)) {
          problems.push(`${m.id}/${stepId}: round source ${source.methodId}/${source.stepId} does not exist`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  // If this fails: a `step` source points at a later (or missing) step of the same method, so it can never resolve in-round.
  it("every step source points to an earlier step of the same method", () => {
    const problems: string[] = [];
    for (const m of METHODS) {
      for (const { stepIndex, stepId, source } of optionSources(m)) {
        if (source.from !== "step") continue;
        const targetIndex = m.steps.findIndex((s) => s.id === source.stepId);
        if (targetIndex === -1) problems.push(`${m.id}/${stepId}: step source ${source.stepId} missing`);
        else if (targetIndex >= stepIndex) problems.push(`${m.id}/${stepId}: step source ${source.stepId} is not earlier`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("unstuck invariant", () => {
  // If this fails: a stage with fewer than two repeatable unstuck methods (of different chapters, no external option
  // sources) can leave the director with no pivot after a pivot — design.md guarantees at least two per stage.
  it("each stage has at least two repeatable unstuck methods of different chapters with no external option sources", () => {
    for (const stage of ["survey", "grid", "dig", "sift"] as const) {
      const qualifying = METHODS.filter((m) =>
        m.stage === stage &&
        m.roles.includes("unstuck") &&
        m.repeatable &&
        optionSources(m).every(({ source }) => source.from === "fixed")
      );
      expect(qualifying.length, `stage ${stage}`).toBeGreaterThanOrEqual(2);
      expect(new Set(qualifying.map((m) => m.source.chapter)).size, `stage ${stage} chapters`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("catalog coverage", () => {
  // If this fails: there must be exactly one final method, with the contract id.
  it("exactly one final method with id FINAL_METHOD_ID", () => {
    const finals = METHODS.filter((m) => m.stage === "final");
    expect(finals).toHaveLength(1);
    expect(finals[0].id).toBe(FINAL_METHOD_ID);
  });

  // If this fails: some answer format kind is never used by any method step.
  it("every FORMAT_KINDS kind is used at least once", () => {
    const used = new Set(METHODS.flatMap((m) => formatsOf(m).map((f) => f.kind)));
    for (const kind of FORMAT_KINDS) expect(used.has(kind), `kind ${kind}`).toBe(true);
  });

  // If this fails: exercises 1..36 from the book notes are not all represented in the catalog (missing numbers are
  // listed in the assertion message; do not weaken this test to hide a gap).
  it("exercises 1..36 are all present", () => {
    const present = new Set(METHODS.flatMap((m) => (m.source.exercise !== undefined ? [m.source.exercise] : [])));
    const missing = Array.from({ length: 36 }, (_, i) => i + 1).filter((n) => !present.has(n));
    expect(missing, `missing exercises: ${missing.join(", ")}`).toEqual([]);
    for (const n of present) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(36);
    }
  });
});

describe("book-formats.md freshness", () => {
  // If this fails: docs/book-formats.md is stale — regenerate with `npm run docs:formats`.
  it("docs/book-formats.md matches the generated rendering", async () => {
    await expect(buildBookFormatsMarkdown(METHODS)).toMatchFileSnapshot("../../../docs/book-formats.md");
  });
});

/** A plausible good answer for any step format, unique per round number `n`. */
function generateAnswer(
  session: Session,
  format: AnswerFormat,
  draft: Record<string, Answer>,
  n: number,
): Answer {
  const resolve = (s: OptionSource) => resolveOptions(s, session, draft);
  const words = `thoughtful answer number ${n} about the prompt`;
  switch (format.kind) {
    case "text":
      return { kind: "text", text: words };
    case "fields":
      return {
        kind: "fields",
        values: Object.fromEntries(format.fields.map((f) => [f.id, `${words} for ${f.id}`])),
      };
    case "list":
      return {
        kind: "list",
        sections: Object.fromEntries(
          format.sections.map((s) => [
            s.id,
            Array.from({ length: Math.max(s.min, 3) }, (_, i) => `item ${n} ${s.id} entry ${i + 1}`),
          ]),
        ),
      };
    case "choice": {
      const options = resolve(format.options);
      return { kind: "choice", selected: options.slice(0, format.min) };
    }
    case "scale":
      return {
        kind: "scale",
        values: Object.fromEntries(format.statements.map((s) => [s.id, Math.floor((format.min + format.max) / 2)])),
      };
    case "table": {
      const labels =
        format.rows.from === "fixed"
          ? format.rows.labels
          : format.rows.from === "open"
            ? Array.from({ length: format.rows.min }, () => null)
            : resolve(format.rows.options).slice(0, format.rows.max);
      const rows = labels.map((label) => ({
        label,
        cells: Object.fromEntries(
          format.columns.map((c) => [
            c.id,
            c.type === "text" ? `cell ${n} ${c.id} detail` : c.type === "choice" ? c.options[0] : String(Math.floor((c.min + c.max) / 2)),
          ]),
        ),
      }));
      return { kind: "table", rows };
    }
    case "rank": {
      const options = resolve(format.options);
      const needed = Math.min(format.top ?? options.length, options.length);
      return { kind: "rank", order: options.slice(0, needed) };
    }
    case "combine":
      return {
        kind: "combine",
        picks: Object.fromEntries(format.decks.map((d) => [d.id, resolve(d.options)[0] ?? ""])),
        items: Array.from({ length: Math.max(format.min, 1) }, (_, i) => `combination ${n} suggestion ${i + 1}`),
      };
    case "sketch":
      return { kind: "sketch", shape: format.shapes[0], strokes: [[[1, 1], [2, 2]]], caption: `sketch ${n} description words` };
    case "photos":
      return {
        kind: "photos",
        items: Array.from({ length: Math.max(format.min, 1) }, (_, i) => ({ caption: `photo ${n} caption ${i + 1}` })),
      };
  }
}

describe("long simulated session (real catalog)", () => {
  // If this fails: the director repeated a method outside a continuing run (or the uncapped write-up), or offered an
  // unanswerable/unknown question, during a long scripted session against the real catalog.
  it("never repeats a method outside its run cap over 80 rounds", async () => {
    let counter = 0;
    const env = {
      now: () => new Date("2026-01-01T00:00:00.000Z"),
      newId: () => `sim-${++counter}`,
    };
    let s = createSession("Product idea for Aerospace", {
      now: new Date("2026-01-01T00:00:00.000Z"),
      id: "sim-session",
    });
    s = await runTurn(s, { type: "next" }, scriptedModel, env);
    let previousId: string | null = null;
    let consecutive = 0;
    for (let i = 1; i <= 80; i++) {
      expect(s.pending, `round ${i} has a pending question`).not.toBeNull();
      const pending = s.pending!;
      consecutive = pending.methodId === previousId ? consecutive + 1 : 1;
      previousId = pending.methodId;
      if (pending.stage !== "final") {
        expect(consecutive, `round ${i}: method run exceeded RUN_MAX`).toBeLessThanOrEqual(RUN_MAX);
      }
      const method = methodById(pending.methodId);
      expect(
        questionsOfMethod(method).some((q) => q.id === pending.questionId),
        `round ${i}: pending question is not a catalog question`,
      ).toBe(true);
      const question = questionsOfMethod(method).find((q) => q.id === pending.questionId)!;
      const draft = mergeAnswers(currentRun(s, pending.methodId).map((r) => r.answers));
      s = submitAnswer(s, generateAnswer(s, question.format, draft, i));
      s = await runTurn(s, i % 9 === 0 ? { type: "pivot" } : { type: "next" }, scriptedModel, env);
    }
    expect(s.history).toHaveLength(80);
    expect(s.pivots.length).toBeGreaterThan(0);
    const c = candidates(s);
    expect(c.onward.length).toBeGreaterThan(0);
    expect(c.pivot.length).toBeGreaterThan(0);
  });
});
