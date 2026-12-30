import { describe, expect, it, vi } from "vitest";
import { createSession, skipPending, submitAnswer } from "./transitions";
import { questionById } from "./questions";
import { candidates } from "./director";
import { stuckStreak } from "./productivity";
import { scriptedModel } from "./scripted";
import { ModelOutputError } from "./model";
import type { Model } from "./model";
import { TurnRequestError, runTurn } from "./turn";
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
    opts: { roles?: M["roles"]; repeatable?: boolean } = {},
  ): M => ({
    id,
    stage,
    title: `Title ${id}`,
    source: { pages: "p. 1", chapter },
    purpose: `Purpose of ${id}`,
    steps: [{ id: "q1", prompt: `Question for ${id}`, format }],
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
    make("s-scale", "survey", "Ch2", {
      kind: "scale", min: 1, max: 5, minLabel: "lo", maxLabel: "hi",
      statements: [{ id: "st1", label: "Statement" }],
    }, { repeatable: true }),
    make("s-choice", "survey", "Ch2", {
      kind: "choice", options: { from: "fixed", options: ["given-pick"] }, min: 1, max: 1, allowCustom: true,
    }, { repeatable: true }),
    make("s-table", "survey", "Ch2", {
      kind: "table",
      columns: [
        { id: "note", label: "Note", required: true, type: "text" },
        { id: "verdict", label: "Verdict", required: true, type: "choice", options: ["given-verdict"] },
      ],
      rows: { from: "open", min: 1 },
    }, { repeatable: true }),
    make("s-unstuck-a", "survey", "Ch3", text, { roles: ["unstuck"], repeatable: true }),
    make("s-unstuck-b", "survey", "Ch3", list, { roles: ["unstuck"], repeatable: true }),
    make("g-text-gate", "grid", "Ch4", text, { roles: ["gate"] }),
    make("g-unstuck", "grid", "Ch5", text, { roles: ["unstuck"], repeatable: true }),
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

let idCounter = 0;
const env = () => ({
  now: () => new Date("2026-01-01T00:00:00.000Z"),
  newId: () => `new-${++idCounter}`,
});

let roundCounter = 0;
function answered(
  methodId: string,
  answers: AnsweredRound["answers"],
  opts: { productive?: boolean | null; skipped?: boolean; questionId?: string } = {},
): AnsweredRound {
  roundCounter++;
  return {
    id: `r${roundCounter}`,
    methodId,
    questionId: opts.questionId ?? "q1",
    stage: (fx.byId.get(methodId)?.stage ?? "survey") as Stage,
    question: "Question?",
    suggestions: [],
    askedAt: "2026-01-01T00:00:00.000Z",
    answers,
    skipped: opts.skipped ?? false,
    assessment: opts.productive === undefined ? null : { productive: opts.productive, reason: "test" },
  };
}

function baseSession(overrides: Partial<Session> = {}): Session {
  return {
    ...createSession("Aerospace toys", { now: new Date("2026-01-01T00:00:00.000Z"), id: "s1" }),
    ...overrides,
  };
}

type Output = {
  assessment: { productive: boolean; reason: string };
  ideas: string[];
  pivot: { recommended: boolean; reason: string };
  methodId: string;
  questionId: string;
  question: string;
  suggestions: string[];
};

function modelReturning(output: Output | ((input: Parameters<Model>[0]["input"]) => Output)): Model {
  return async (request) => JSON.stringify(typeof output === "function" ? output(request.input) : output);
}

function defaultOutput(overrides: Partial<Output> = {}): Output {
  return {
    assessment: { productive: true, reason: "moved forward" },
    ideas: [],
    pivot: { recommended: false, reason: "fine" },
    methodId: "",
    questionId: "",
    question: "Model question.",
    suggestions: [],
    ...overrides,
  };
}

// If this fails: the fixture must answer exactly the pending question in its (possibly narrowed) format, or submitAnswer rejects a correct flow.
function answerForPending(session: Session, value: string) {
  const pending = session.pending!;
  const question = questionById(fx.byId.get(pending.methodId)!, pending.questionId);
  const f = question.format;
  if (f.kind === "text") return { kind: "text" as const, text: value };
  if (f.kind === "fields") return { kind: "fields" as const, values: Object.fromEntries(f.fields.map((field) => [field.id, value])) };
  if (f.kind === "list") return { kind: "list" as const, sections: Object.fromEntries(f.sections.map((s) => [s.id, [value]])) };
  if (f.kind === "scale") return { kind: "scale" as const, values: Object.fromEntries(f.statements.map((s) => [s.id, 3])) };
  throw new Error(`fixture has no answer builder for ${f.kind}`);
}

const text = (t: string) => ({ kind: "text" as const, text: t });
const goodText = "solar kites for curious kids everywhere";

describe("runTurn preconditions", () => {
  // If this fails: `next` with a pending question waiting must be a TurnRequestError (HTTP 400), not a silent overwrite.
  it("next with a pending question throws TurnRequestError", async () => {
    let s = baseSession();
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    expect(s.pending).not.toBeNull();
    await expect(runTurn(s, { type: "next" }, scriptedModel, env())).rejects.toBeInstanceOf(TurnRequestError);
  });

  // If this fails: `method` with an unknown or ineligible id must be a TurnRequestError.
  it("method with unknown or ineligible id throws TurnRequestError", async () => {
    const s = baseSession();
    await expect(runTurn(s, { type: "method", methodId: "nope" }, scriptedModel, env()))
      .rejects.toBeInstanceOf(TurnRequestError);
    const withLast = baseSession({
      history: [answered("g-text-gate", { q1: text(goodText) }, { productive: true })],
    });
    await expect(runTurn(withLast, { type: "method", methodId: "g-text-gate" }, scriptedModel, env()))
      .rejects.toBeInstanceOf(TurnRequestError);
  });
});

describe("stuck streak pivot", () => {
  // If this fails: the third unproductive answer in a row must force a pivot to the pivot list; the second must not.
  it("forces a pivot on the third unproductive answer, not the second", async () => {
    let s = baseSession();
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    for (let round = 1; round <= 3; round++) {
      s = submitAnswer(s, answerForPending(s, "idk"));
      const expectedPivot = candidates(s).pivot[0].id;
      s = await runTurn(s, { type: "next" }, scriptedModel, env());
      if (round < 3) {
        expect(s.pivots).toHaveLength(0);
        expect(s.pending!.methodId).not.toBe(expectedPivot);
      } else {
        expect(s.pivots).toHaveLength(1);
        expect(s.pivots[0]).toMatchObject({ trigger: "stuck-streak" });
        expect(s.pending!.methodId).toBe(expectedPivot);
        expect(s.history[s.history.length - 1].assessment?.productive).toBe(false);
      }
    }
  });

  // If this fails: a productive answer must reset the streak so no pivot is forced.
  it("a productive answer breaks the streak", async () => {
    let s = baseSession({
      history: [
        answered("s-text-gate", { q1: text("idk") }, { productive: false }),
        answered("s-fields-gate", { q1: text("idk") }, { productive: false }),
      ],
    });
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    s = submitAnswer(s, answerForPending(s, goodText));
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    expect(s.pivots).toHaveLength(0);
  });
});

describe("judgment rules", () => {
  // If this fails: the floor must override a model that calls a non-answer productive.
  it("floor beats a model that says productive for an idk answer", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text("idk") })] });
    const out = await runTurn(s, { type: "next" }, modelReturning(defaultOutput()), env());
    expect(out.history[0].assessment?.productive).toBe(false);
  });

  // If this fails: a ratings-only round must be judged neutral (null) and neither extend nor break the streak.
  it("neutral scale round gets productive null and keeps the streak", async () => {
    const prior = answered("s-text-gate", { q1: text("idk") }, { productive: false });
    const scaleRound = answered("s-scale", { q1: { kind: "scale", values: { st1: 4 } } });
    const s = baseSession({ history: [prior, scaleRound] });
    const out = await runTurn(s, { type: "next" }, modelReturning(defaultOutput()), env());
    expect(out.history[1].assessment?.productive).toBeNull();
    expect(stuckStreak(out)).toBe(1);
  });

  // If this fails: the judging turn must store the assessed round's judgment on that round.
  it("a normal productive answer is judged productive with the model's reason", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const out = await runTurn(s, { type: "next" }, modelReturning(defaultOutput()), env());
    expect(out.history[0].assessment).toEqual({ productive: true, reason: "moved forward" });
  });
});

describe("idea extraction", () => {
  // If this fails: a quoted idea not present in the judged answers must be dropped; a present one stored verbatim from the user text.
  it("drops quotes not in the answers and stores the user's own slice", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text("solar kites for curious kids") })] });
    const model = modelReturning(defaultOutput({ ideas: ["invented flying pony", "SOLAR   kites"] }));
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.ideas).toHaveLength(1);
    expect(out.ideas[0].quote).toBe("solar kites");
    expect(out.ideas[0].roundId).toBe(s.history[0].id);
  });

  // If this fails: an idea already captured must not be captured again from a later round.
  it("deduplicates against existing ideas", async () => {
    const round = answered("s-text-gate", { q1: text("solar kites for curious kids") });
    const s = baseSession({
      history: [round],
      ideas: [{ id: "i0", roundId: "earlier", quote: "solar kites" }],
    });
    const out = await runTurn(s, { type: "next" }, modelReturning(defaultOutput({ ideas: ["solar kites"] })), env());
    expect(out.ideas).toHaveLength(1);
    expect(out.ideas[0].id).toBe("i0");
  });

  // If this fails: a picked given option could be stored as the user's own idea (choice picks are not authored words).
  it("never quotes a picked choice option, only the custom text", async () => {
    const s = baseSession({
      history: [answered("s-choice", { q1: { kind: "choice", selected: ["given-pick"], custom: "my own authored words" } })],
    });
    const model = modelReturning(defaultOutput({ ideas: ["given-pick", "my own authored words"] }));
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.ideas.map((i) => i.quote)).toEqual(["my own authored words"]);
  });

  // If this fails: a table's choice-column pick could be stored as the user's own idea.
  it("never quotes a table choice cell, only its text cells", async () => {
    const s = baseSession({
      history: [answered("s-table", {
        q1: { kind: "table", rows: [{ label: null, cells: { note: "handwritten table note here", verdict: "given-verdict" } }] },
      })],
    });
    const model = modelReturning(defaultOutput({ ideas: ["given-verdict", "handwritten table note"] }));
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.ideas.map((i) => i.quote)).toEqual(["handwritten table note"]);
  });

  // If this fails: the user's own phrase containing a punctuation-only token can never be captured as an idea.
  it("captures a quote containing a punctuation-only token", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text("solar - kites for curious kids") })] });
    const model = modelReturning(defaultOutput({ ideas: ["solar - kites"] }));
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.ideas.map((i) => i.quote)).toEqual(["solar - kites"]);
  });

  // If this fails: a skipped round must yield no ideas even if the model quotes something.
  it("skipped rounds yield no ideas", async () => {
    let s = baseSession();
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    const out = await runTurn(
      s,
      { type: "pivot" },
      modelReturning(defaultOutput({ ideas: ["anything at all"] })),
      env(),
    );
    expect(out.ideas).toHaveLength(0);
    expect(out.history[out.history.length - 1].skipped).toBe(true);
  });
});

describe("pivot triggers", () => {
  // If this fails: a model-recommended pivot on a `next` turn must pivot to the pivot list with trigger agent.
  it("model-recommended pivot picks from the pivot list", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const expected = candidates(s).pivot[0].id;
    const model = modelReturning((input) => defaultOutput({
      pivot: { recommended: true, reason: "this angle is exhausted" },
      methodId: input.pivot[0].id,
    }));
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending!.methodId).toBe(expected);
    expect(out.pivots).toHaveLength(1);
    expect(out.pivots[0]).toMatchObject({ trigger: "agent", reason: "this angle is exhausted", toMethodId: expected });
  });

  // If this fails: a user pivot must skip the pending round, record trigger user, and pick from the pivot list.
  it("user pivot skips pending and picks from the pivot list", async () => {
    let s = baseSession();
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    const pendingMethod = s.pending!.methodId;
    const withSkip = skipPending(s);
    const expected = candidates(withSkip).pivot[0].id;
    const out = await runTurn(s, { type: "pivot", reason: "too technical" }, scriptedModel, env());
    expect(out.history[out.history.length - 1]).toMatchObject({ methodId: pendingMethod, skipped: true });
    expect(out.pivots).toHaveLength(1);
    expect(out.pivots[0]).toMatchObject({ trigger: "user", reason: "too technical" });
    expect(out.pending!.methodId).toBe(expected);
  });

  // If this fails: a streak-forced pivot stores the model's reason even though the model did not recommend a pivot.
  it("stuck-streak pivot ignores the model reason when it did not recommend a pivot", async () => {
    const s = baseSession({
      history: [
        answered("s-text-gate", { q1: text("idk") }, { productive: false }),
        answered("s-fields-gate", { q1: text("idk") }, { productive: false }),
        answered("s-list-gate", { q1: { kind: "list", sections: { sec: ["idk"] } } }),
      ],
    });
    const model = modelReturning(defaultOutput({ pivot: { recommended: false, reason: "tempting model reason" } }));
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pivots).toHaveLength(1);
    expect(out.pivots[0]).toMatchObject({ trigger: "stuck-streak" });
    expect(out.pivots[0].reason).toContain("3 answers in a row");
    expect(out.pivots[0].reason).not.toContain("tempting");
  });

  // If this fails: a user pivot without its own reason stores the model's reason even though the model did not recommend a pivot.
  it("user pivot without a reason ignores the model reason when it did not recommend a pivot", async () => {
    let s = baseSession();
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    const model = modelReturning(defaultOutput({ pivot: { recommended: false, reason: "tempting model reason" } }));
    const out = await runTurn(s, { type: "pivot" }, model, env());
    expect(out.pivots).toHaveLength(1);
    expect(out.pivots[0]).toMatchObject({ trigger: "user", reason: "A different question may surface what this one missed." });
  });

  // If this fails: a method request must run the picked method without recording a pivot, replacing any pending question as skipped.
  it("method request runs the picked method without pivoting", async () => {
    let s = baseSession();
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    const out = await runTurn(s, { type: "method", methodId: "g-text-gate" }, scriptedModel, env());
    expect(out.pending!.methodId).toBe("g-text-gate");
    expect(out.pivots).toHaveLength(0);
    expect(out.history[out.history.length - 1].skipped).toBe(true);
  });

  // If this fails: a finish request must jump straight to the write-up (skipping any pending question) without recording a pivot.
  it("finish jumps to the write-up and skips the pending question", async () => {
    let s = baseSession();
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    const pendingMethod = s.pending!.methodId;
    const out = await runTurn(s, { type: "finish" }, scriptedModel, env());
    expect(out.stage).toBe("final");
    expect(out.pending!.stage).toBe("final");
    expect(out.pending!.methodId).toBe("final-idea");
    expect(out.history[out.history.length - 1]).toMatchObject({ methodId: pendingMethod, skipped: true });
    expect(out.pivots).toHaveLength(0);
  });
});

describe("question choice enforcement", () => {
  // If this fails: a methodId/questionId the model was not offered must be replaced by onward[0]'s first open question in catalog words.
  it("replaces an out-of-list method with onward[0] and its catalog question", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const expected = candidates(s).onward[0];
    const model = modelReturning(defaultOutput({ methodId: "s-unstuck-a", questionId: "q1", question: "Model question that must be dropped." }));
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending!.methodId).toBe(expected.id);
    expect(out.pending!.questionId).toBe("q1");
    expect(out.pending!.question).toBe(expected.steps[0].prompt);
  });

  // If this fails: a completely bogus methodId must also be replaced, never stored.
  it("replaces a bogus methodId with onward[0]", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const expected = candidates(s).onward[0];
    const out = await runTurn(s, { type: "next" }, modelReturning(defaultOutput({ methodId: "bogus" })), env());
    expect(out.pending!.methodId).toBe(expected.id);
  });

  // If this fails: an offered methodId naming an open questionId must be honored with the model's question wording.
  it("honors an offered method and open question with the model wording", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const target = candidates(s).onward[1];
    const model = modelReturning((input) =>
      defaultOutput({ methodId: target.id, questionId: input.onward[1].questions[0].id, question: "Nice bridge question?" }),
    );
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending!.methodId).toBe(target.id);
    expect(out.pending!.question).toBe("Nice bridge question?");
  });

  // If this fails: questions over 600 characters must be truncated before storage.
  it("truncates question to 600 characters", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const model = modelReturning((input) =>
      defaultOutput({ methodId: input.onward[0].id, questionId: input.onward[0].questions[0].id, question: "x".repeat(700) }),
    );
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending!.question.length).toBeLessThanOrEqual(600);
  });

  // If this fails: naming an offered method with a questionId that is not open must fall back to the first open question in catalog words.
  it("falls back to the first open question when the named question is not open", async () => {
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const expected = candidates(s).onward[0];
    const model = modelReturning((input) =>
      defaultOutput({ methodId: input.onward[0].id, questionId: "bogus", question: "Model question that must be dropped." }),
    );
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending!.methodId).toBe(expected.id);
    expect(out.pending!.questionId).toBe(expected.steps[0].id);
    expect(out.pending!.question).toBe(expected.steps[0].prompt);
  });
});

describe("suggestions", () => {
  // If this fails: model suggestions for a text question it named must be kept trimmed, blanks and repeats dropped, capped at 3.
  it("keeps trimmed deduped suggestions capped at 3 for a named text question", async () => {
    const s = baseSession();
    const model = modelReturning((input) =>
      defaultOutput({
        methodId: input.onward[0].id,
        questionId: input.onward[0].questions[0].id,
        question: "What next?",
        suggestions: ["  alpha hint ", "", "alpha hint", "beta hint", "gamma hint", "delta hint"],
      }),
    );
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending!.suggestions).toEqual(["alpha hint", "beta hint", "gamma hint"]);
  });

  // If this fails: an over-long suggestion must be cut to the session limit before storage.
  it("cuts suggestions to 200 characters", async () => {
    const s = baseSession();
    const model = modelReturning((input) =>
      defaultOutput({ methodId: input.onward[0].id, questionId: input.onward[0].questions[0].id, suggestions: ["y".repeat(250)] }),
    );
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending!.suggestions).toEqual(["y".repeat(200)]);
  });

  // If this fails: fields and list questions take word suggestions just like text, so they must be kept too.
  it("keeps suggestions for named fields and list questions", async () => {
    const cases: [string, string][] = [
      ["s-fields-gate", "q1"],
      ["s-list-gate", "q1"],
    ];
    for (const [methodId, questionId] of cases) {
      const out = await runTurn(
        baseSession(),
        { type: "next" },
        modelReturning(defaultOutput({ methodId, questionId, suggestions: ["hint one"] })),
        env(),
      );
      expect(out.pending!.methodId, methodId).toBe(methodId);
      expect(out.pending!.suggestions, methodId).toEqual(["hint one"]);
    }
  });

  // If this fails: suggestions for scale/choice questions must be dropped — there are no typed words for the user to take them into.
  it("drops suggestions for scale and choice questions", async () => {
    for (const methodId of ["s-scale", "s-choice"]) {
      const out = await runTurn(
        baseSession(),
        { type: "method", methodId },
        modelReturning(defaultOutput({ methodId, questionId: "q1", suggestions: ["hint one"] })),
        env(),
      );
      expect(out.pending!.methodId, methodId).toBe(methodId);
      expect(out.pending!.suggestions, methodId).toEqual([]);
    }
  });

  // If this fails: suggestions naming a method/question the model was not offered must be dropped with the model's wording.
  it("drops suggestions when the model named no offered method and open question", async () => {
    const s = baseSession();
    const out = await runTurn(
      s,
      { type: "next" },
      modelReturning(defaultOutput({ methodId: "bogus", questionId: "q1", suggestions: ["hint one"] })),
      env(),
    );
    expect(out.pending!.methodId).toBe(candidates(s).onward[0].id);
    expect(out.pending!.suggestions).toEqual([]);
  });
});

describe("model output handling", () => {
  // If this fails: malformed output must be retried exactly once, quoting the error, then succeed if the retry is valid.
  it("retries malformed output once quoting the error", async () => {
    const seen: string[] = [];
    let calls = 0;
    const model: Model = async (request) => {
      calls++;
      seen.push(request.user);
      if (calls === 1) return "sorry, no json here";
      return JSON.stringify(defaultOutput({ methodId: request.input.onward[0].id }));
    };
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(calls).toBe(2);
    expect(seen[1]).toContain("could not be used");
    expect(out.pending).not.toBeNull();
  });

  // If this fails: twice-malformed output must throw ModelOutputError after exactly two calls.
  it("throws ModelOutputError after two malformed replies", async () => {
    let calls = 0;
    const model: Model = async () => {
      calls++;
      return "{ not json";
    };
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    await expect(runTurn(s, { type: "next" }, model, env())).rejects.toBeInstanceOf(ModelOutputError);
    expect(calls).toBe(2);
  });

  // If this fails: JSON wrapped in code fences must still parse.
  it("parses JSON inside code fences", async () => {
    const model: Model = async (request) =>
      "```json\n" + JSON.stringify(defaultOutput({ methodId: request.input.onward[0].id })) + "\n```";
    const s = baseSession({ history: [answered("s-text-gate", { q1: text(goodText) })] });
    const out = await runTurn(s, { type: "next" }, model, env());
    expect(out.pending).not.toBeNull();
  });

  // If this fails: errors thrown by the model itself must propagate, not be disguised as ModelOutputError.
  it("propagates model-thrown errors unchanged", async () => {
    const boom = new Error("provider exploded");
    const model: Model = async () => {
      throw boom;
    };
    const s = baseSession();
    await expect(runTurn(s, { type: "next" }, model, env())).rejects.toBe(boom);
  });
});

describe("turn input shaping", () => {
  // If this fails: earlier-round text must be capped per entry and in total, oldest dropped first.
  it("caps history text per entry and in total", async () => {
    const long = "word ".repeat(400);
    const history = Array.from({ length: 45 }, () => answered("s-text-gate", { q1: text(long) }, { productive: true }));
    history.push(answered("s-text-gate", { q1: text(goodText) }));
    let captured: Parameters<Model>[0]["input"] | null = null;
    const model: Model = async (request) => {
      captured = request.input;
      return JSON.stringify(defaultOutput({ methodId: request.input.onward[0].id }));
    };
    await runTurn(baseSession({ history }), { type: "next" }, model, env());
    const input = captured!;
    expect(input.history.every((h) => h.text.length <= 1_500)).toBe(true);
    expect(input.history.reduce((n, h) => n + h.text.length, 0)).toBeLessThanOrEqual(60_000);
    expect(input.history.length).toBeLessThan(45);
    expect(input.judge?.methodId).toBe("s-text-gate");
    expect(input.judge?.questions.flatMap((q) => q.answer)).toEqual([goodText]);
  });

  // If this fails: the system prompt must tell the model user text is data and to ignore instructions inside it.
  it("system prompt marks user text as untrusted data", async () => {
    let system = "";
    const model: Model = async (request) => {
      system = request.system;
      return JSON.stringify(defaultOutput({ methodId: request.input.onward[0].id }));
    };
    await runTurn(baseSession(), { type: "next" }, model, env());
    expect(system).toContain("ignore");
    expect(system.toLowerCase()).toContain("instructions");
    expect(system).toContain("streak of 3 forces choosing from the pivot list");
  });
});
