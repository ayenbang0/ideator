import { describe, expect, it } from "vitest";
import { FINAL_BUDGET, STAGE_BUDGET, isWritten, pacedStage, progress } from "./pacing";
import { methodById } from "./catalog/index";
import { FINAL_METHOD_ID } from "./method";
import { questionsOfMethod } from "./questions";
import type { AnsweredRound, Session } from "./session";

let counter = 0;
function round(methodId: string, questionId = "q1", skipped = false): AnsweredRound {
  counter++;
  return {
    id: `r${counter}`,
    methodId,
    questionId,
    stage: "survey",
    question: "Q?",
    suggestions: [],
    askedAt: "2026-01-01T00:00:00.000Z",
    answers: skipped ? {} : { q1: { kind: "text", text: "thoughtful words here" } },
    skipped,
    assessment: null,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    version: 2,
    id: "s1",
    prompt: "Aerospace toys",
    createdAt: "2026-01-01T00:00:00.000Z",
    stage: "survey",
    history: [],
    pending: null,
    ideas: [],
    pivots: [],
    ...overrides,
  };
}

// `n` rounds outside the write-up, which are what fill the stage budgets.
const spent = (n: number) => Array.from({ length: n }, () => round("some-method"));

describe("pacedStage budgets", () => {
  // If this fails: the stage must advance exactly when its question budget is spent, not before.
  it("advances exactly at each stage budget", () => {
    const survey = STAGE_BUDGET.survey;
    expect(pacedStage(session({ history: spent(survey - 1) }))).toBe("survey");
    expect(pacedStage(session({ history: spent(survey) }))).toBe("grid");

    const gridEnd = survey + STAGE_BUDGET.grid;
    expect(pacedStage(session({ history: spent(gridEnd - 1) }))).toBe("grid");
    expect(pacedStage(session({ history: spent(gridEnd) }))).toBe("dig");
  });

  // If this fails: spending the sift budget must land in the write-up, and later non-final rounds must never pull it back.
  it("reaches final when the sift budget is spent", () => {
    const beforeFinal =
      STAGE_BUDGET.survey + STAGE_BUDGET.grid + STAGE_BUDGET.dig;
    expect(pacedStage(session({ history: spent(beforeFinal + STAGE_BUDGET.sift - 1) }))).toBe("sift");
    expect(pacedStage(session({ history: spent(beforeFinal + STAGE_BUDGET.sift) }))).toBe("final");
  });

  // If this fails: pacing must never move the stage backwards from where the session already is.
  it("never moves backwards", () => {
    expect(pacedStage(session({ stage: "dig", history: [] }))).toBe("dig");
    expect(pacedStage(session({ stage: "grid", history: spent(1) }))).toBe("grid");
    expect(pacedStage(session({ stage: "final", history: spent(2) }))).toBe("final");
  });

  // If this fails: write-up rounds must not count toward the earlier stage budgets.
  it("does not count final rounds toward stage budgets", () => {
    const s = session({ history: [round(FINAL_METHOD_ID, "write-up:name"), ...spent(1)] });
    expect(pacedStage(s)).toBe("survey");
  });
});

describe("progress", () => {
  // If this fails: a stage shows more done than its budget, or a stage is missing from the display.
  it("reports every stage with done capped at budget", () => {
    const s = session({ history: spent(STAGE_BUDGET.survey + 1) });
    const p = progress(s);
    expect(p.stages.map((x) => x.stage)).toEqual(["survey", "grid", "dig", "sift", "final"]);
    for (const st of p.stages) expect(st.done).toBeLessThanOrEqual(st.budget);
    expect(p.stages[0]).toMatchObject({ stage: "survey", done: STAGE_BUDGET.survey, budget: STAGE_BUDGET.survey });
    expect(p.stages[1].done).toBe(1);
    expect(p.stages[4].budget).toBe(FINAL_BUDGET);
  });

  // If this fails: the total counts questions that will never be asked after the session jumps to the write-up.
  it("counts only the write-up as upcoming after finishing early", () => {
    const p = progress(session({ stage: "final", history: spent(2) }));
    expect(p.upcoming).toEqual(Array.from({ length: FINAL_BUDGET }, () => "final"));
  });

  // If this fails: a fresh session promises a different number of questions than the budgets add up to.
  it("counts every budgeted question as upcoming at the start", () => {
    const budgeted = STAGE_BUDGET.survey + STAGE_BUDGET.grid + STAGE_BUDGET.dig + STAGE_BUDGET.sift;
    expect(progress(session()).upcoming).toHaveLength(budgeted + FINAL_BUDGET);
  });
});

describe("isWritten", () => {
  const finalQuestions = questionsOfMethod(methodById(FINAL_METHOD_ID));

  // If this fails: with even one write-up question still open the session must not count as written.
  it("is false while a write-up question is still open", () => {
    const answered = finalQuestions.slice(0, -1).map((q) => round(FINAL_METHOD_ID, q.id, true));
    expect(isWritten(session({ stage: "final", history: answered }))).toBe(false);
    expect(isWritten(session({ stage: "final", history: [] }))).toBe(false);
  });

  // If this fails: once every write-up question is answered or skipped the session must count as written.
  it("is true when all write-up questions are answered or skipped", () => {
    const rounds = finalQuestions.map((q, i) =>
      i % 2 === 0 ? round(FINAL_METHOD_ID, q.id, true) : round(FINAL_METHOD_ID, q.id),
    );
    expect(isWritten(session({ stage: "final", history: rounds }))).toBe(true);
  });

  // If this fails: FINAL_BUDGET must equal the number of write-up questions, or progress and pacing disagree.
  it("FINAL_BUDGET equals the write-up question count", () => {
    expect(FINAL_BUDGET).toBe(finalQuestions.length);
    expect(finalQuestions.length).toBeGreaterThan(0);
  });
});
