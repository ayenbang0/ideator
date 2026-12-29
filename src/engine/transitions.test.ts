import { describe, expect, it, vi } from "vitest";
import { createSession, skipPending, submitAnswer } from "./transitions";
import type { Method } from "./method";
import type { AnsweredRound, Session } from "./session";

const fx = vi.hoisted(() => {
  type M = Method;
  const METHODS: M[] = [
    {
      id: "m-text",
      stage: "survey",
      title: "Text method",
      source: { pages: "p. 1", chapter: "Ch1" },
      purpose: "Ask something",
      steps: [{ id: "q1", prompt: "Tell me something real", format: { kind: "text", multiline: true } }],
      roles: [],
      stuckSignal: "short answers",
      repeatable: true,
    },
    {
      id: "m-two-step",
      stage: "survey",
      title: "Two step method",
      source: { pages: "p. 2", chapter: "Ch1" },
      purpose: "List then pick",
      steps: [
        { id: "list1", prompt: "List things", format: { kind: "list", sections: [{ id: "s", label: "Things", min: 1 }] } },
        {
          id: "pick1",
          prompt: "Pick one",
          format: { kind: "choice", options: { from: "step", stepId: "list1" }, min: 1, max: 1, allowCustom: false },
        },
      ],
      roles: [],
      stuckSignal: "no pick",
      repeatable: true,
    },
  ];
  const byId = new Map(METHODS.map((m) => [m.id, m]));
  return {
    METHODS,
    methodById(id: string): M {
      const m = byId.get(id);
      if (!m) throw new Error(`Unknown method: ${id}`);
      return m;
    },
  };
});

vi.mock("./catalog/index", () => ({ METHODS: fx.METHODS, methodById: fx.methodById, isMethodId: (id: string) => fx.METHODS.some((m) => m.id === id) }));

function answeredRound(methodId: string, questionId: string, answers: AnsweredRound["answers"]): AnsweredRound {
  return {
    id: `hist-${methodId}-${questionId}`,
    methodId,
    questionId,
    stage: "survey",
    question: "Earlier question",
    suggestions: [],
    askedAt: "2026-01-01T00:00:00.000Z",
    answers,
    skipped: false,
    assessment: null,
  };
}

function pendingSession(methodId: string, questionId: string, history: AnsweredRound[] = []): Session {
  return {
    version: 2,
    id: "s1",
    prompt: "Aerospace toys",
    createdAt: "2026-01-01T00:00:00.000Z",
    stage: "survey",
    history,
    pending: {
      id: "p1",
      methodId,
      questionId,
      stage: "survey",
      question: "Hi",
      suggestions: [],
      askedAt: "2026-01-01T00:00:00.000Z",
    },
    ideas: [],
    pivots: [],
  };
}

describe("createSession", () => {
  // If this fails: a new session must start in survey at version 2 with trimmed prompt and the given id/time.
  it("creates a survey session with trimmed prompt", () => {
    const s = createSession("  Aerospace toys  ", { now: new Date("2026-01-01T00:00:00.000Z"), id: "abc" });
    expect(s).toMatchObject({ version: 2, id: "abc", prompt: "Aerospace toys", stage: "survey", pending: null, history: [] });
    expect(s.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  // If this fails: blank or over-long prompts must be rejected at creation, not stored.
  it.each(["", "   ", "x".repeat(501)])("rejects prompt %j", (prompt) => {
    expect(() => createSession(prompt, { now: new Date(), id: "x" })).toThrow();
  });
});

describe("submitAnswer", () => {
  // If this fails: submitting one answer must move the pending question into history unjudged, keyed by its step id, without mutating input.
  it("moves pending into history unjudged with the single answer keyed by step id", () => {
    const s = pendingSession("m-text", "q1");
    const out = submitAnswer(s, { kind: "text", text: "a real answer here" });
    expect(out.pending).toBeNull();
    expect(out.history).toHaveLength(1);
    expect(out.history[0]).toMatchObject({ methodId: "m-text", questionId: "q1", skipped: false, assessment: null });
    expect(out.history[0].answers).toEqual({ q1: { kind: "text", text: "a real answer here" } });
    expect(s.pending).not.toBeNull();
    expect(s.history).toHaveLength(0);
  });

  // If this fails: submitting with nothing pending must throw instead of fabricating a round.
  it("throws when nothing is pending", () => {
    const s = pendingSession("m-text", "q1");
    s.pending = null;
    expect(() => submitAnswer(s, { kind: "text", text: "x y z" })).toThrow(/no pending/i);
  });

  // If this fails: an answer failing format validation must be rejected with the problem named, and nothing stored.
  it("throws when an answer fails validation", () => {
    const s = pendingSession("m-text", "q1");
    expect(() => submitAnswer(s, { kind: "text", text: "   " })).toThrow(/Write an answer/);
    expect(s.history).toHaveLength(0);
  });

  // If this fails: an answer of the wrong kind for the pending question must be rejected, not stored under the step id.
  it("throws when the answer kind does not match the question format", () => {
    expect(() => submitAnswer(pendingSession("m-text", "q1"), { kind: "choice", selected: ["a"] })).toThrow(/Expected a text answer/);
  });

  // If this fails: a later step-source choice must resolve against the earlier step already answered in this run.
  it("resolves step sources against the run's earlier answers", () => {
    const history = [answeredRound("m-two-step", "list1", { list1: { kind: "list", sections: { s: ["alpha", "beta"] } } })];
    const out = submitAnswer(pendingSession("m-two-step", "pick1", history), { kind: "choice", selected: ["beta"] });
    expect(out.history).toHaveLength(2);
    expect(out.history[1].answers).toEqual({ pick1: { kind: "choice", selected: ["beta"] } });
  });

  // If this fails: picking a value the user never listed in the earlier step must be rejected.
  it("rejects a step-source pick that was never listed", () => {
    const history = [answeredRound("m-two-step", "list1", { list1: { kind: "list", sections: { s: ["alpha"] } } })];
    expect(() => submitAnswer(pendingSession("m-two-step", "pick1", history), { kind: "choice", selected: ["gamma"] })).toThrow(
      /Pick from the listed options/,
    );
  });
});

describe("skipPending", () => {
  // If this fails: skipping must record an empty skipped round and clear pending.
  it("records the pending round as skipped", () => {
    const out = skipPending(pendingSession("m-text", "q1"));
    expect(out.pending).toBeNull();
    expect(out.history[0]).toMatchObject({ methodId: "m-text", questionId: "q1", skipped: true, assessment: null, answers: {} });
  });

  // If this fails: skipping with nothing pending must throw.
  it("throws when nothing is pending", () => {
    const s = pendingSession("m-text", "q1");
    s.pending = null;
    expect(() => skipPending(s)).toThrow(/no pending/i);
  });
});
