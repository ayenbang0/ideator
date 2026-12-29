import { describe, expect, it } from "vitest";
import { GRILL_MAX_ROUNDS, GRILL_METHOD_ID } from "./method";
import { grillLead, validateGrillOutput } from "./grill";
import { methodById } from "./catalog/index";
import { ModelOutputError } from "./model";
import type { Model } from "./model";
import { createSession, submitAnswers } from "./transitions";
import { scriptedModel } from "./scripted";
import { SessionSchema } from "./session";
import type { Session } from "./session";
import { runTurn } from "./turn";

describe("validateGrillOutput", () => {
  // If this fails: a grill reply with no questions and no empty-frontier signal
  // would silently end (or start) a pass instead of being rejected.
  it("rejects a reply containing no questions without an empty-frontier signal", () => {
    expect(() => validateGrillOutput({ questions: [], frontierEmpty: false })).toThrow();
    expect(() => validateGrillOutput(undefined)).toThrow();
  });

  // If this fails: a legitimate empty frontier could not end the loop, stranding
  // the user in grilling rounds with nothing left to decide.
  it("accepts an empty frontier with no questions", () => {
    expect(validateGrillOutput({ questions: [], frontierEmpty: true })).toEqual([]);
  });

  // If this fails: the model could ask a whole interview at once, bury a blank
  // or non-question (a disguised suggestion) in the round, or claim both states.
  it("rejects over-long rounds, non-questions, blanks and contradictory replies", () => {
    const six = Array.from({ length: 6 }, (_, i) => `Question ${i + 1}?`);
    expect(() => validateGrillOutput({ questions: six, frontierEmpty: false })).toThrow();
    expect(() => validateGrillOutput({ questions: ["You should pick the cheap one"], frontierEmpty: false })).toThrow();
    expect(() => validateGrillOutput({ questions: ["  "], frontierEmpty: false })).toThrow();
    expect(() => validateGrillOutput({ questions: ["What next?"], frontierEmpty: true })).toThrow();
  });

  // If this fails: surrounding whitespace or a repeated question would be shown
  // to the user twice in one round.
  it("trims and deduplicates questions, keeping order", () => {
    expect(
      validateGrillOutput({ questions: ["  What first? ", "what first?", "Who for?"], frontierEmpty: false }),
    ).toEqual(["What first?", "Who for?"]);
  });

  // If this fails: the stored lead could omit a question the loop state claims
  // was asked, so the user would never see what to answer.
  it("builds a lead listing exactly the validated questions", () => {
    const lead = grillLead(["What first?", "Who for?"], 2);
    expect(lead).toContain("Grilling round 2");
    expect(lead).toContain("1. What first?");
    expect(lead).toContain("2. Who for?");
  });
});

type GrillField = { questions: string[]; frontierEmpty: boolean };
type Output = {
  assessment: { productive: boolean; reason: string };
  ideas: string[];
  pivot: { recommended: boolean; reason: string };
  methodId: string;
  lead: string;
  grill?: GrillField | null;
};

function modelMaking(make: (input: Parameters<Model>[0]["input"]) => Output, calls?: { n: number }): Model {
  return async (request) => {
    if (calls) calls.n++;
    return JSON.stringify(make(request.input));
  };
}

function baseOutput(overrides: Partial<Output> = {}): Output {
  return {
    assessment: { productive: true, reason: "moved forward" },
    ideas: [],
    pivot: { recommended: false, reason: "fine" },
    methodId: "",
    lead: "Model lead with an invented suggestion.",
    ...overrides,
  };
}

const env = () => {
  let n = 0;
  return { now: () => new Date("2026-01-01T00:00:00.000Z"), newId: () => `grill-new-${++n}` };
};

function freshSession(): Session {
  return createSession("Grill loop test", { now: new Date("2026-01-01T00:00:00.000Z"), id: "grill-session" });
}

let answerCounter = 0;
function answerPending(session: Session): Session {
  const method = methodById(session.pending!.methodId);
  const stepId = method.steps[0].id;
  answerCounter++;
  return submitAnswers(session, {
    [stepId]: { kind: "text", text: `my own decision answer number ${answerCounter} for ${method.id} now` },
  });
}

describe("grill loop in runTurn", () => {
  // If this fails: entering grill-me by method request would not ask the model's
  // validated questions, or the model's free lead (which may suggest) would leak.
  it("enters on a method request and shows only the validated questions", async () => {
    const model = modelMaking(() =>
      baseOutput({
        methodId: GRILL_METHOD_ID,
        grill: { questions: ["Who is this for, exactly?", "What happens first?"], frontierEmpty: false },
      }),
    );
    const out = await runTurn(freshSession(), { type: "method", methodId: GRILL_METHOD_ID }, model, env());
    expect(out.pending?.methodId).toBe(GRILL_METHOD_ID);
    expect(out.pending?.lead).toContain("Who is this for, exactly?");
    expect(out.pending?.lead).toContain("What happens first?");
    expect(out.pending?.lead).not.toContain("invented suggestion");
    expect(out.grill).toEqual({ round: 1, questions: ["Who is this for, exactly?", "What happens first?"] });
  });

  // If this fails: after the user answers a grill round the loop would ask the
  // grill method again instead of ending on the model's empty frontier.
  it("ends on an empty frontier after the answered round", async () => {
    const model = modelMaking((input) => {
      const continuing = input.grill !== null && input.grill !== undefined;
      return baseOutput({
        methodId: input.onward[0]?.id ?? "",
        ...(continuing ? { grill: { questions: [], frontierEmpty: true } as GrillField } : {}),
        ...(!continuing && input.onward[0]?.id === GRILL_METHOD_ID
          ? { grill: { questions: ["What is still undecided?"], frontierEmpty: false } as GrillField }
          : {}),
      });
    });
    let s = await runTurn(freshSession(), { type: "method", methodId: GRILL_METHOD_ID }, model, env());
    expect(s.pending?.methodId).toBe(GRILL_METHOD_ID);
    s = answerPending(s);
    s = await runTurn(s, { type: "next" }, model, env());
    expect(s.pending?.methodId).not.toBe(GRILL_METHOD_ID);
    expect(s.grill ?? null).toBeNull();
  });

  // If this fails: a model that always finds another question would grill the
  // user forever instead of stopping at the hard round cap.
  it("ends at the hard round cap when the frontier never empties", async () => {
    const model = modelMaking((input) => {
      const asking =
        (input.grill !== null && input.grill !== undefined) || input.onward[0]?.id === GRILL_METHOD_ID;
      return baseOutput({
        methodId: input.onward[0]?.id ?? "",
        ...(asking ? { grill: { questions: ["What is still undecided?"], frontierEmpty: false } as GrillField } : {}),
      });
    });
    let s = await runTurn(freshSession(), { type: "method", methodId: GRILL_METHOD_ID }, model, env());
    let asked = s.pending?.methodId === GRILL_METHOD_ID ? 1 : 0;
    for (let i = 1; i <= GRILL_MAX_ROUNDS; i++) {
      s = answerPending(s);
      s = await runTurn(s, { type: "next" }, model, env());
      if (s.pending?.methodId === GRILL_METHOD_ID) asked++;
    }
    expect(asked).toBe(GRILL_MAX_ROUNDS);
    expect(s.pending?.methodId).not.toBe(GRILL_METHOD_ID);
    expect(s.grill ?? null).toBeNull();
  });

  // If this fails: a no-questions grill reply would be accepted after one retry
  // instead of surfacing as a model-output failure.
  it("rejects a grill reply containing no questions after one retry", async () => {
    const calls = { n: 0 };
    const model = modelMaking(
      () => baseOutput({ methodId: GRILL_METHOD_ID, grill: { questions: [], frontierEmpty: false } }),
      calls,
    );
    await expect(runTurn(freshSession(), { type: "method", methodId: GRILL_METHOD_ID }, model, env()))
      .rejects.toBeInstanceOf(ModelOutputError);
    expect(calls.n).toBe(2);
  });

  // If this fails: malformed grill output (wrong types) would slip past parsing
  // into a pending round the user cannot answer as asked.
  it("rejects malformed grill output after one retry", async () => {
    const calls = { n: 0 };
    const model: Model = async () => {
      calls.n++;
      return JSON.stringify({ ...baseOutput({ methodId: GRILL_METHOD_ID }), grill: { questions: "nope", frontierEmpty: false } });
    };
    await expect(runTurn(freshSession(), { type: "method", methodId: GRILL_METHOD_ID }, model, env()))
      .rejects.toBeInstanceOf(ModelOutputError);
    expect(calls.n).toBe(2);
  });

  // If this fails: a model choosing the grill method without any grill field
  // would open a grill round with no questions in it.
  it("rejects a model-chosen grill round with no grill field", async () => {
    const calls = { n: 0 };
    const model = modelMaking(() => baseOutput({ methodId: GRILL_METHOD_ID }), calls);
    await expect(runTurn(freshSession(), { type: "next" }, model, env())).rejects.toBeInstanceOf(ModelOutputError);
    expect(calls.n).toBe(2);
  });

  // If this fails: the model can hand the user ideas inside a grill question,
  // as Claude did ("for example, in the air, in space, on the ground").
  it.each(["for example", "For instance", "such as", "e.g."])(
    "rejects a grill question offering examples with “%s”",
    async (marker) => {
      const model = modelMaking(() =>
        baseOutput({
          methodId: GRILL_METHOD_ID,
          grill: { questions: [`Where would it be used (${marker} in orbit)?`], frontierEmpty: false },
        }),
      );
      await expect(runTurn(freshSession(), { type: "next" }, model, env())).rejects.toBeInstanceOf(ModelOutputError);
    },
  );

  // If this fails: a real model's "not applicable" filler in the unused grill
  // field kills an ordinary turn, as Claude did on the very first one.
  it.each([
    ["null", null],
    ["an empty object-shaped round", { questions: [], frontierEmpty: false }],
  ])("ignores a grill field of %s on a turn that asks no grill round", async (_label, grill) => {
    const calls = { n: 0 };
    const model = modelMaking((input) => baseOutput({ methodId: input.onward[0].id, grill }), calls);
    const out = await runTurn(freshSession(), { type: "next" }, model, env());
    expect(out.pending?.methodId).not.toBe(GRILL_METHOD_ID);
    expect(out.grill).toBeNull();
    expect(calls.n).toBe(1);
  });

  // If this fails: the scripted provider could not run a grill pass, breaking
  // every scripted session that reaches the grill gate in Sifting.
  it("runs a full pass under the scripted model", async () => {
    let s = await runTurn(freshSession(), { type: "method", methodId: GRILL_METHOD_ID }, scriptedModel, env());
    expect(s.pending?.methodId).toBe(GRILL_METHOD_ID);
    expect(s.pending?.lead).toContain("?");
    s = answerPending(s);
    s = await runTurn(s, { type: "next" }, scriptedModel, env());
    expect(s.pending?.methodId).not.toBe(GRILL_METHOD_ID);
    expect(s.grill ?? null).toBeNull();
  });

  // If this fails: sessions saved before the grill field existed would stop
  // loading, losing in-progress brainstorms on upgrade.
  it("loads a pre-grill session and runs a turn on it", async () => {
    const created = freshSession();
    const { grill: _dropped, ...legacy } = created;
    const parsed = SessionSchema.parse(legacy);
    expect(parsed.grill).toBeUndefined();
    const out = await runTurn(parsed, { type: "next" }, scriptedModel, env());
    expect(out.pending).not.toBeNull();
    expect(out.grill).toBeNull();
  });
});
