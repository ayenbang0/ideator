import { describe, expect, it } from "vitest";
import { alienPair, alienQuestion } from "./alien";
import { METHODS } from "./catalog/index";
import { ALIEN_METHOD_ID } from "./method";
import { candidates } from "./director";
import { createSession } from "./transitions";
import { questionsOfMethod } from "./questions";
import { scriptedModel } from "./scripted";
import { TurnRequestError, runTurn } from "./turn";
import type { AnsweredRound, Idea, Session } from "./session";

function round(id: string, methodId: string, stage: AnsweredRound["stage"]): AnsweredRound {
  const known = METHODS.find((m) => m.id === methodId);
  return {
    id,
    methodId,
    questionId: known === undefined ? "q1" : questionsOfMethod(known)[0].id,
    stage,
    question: "Question?",
    suggestions: [],
    askedAt: "2026-01-01T00:00:00.000Z",
    answers: {},
    skipped: false,
    assessment: { productive: true, reason: "test" },
  };
}

function sessionWith(ideas: Idea[], history: AnsweredRound[]): Session {
  return {
    ...createSession("Alien pair test", { now: new Date("2026-01-01T00:00:00.000Z"), id: "alien-session" }),
    history,
    ideas,
  };
}

const solarKids: Idea = { id: "i-solar-kids", roundId: "r1", quote: "solar kites for curious kids" };
const solarChildren: Idea = { id: "i-solar-children", roundId: "r1", quote: "solar kites for curious children" };
const weaving: Idea = { id: "i-weaving", roundId: "r2", quote: "underwater basket weaving workshops" };
const solarAgain: Idea = { id: "i-solar-again", roundId: "r3", quote: "solar kites for curious kids" };

const history = [
  round("r1", "survey-alpha", "survey"),
  round("r2", "grid-beta", "grid"),
  round("r3", "dig-gamma", "dig"),
];

describe("alienPair selection", () => {
  // If this fails: the pair shown to the user would be two near-identical ideas
  // (same round/wording) instead of the cognitively farthest pair.
  it("picks the farthest pair by provenance and shared words", () => {
    const pair = alienPair(sessionWith([solarKids, solarChildren, weaving, solarAgain], history));
    expect(pair?.first.id).toBe("i-solar-kids");
    expect(pair?.second.id).toBe("i-weaving");
  });

  // If this fails: the same session would show a different pair on each visit,
  // breaking the deterministic-selection contract.
  it("is deterministic, ties going to the earliest pair", () => {
    const s = sessionWith([solarKids, solarChildren, weaving, solarAgain], history);
    expect(alienPair(s)).toEqual(alienPair(s));
    const tied: Idea[] = [
      { id: "t1", roundId: "x1", quote: "alpha bravo" },
      { id: "t2", roundId: "x2", quote: "charlie delta" },
      { id: "t3", roundId: "x3", quote: "echo foxtrot" },
    ];
    const pair = alienPair(sessionWith(tied, []));
    expect(pair?.first.id).toBe("t1");
    expect(pair?.second.id).toBe("t2");
  });

  // If this fails: a session with fewer than two captured ideas would be offered
  // a combination built from wording the user never supplied.
  it("returns null with fewer than two ideas", () => {
    expect(alienPair(sessionWith([], history))).toBeNull();
    expect(alienPair(sessionWith([solarKids], history))).toBeNull();
  });

  // If this fails: the alien question could paraphrase the quotes or smuggle in a
  // model-suggested combination instead of the user's own words.
  it("builds a question from the verbatim quotes and the combination question only", () => {
    const pair = alienPair(sessionWith([solarKids, weaving], history))!;
    const question = alienQuestion(pair);
    expect(question).toContain(solarKids.quote);
    expect(question).toContain(weaving.quote);
    expect(question).toContain("What would a coherent combination of these two look like");
  });
});

describe("alien method in the engine", () => {
  const surveyId = METHODS.find((m) => m.stage === "survey")!.id;
  const digId = METHODS.find((m) => m.stage === "dig")!.id;
  const env = () => {
    let n = 0;
    return { now: () => new Date("2026-01-01T00:00:00.000Z"), newId: () => `alien-new-${++n}` };
  };

  // If this fails: a method request for the alien move with under two ideas must
  // be refused, not run with an invented pair.
  it("refuses the alien method with fewer than two captured ideas", async () => {
    const s = sessionWith([solarKids], [round("r1", surveyId, "survey")]);
    await expect(runTurn(s, { type: "method", methodId: ALIEN_METHOD_ID }, scriptedModel, env()))
      .rejects.toBeInstanceOf(TurnRequestError);
  });

  // If this fails: the pending alien round would not show the deterministically
  // chosen far pair drawn from the user's own captured quotes.
  it("asks about the far pair when run by method request", async () => {
    const s = sessionWith(
      [solarKids, solarChildren, weaving],
      [round("r1", surveyId, "survey"), round("r2", digId, "dig")],
    );
    const out = await runTurn(s, { type: "method", methodId: ALIEN_METHOD_ID }, scriptedModel, env());
    expect(out.pending?.methodId).toBe(ALIEN_METHOD_ID);
    expect(out.pending?.question).toContain(solarKids.quote);
    expect(out.pending?.question).toContain(weaving.quote);
    expect(out.pending?.question).not.toContain(solarChildren.quote);
    expect(out.pending?.question).not.toContain("Scripted:");
  });

  // If this fails: after a pivot in Digging the alien move would not be the
  // first unstuck offer, so the far-pair combination could never be reached.
  it("is the first pivot candidate in dig once two ideas exist", () => {
    const s: Session = {
      ...sessionWith([solarKids, weaving], [round("r1", surveyId, "survey"), round("r2", digId, "dig")]),
      stage: "dig",
    };
    expect(candidates(s).pivot[0].id).toBe(ALIEN_METHOD_ID);
  });
});
