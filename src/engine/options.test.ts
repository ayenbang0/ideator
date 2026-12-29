import { describe, expect, it } from "vitest";
import { resolveOptions } from "./options";
import type { AnsweredRound, Session } from "./session";

let roundCounter = 0;
function round(methodId: string, answers: AnsweredRound["answers"], skipped = false): AnsweredRound {
  return {
    id: `r-${methodId}-${++roundCounter}`,
    methodId,
    questionId: "q1",
    stage: "survey",
    question: "Question?",
    suggestions: [],
    askedAt: "2026-01-01T00:00:00.000Z",
    answers,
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

const textAnswer = (text: string) => ({ kind: "text" as const, text });

// If this fails: fixed options must be cleaned (trimmed, deduped, blanks dropped) for the UI.
it("fixed source returns trimmed unique non-empty options", () => {
  const out = resolveOptions({ from: "fixed", options: [" a ", "a", "", "  ", "b"] }, session(), {});
  expect(out).toEqual(["a", "b"]);
});

// If this fails: a step source must read the draft answer of that earlier step in the method's run.
it("step source reads strings from the draft answer", () => {
  const out = resolveOptions({ from: "step", stepId: "list1" }, session(), {
    list1: { kind: "list", sections: { s: [" one ", "two", "one"] } },
  });
  expect(out).toEqual(["one", "two"]);
});

// If this fails: a missing step answer must resolve to no options, not throw or leak earlier rounds.
it("step source with no draft answer resolves empty", () => {
  const s = session({ history: [round("m1", { q: textAnswer("from history") })] });
  expect(resolveOptions({ from: "step", stepId: "q" }, s, {})).toEqual([]);
});

// If this fails: a round source must use the latest non-skipped round of that method, merging its partial answers across rounds.
it("round source resolves from the latest non-skipped round of the method", () => {
  const s = session({
    history: [
      round("m1", { q: textAnswer("first version") }),
      round("m1", { q: textAnswer("second version") }),
      round("m1", {}, true),
      round("m2", { q: textAnswer("other method") }),
    ],
  });
  expect(resolveOptions({ from: "round", methodId: "m1", stepId: "q" }, s, {})).toEqual(["second version"]);
});

// If this fails: unknown method/step in a round source resolves empty so eligibility can reject the method.
it("round source for unknown method or step resolves empty", () => {
  const s = session({ history: [round("m1", { q: textAnswer("hello there friend") })] });
  expect(resolveOptions({ from: "round", methodId: "nope", stepId: "q" }, s, {})).toEqual([]);
  expect(resolveOptions({ from: "round", methodId: "m1", stepId: "missing" }, s, {})).toEqual([]);
});

// If this fails: the ideas source must be exactly the captured quotes, deduped.
it("ideas source returns deduped captured quotes", () => {
  const s = session({
    ideas: [
      { id: "i1", roundId: "r1", quote: "solar kites" },
      { id: "i2", roundId: "r2", quote: " solar kites " },
      { id: "i3", roundId: "r2", quote: "paper planes" },
    ],
  });
  expect(resolveOptions({ from: "ideas" }, s, {})).toEqual(["solar kites", "paper planes"]);
});

describe("resolveOptions", () => {
  // If this fails: duplicate strings within one list answer must not become duplicate options.
  it("dedupes within a single answer", () => {
    const out = resolveOptions({ from: "step", stepId: "q" }, session(), {
      q: { kind: "choice", selected: ["a", "a", " b "] },
    });
    expect(out).toEqual(["a", "b"]);
  });
});
