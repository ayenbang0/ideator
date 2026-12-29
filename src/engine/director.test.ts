import { describe, expect, it, vi } from "vitest";
import { candidates, isEligible, stageReady } from "./director";
import { isUnproductiveFloor, stuckStreak } from "./productivity";
import type { AnswerFormat } from "./formats";
import type { Method, Stage } from "./method";
import type { AnsweredRound, Session } from "./session";

const fx = vi.hoisted(() => {
  type M = Method;
  type F = AnswerFormat;
  type S = Stage;
  const make = (
    id: string,
    stage: S,
    chapter: string,
    format: F,
    opts: { roles?: M["roles"]; repeatable?: boolean; extraSteps?: M["steps"][number][] } = {},
  ): M => ({
    id,
    stage,
    title: `Title ${id}`,
    source: { pages: "p. 1", chapter },
    purpose: `Purpose of ${id}`,
    lead: `Lead for ${id}`,
    steps: [{ id: "q1", prompt: `Question for ${id}`, format }, ...(opts.extraSteps ?? [])],
    roles: opts.roles ?? [],
    stuckSignal: `Stuck signal for ${id}`,
    repeatable: opts.repeatable ?? false,
  });
  const text = { kind: "text", multiline: true } as const;
  const fields = { kind: "fields", fields: [{ id: "f1", label: "Field", required: true }] } as const;
  const list = { kind: "list", sections: [{ id: "sec", label: "Section", min: 1 }] } as const;
  const METHODS: M[] = [
    make("s-text-gate", "survey", "Ch1", text, { roles: ["gate"] }),
    make("s-fields-gate", "survey", "Ch1", fields, { roles: ["gate"] }),
    make("s-list-gate", "survey", "Ch2", list, { roles: ["gate"] }),
    make("s-free-text", "survey", "Ch2", text, { repeatable: true }),
    make("s-unstuck-a", "survey", "Ch3", text, { roles: ["unstuck"], repeatable: true }),
    make("s-unstuck-b", "survey", "Ch3", list, { roles: ["unstuck"], repeatable: true }),
    make("s-step-choice", "survey", "Ch2", text, {
      repeatable: true,
      extraSteps: [{
        id: "q2",
        prompt: "Pick from your list",
        format: { kind: "choice", options: { from: "step", stepId: "q1" }, min: 2, max: 3, allowCustom: false },
      }],
    }),
    make("g-text-gate", "grid", "Ch4", text, { roles: ["gate"] }),
    make("g-unstuck", "grid", "Ch5", text, { roles: ["unstuck"], repeatable: true }),
    make("g-ideas-choice", "grid", "Ch4", {
      kind: "choice", options: { from: "ideas" }, min: 1, max: 3, allowCustom: false,
    }),
    make("g-rank-round", "grid", "Ch4", {
      kind: "rank", options: { from: "round", methodId: "s-list-gate", stepId: "q1" }, top: 2,
    }),
    make("d-text-gate", "dig", "Ch6", text, { roles: ["gate"] }),
    make("d-unstuck", "dig", "Ch7", text, { roles: ["unstuck"], repeatable: true }),
    make("t-text-gate", "sift", "Ch8", text, { roles: ["gate"] }),
    make("t-unstuck-a", "sift", "Ch9", text, { roles: ["unstuck"], repeatable: true }),
    make("t-unstuck-b", "sift", "Ch10", text, { roles: ["unstuck"], repeatable: true }),
    make("final-idea", "final", "Final", fields, { repeatable: true }),
  ];
  const byId = new Map(METHODS.map((m) => [m.id, m]));
  return {
    METHODS,
    byId,
    methodById(id: string): M {
      const m = byId.get(id);
      if (!m) throw new Error(`Unknown method: ${id}`);
      return m;
    },
  };
});

vi.mock("./catalog/index", () => ({ METHODS: fx.METHODS, methodById: fx.methodById, isMethodId: (id: string) => fx.byId.has(id) }));

let counter = 0;
function session(overrides: Partial<Session> = {}): Session {
  return {
    version: 1,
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

function answered(
  methodId: string,
  answers: AnsweredRound["answers"],
  opts: { skipped?: boolean; productive?: boolean | null } = {},
): AnsweredRound {
  const method = fx.byId.get(methodId);
  counter++;
  return {
    id: `r${counter}`,
    methodId,
    stage: (method?.stage ?? "survey") as Stage,
    lead: "",
    askedAt: "2026-01-01T00:00:00.000Z",
    answers,
    skipped: opts.skipped ?? false,
    assessment: opts.productive === undefined ? null : { productive: opts.productive, reason: "test" },
  };
}

const text = (t: string) => ({ kind: "text" as const, text: t });
const goodText = text("solar kites for curious kids everywhere");
const badText = text("idk");

describe("isUnproductiveFloor", () => {
  // If this fails: a skipped round must count as unproductive whatever the model says.
  it("skipped round is on the floor", () => {
    expect(isUnproductiveFloor(answered("s-text-gate", {}, { skipped: true }), [])).toBe(true);
  });

  // If this fails: known non-answers ("idk", "I don't know", punctuation) must be floor-false productivity.
  it.each(["idk", "I don't know.", "no idea", "!!!", "n/a", "pass"])("non-answer %j is on the floor", (value) => {
    expect(isUnproductiveFloor(answered("s-text-gate", { q1: text(value) }), [])).toBe(true);
  });

  // If this fails: a two-word text answer must hit the under-3-words floor for text steps.
  it("under 3 words on a text step is on the floor", () => {
    expect(isUnproductiveFloor(answered("s-text-gate", { q1: text("hello there") }), [])).toBe(true);
  });

  // If this fails: fields answers totaling under 3 words must hit the floor.
  it("under 3 words across fields is on the floor", () => {
    const r = answered("s-fields-gate", { q1: { kind: "fields", values: { f1: "two words" } } });
    expect(isUnproductiveFloor(r, [])).toBe(true);
  });

  // If this fails: a real multi-word answer must not be floored merely for being short-ish prose.
  it("a substantive answer is not on the floor", () => {
    expect(isUnproductiveFloor(answered("s-text-gate", { q1: goodText }), [])).toBe(false);
  });

  // If this fails: repeating earlier text verbatim (case-insensitively) with nothing new must be floored.
  it("repeating earlier text with nothing new is on the floor", () => {
    const earlier = [answered("s-text-gate", { q1: goodText })];
    const r = answered("s-free-text", { q1: text("SOLAR   KITES FOR CURIOUS KIDS EVERYWHERE") });
    expect(isUnproductiveFloor(r, earlier)).toBe(true);
  });

  // If this fails: repeating old text plus a new string must not be floored.
  it("repeating old text plus something new is not on the floor", () => {
    const earlier = [answered("s-text-gate", { q1: goodText })];
    const r = answered("s-list-gate", { q1: { kind: "list", sections: { sec: ["solar kites for curious kids everywhere", "paper planes for babies"] } } });
    expect(isUnproductiveFloor(r, earlier)).toBe(false);
  });

  // If this fails: a ratings-only round is neutral, not floor-unproductive.
  it("a scale-only round is not on the floor", () => {
    const r = answered("s-free-text", { q1: { kind: "scale", values: { s1: 2 } } });
    expect(isUnproductiveFloor(r, [])).toBe(false);
  });
});

describe("stuckStreak", () => {
  // If this fails: two trailing unproductive judged rounds must read as a streak of 2, a productive one breaks it.
  it("counts trailing unproductive rounds and stops at a productive one", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: badText }, { productive: false }),
        answered("s-fields-gate", { q1: badText }, { productive: true }),
        answered("s-list-gate", { q1: badText }, { productive: false }),
        answered("s-free-text", { q1: badText }, { productive: false }),
      ],
    });
    expect(stuckStreak(s)).toBe(2);
  });

  // If this fails: neutral rounds must neither extend nor break the streak.
  it("neutral rounds neither extend nor break the streak", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: badText }, { productive: false }),
        answered("s-fields-gate", { q1: { kind: "scale", values: { a: 1 } } }, { productive: null }),
        answered("s-list-gate", { q1: badText }, { productive: false }),
      ],
    });
    expect(stuckStreak(s)).toBe(2);
  });

  // If this fails: rounds before the last pivot must not count toward the current streak.
  it("only rounds after the last pivot count", () => {
    const first = answered("s-text-gate", { q1: badText }, { productive: false });
    const second = answered("s-fields-gate", { q1: badText }, { productive: false });
    const third = answered("s-list-gate", { q1: badText }, { productive: false });
    const s = session({
      history: [first, second, third],
      pivots: [{ afterRoundId: second.id, trigger: "user", reason: "change", fromMethodId: second.methodId, toMethodId: third.methodId }],
    });
    expect(stuckStreak(s)).toBe(1);
  });

  // If this fails: an unjudged floor round (the one being judged this turn) must extend the streak.
  it("an unjudged floor round extends the streak", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: badText }, { productive: false }),
        answered("s-fields-gate", { q1: badText }),
      ],
    });
    expect(stuckStreak(s)).toBe(2);
  });

  // If this fails: an unjudged substantive round must break the streak until judged.
  it("an unjudged substantive round breaks the streak", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: badText }, { productive: false }),
        answered("s-fields-gate", { q1: goodText }),
      ],
    });
    expect(stuckStreak(s)).toBe(0);
  });
});

describe("isEligible", () => {
  // If this fails: a choice-from-ideas method must wait until an idea exists.
  it("ideas-sourced choice needs at least one idea", () => {
    const m = fx.byId.get("g-ideas-choice")!;
    expect(isEligible(m, session({ stage: "grid" }))).toBe(false);
    expect(isEligible(m, session({
      stage: "grid",
      ideas: [{ id: "i1", roundId: "r0", quote: "solar kites" }],
    }))).toBe(true);
  });

  // If this fails: a rank-from-round method needs 2 resolved strings from that round.
  it("round-sourced rank needs two strings from the source round", () => {
    const m = fx.byId.get("g-rank-round")!;
    expect(isEligible(m, session({ stage: "grid" }))).toBe(false);
    const oneItem = session({
      stage: "grid",
      history: [answered("s-list-gate", { q1: { kind: "list", sections: { sec: ["only one item here"] } } }, { productive: true })],
    });
    expect(isEligible(m, oneItem)).toBe(false);
    const twoItems = session({
      stage: "grid",
      history: [answered("s-list-gate", { q1: { kind: "list", sections: { sec: ["first item", "second item"] } } }, { productive: true })],
    });
    expect(isEligible(m, twoItems)).toBe(true);
  });

  // If this fails: the method of the last round must never be eligible immediately again.
  it("the last round's method is ineligible", () => {
    const m = fx.byId.get("s-free-text")!;
    const s = session({ history: [answered("s-free-text", { q1: goodText }, { productive: true })] });
    expect(isEligible(m, s)).toBe(false);
  });

  // If this fails: a non-repeatable method answered once must not be offered again; skipped does not count as answered.
  it("non-repeatable answered once is ineligible, but skipped still eligible", () => {
    const m = fx.byId.get("s-text-gate")!;
    const answeredOnce = session({
      history: [
        answered("s-text-gate", { q1: goodText }, { productive: true }),
        answered("s-fields-gate", { q1: { kind: "fields", values: { f1: "some words here" } } }, { productive: true }),
      ],
    });
    expect(isEligible(m, answeredOnce)).toBe(false);
    const skippedOnce = session({
      history: [
        answered("s-text-gate", {}, { skipped: true }),
        answered("s-fields-gate", { q1: { kind: "fields", values: { f1: "some words here" } } }, { productive: true }),
      ],
    });
    expect(isEligible(m, skippedOnce)).toBe(true);
  });

  // If this fails: same-method step sources must not block eligibility.
  it("step sources inside the method are always fine", () => {
    const m = fx.byId.get("s-step-choice")!;
    expect(isEligible(m, session())).toBe(true);
  });
});

describe("candidates", () => {
  // If this fails: a fresh session must offer the stage's unrun gates first, in catalog order.
  it("fresh session offers the first three gates onward", () => {
    const c = candidates(session());
    expect(c.onward.map((m) => m.id)).toEqual(["s-text-gate", "s-fields-gate", "s-list-gate"]);
  });

  // If this fails: onward must never contain the last round's method.
  it("onward excludes the last method and offers remaining gates", () => {
    const s = session({ history: [answered("s-text-gate", { q1: goodText }, { productive: true })] });
    const c = candidates(s);
    expect(c.onward.map((m) => m.id)).toEqual(["s-fields-gate", "s-list-gate"]);
  });

  // If this fails: with gates done, onward must be least-recently-used stage methods, up to 5.
  it("after gates, onward is least-recently-used first capped at 5", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: goodText }, { productive: true }),
        answered("s-fields-gate", { q1: { kind: "fields", values: { f1: "some thoughtful words" } } }, { productive: true }),
        answered("s-list-gate", { q1: { kind: "list", sections: { sec: ["an item"] } } }, { productive: true }),
      ],
    });
    const c = candidates(s);
    expect(c.onward.length).toBeGreaterThan(0);
    expect(c.onward.length).toBeLessThanOrEqual(5);
    expect(c.onward[0].id).toBe("s-free-text");
    expect(c.onward.map((m) => m.id)).not.toContain("s-list-gate");
  });

  // If this fails: pivot must come from another chapter, unstuck first, and not repeat the last method.
  it("pivot offers unstuck methods from another chapter than the last round", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: goodText }, { productive: true }),
        answered("s-list-gate", { q1: { kind: "list", sections: { sec: ["an item"] } } }, { productive: false }),
      ],
    });
    const c = candidates(s);
    expect(c.pivot[0].id).toBe("s-unstuck-a");
    expect(c.pivot.every((m) => m.source.chapter !== "Ch2")).toBe(true);
    expect(c.pivot.map((m) => m.id)).not.toContain("s-list-gate");
  });

  // If this fails: pivot must not offer a method run in the last 3 rounds.
  it("pivot excludes methods run in the last three rounds", () => {
    const s = session({
      history: [
        answered("s-unstuck-a", { q1: text("a thoughtful answer here") }, { productive: false }),
        answered("s-fields-gate", { q1: { kind: "fields", values: { f1: "some thoughtful words" } } }, { productive: false }),
        answered("s-list-gate", { q1: { kind: "list", sections: { sec: ["an item"] } } }, { productive: false }),
      ],
    });
    const c = candidates(s);
    expect(c.pivot.map((m) => m.id)).not.toContain("s-unstuck-a");
  });

  // If this fails: both lists must stay non-empty (repeatable fallback) even when everything non-repeatable is used up.
  it("both lists are non-empty when non-repeatables are exhausted", () => {
    const history = fx.METHODS.filter((m) => m.stage === "survey" && !m.repeatable).map((m) =>
      answered(m.id, { q1: goodText }, { productive: true })
    );
    const s = session({ history });
    const c = candidates(s);
    expect(c.onward.length).toBeGreaterThan(0);
    expect(c.pivot.length).toBeGreaterThan(0);
    expect(c.onward[0].id).not.toBe(history[history.length - 1].methodId);
  });

  // If this fails: stage final must offer only final-idea onward and sift unstuck methods as pivot.
  it("final stage offers final-idea and sift unstuck pivots", () => {
    const c = candidates(session({ stage: "final" }));
    expect(c.onward.map((m) => m.id)).toEqual(["final-idea"]);
    expect(c.pivot.map((m) => m.id)).toEqual(["t-unstuck-a", "t-unstuck-b"]);
  });
});

describe("stageReady", () => {
  const fieldsGood = { kind: "fields" as const, values: { f1: "some thoughtful words" } };
  const listGood = { kind: "list" as const, sections: { sec: ["an item"] } };

  // If this fails: gates answered plus 4 productive survey rounds must make survey ready.
  it("survey ready with gates answered and 4 productive rounds", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: goodText }, { productive: true }),
        answered("s-fields-gate", { q1: fieldsGood }, { productive: true }),
        answered("s-list-gate", { q1: listGood }, { productive: true }),
        answered("s-free-text", { q1: text("another thoughtful answer") }, { productive: true }),
      ],
    });
    expect(stageReady(s)).toBe(true);
  });

  // If this fails: skipped gates must block readiness even with enough productive rounds elsewhere.
  it("skipped gate blocks readiness", () => {
    const s = session({
      history: [
        answered("s-text-gate", {}, { skipped: true, productive: false }),
        answered("s-fields-gate", { q1: fieldsGood }, { productive: true }),
        answered("s-list-gate", { q1: listGood }, { productive: true }),
        answered("s-free-text", { q1: text("another thoughtful answer") }, { productive: true }),
        answered("s-unstuck-a", { q1: text("yet another thoughtful answer") }, { productive: true }),
      ],
    });
    expect(stageReady(s)).toBe(false);
  });

  // If this fails: fewer than the required productive rounds must block readiness.
  it("too few productive rounds blocks readiness", () => {
    const s = session({
      history: [
        answered("s-text-gate", { q1: goodText }, { productive: true }),
        answered("s-fields-gate", { q1: fieldsGood }, { productive: true }),
        answered("s-list-gate", { q1: listGood }, { productive: true }),
      ],
    });
    expect(stageReady(s)).toBe(false);
  });

  // If this fails: final stage is never "ready" to move on from.
  it("final stage is never ready", () => {
    expect(stageReady(session({ stage: "final" }))).toBe(false);
  });
});
