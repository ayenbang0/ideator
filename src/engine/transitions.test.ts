import { describe, expect, it, vi } from "vitest";
import { createSession, skipPending, submitAnswers } from "./transitions";
import type { Method } from "./method";
import type { Session } from "./session";

const fx = vi.hoisted(() => {
  type M = Method;
  const METHODS: M[] = [
    {
      id: "m-text",
      stage: "survey",
      title: "Text method",
      source: { pages: "p. 1", chapter: "Ch1" },
      purpose: "Ask something",
      lead: "Lead text",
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
      lead: "Lead two",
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

function pendingSession(methodId: string): Session {
  return {
    version: 1,
    id: "s1",
    prompt: "Aerospace toys",
    createdAt: "2026-01-01T00:00:00.000Z",
    stage: "survey",
    history: [],
    pending: { id: "p1", methodId, stage: "survey", lead: "Hi", askedAt: "2026-01-01T00:00:00.000Z" },
    ideas: [],
    pivots: [],
  };
}

describe("createSession", () => {
  // If this fails: a new session must start in survey with trimmed prompt and the given id/time.
  it("creates a survey session with trimmed prompt", () => {
    const s = createSession("  Aerospace toys  ", { now: new Date("2026-01-01T00:00:00.000Z"), id: "abc" });
    expect(s).toMatchObject({ id: "abc", prompt: "Aerospace toys", stage: "survey", pending: null, history: [] });
    expect(s.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  // If this fails: blank or over-long prompts must be rejected at creation, not stored.
  it.each(["", "   ", "x".repeat(501)])("rejects prompt %j", (prompt) => {
    expect(() => createSession(prompt, { now: new Date(), id: "x" })).toThrow();
  });
});

describe("submitAnswers", () => {
  // If this fails: submitting must move pending to history unjudged and clear pending, without mutating input.
  it("moves pending into history unjudged", () => {
    const s = pendingSession("m-text");
    const out = submitAnswers(s, { q1: { kind: "text", text: "a real answer here" } });
    expect(out.pending).toBeNull();
    expect(out.history).toHaveLength(1);
    expect(out.history[0]).toMatchObject({ methodId: "m-text", skipped: false, assessment: null });
    expect(s.pending).not.toBeNull();
    expect(s.history).toHaveLength(0);
  });

  // If this fails: submitting with nothing pending must throw instead of fabricating a round.
  it("throws when nothing is pending", () => {
    const s = pendingSession("m-text");
    s.pending = null;
    expect(() => submitAnswers(s, { q1: { kind: "text", text: "x y z" } })).toThrow(/no pending/i);
  });

  // If this fails: a missing step answer must be rejected.
  it("throws when a step answer is missing", () => {
    expect(() => submitAnswers(pendingSession("m-two-step"), {
      list1: { kind: "list", sections: { s: ["one"] } },
    })).toThrow(/pick one/i);
  });

  // If this fails: an answer failing format validation must be rejected with the problem named.
  it("throws when an answer fails validation", () => {
    expect(() => submitAnswers(pendingSession("m-text"), { q1: { kind: "text", text: "   " } })).toThrow(/Write an answer/);
  });

  // If this fails: answers for steps that do not exist must be rejected, not silently stored.
  it("throws on unknown step ids", () => {
    expect(() => submitAnswers(pendingSession("m-text"), {
      q1: { kind: "text", text: "a real answer" },
      bogus: { kind: "text", text: "extra" },
    })).toThrow(/bogus/);
  });

  // If this fails: a later step-source choice must resolve against the just-submitted earlier step.
  it("resolves step sources against the submitted draft", () => {
    const out = submitAnswers(pendingSession("m-two-step"), {
      list1: { kind: "list", sections: { s: ["alpha", "beta"] } },
      pick1: { kind: "choice", selected: ["beta"] },
    });
    expect(out.history).toHaveLength(1);
  });

  // If this fails: picking a value the user never listed in the earlier step must be rejected.
  it("rejects a step-source pick that was never listed", () => {
    expect(() => submitAnswers(pendingSession("m-two-step"), {
      list1: { kind: "list", sections: { s: ["alpha"] } },
      pick1: { kind: "choice", selected: ["gamma"] },
    })).toThrow(/Pick from the listed options/);
  });
});

describe("skipPending", () => {
  // If this fails: skipping must record an empty skipped round and clear pending.
  it("records the pending round as skipped", () => {
    const out = skipPending(pendingSession("m-text"));
    expect(out.pending).toBeNull();
    expect(out.history[0]).toMatchObject({ methodId: "m-text", skipped: true, assessment: null, answers: {} });
  });

  // If this fails: skipping with nothing pending must throw.
  it("throws when nothing is pending", () => {
    const s = pendingSession("m-text");
    s.pending = null;
    expect(() => skipPending(s)).toThrow(/no pending/i);
  });
});
