/**
 * One turn: apply the request to the session, judge the last answered round
 * under the engine's rules, call the model once, extract the user's own idea
 * quotes, decide any pivot, and set the pending question.
 */
import { alienLead, alienPair } from "./alien";
import { isMethodId, methodById } from "./catalog/index";
import { activeGrill, grillLead, validateGrillOutput } from "./grill";
import { extractIdeas } from "./ideas";
import { callModel, historyEntries, questionsOf, summarize } from "./model";
import type { Model, ModelOutput, TurnInput } from "./model";
import { PIVOT_AFTER, candidates, isEligible } from "./director";
import { judgeRound, stuckStreak } from "./productivity";
import { skipPending } from "./transitions";
import { ALIEN_METHOD_ID, GRILL_MAX_ROUNDS, GRILL_METHOD_ID } from "./method";
import type { Method } from "./method";
import type { AnsweredRound, GrillState, Pivot, Session } from "./session";
import { SessionSchema } from "./session";
import type { TurnRequest } from "./api";

/** The request breaks a precondition (e.g. `next` with a pending question). -> HTTP 400 */
export class TurnRequestError extends Error {}

const LEAD_MAX = 600;
/** Engine-built grill leads list up to five validated questions, so they may run longer than a model lead. */
const GRILL_LEAD_MAX = 3_000;
/** Engine-built alien leads quote two captured ideas verbatim (each cut in `alien.ts`). */
const ALIEN_LEAD_MAX = 1_500;
const REASON_MAX = 8_000;

/**
 * The first method in `list` that is not the grill method, for turns where a
 * grill pass ends (empty frontier or round cap) and the fallback method must
 * never be the grill method itself.
 *
 * @throws Error when every entry is the grill method — the director lists are
 *   never grill-only in a real catalog, so this is a catalog bug made loud.
 */
function firstNotGrill(list: readonly Method[]): Method {
  const found = list.find((m) => m.id !== GRILL_METHOD_ID);
  if (found === undefined) throw new Error("Director offered only the grill method where a fallback was needed.");
  return found;
}

/**
 * `reason` trimmed and capped at the session schema limit, or `fallback`
 * (also capped) when `reason` is blank.
 */
function truncateReason(reason: string, fallback: string): string {
  const trimmed = reason.trim();
  return (trimmed === "" ? fallback : trimmed).slice(0, REASON_MAX);
}

/**
 * Apply `request`'s session preconditions, returning the working session and
 * the method a `method` request forces (null for every other request type).
 * `next` requires no pending question; `pivot`/`method`/`stage` first record
 * a pending question as skipped; `stage` also moves the stage.
 *
 * @throws TurnRequestError when `next` finds a pending question, or a `method`
 *   request names an unknown or currently ineligible method.
 */
function applyRequest(
  session: Session,
  request: TurnRequest,
): { working: Session; forcedMethod: Method | null } {
  let working = session;
  if (request.type === "next") {
    if (working.pending !== null) throw new TurnRequestError("A question is still waiting for an answer.");
  } else if (working.pending !== null) {
    working = skipPending(working);
  }
  if (request.type === "stage") working = { ...working, stage: request.stage };
  if (request.type === "method") {
    if (!isMethodId(request.methodId)) {
      throw new TurnRequestError(`Unknown method: ${request.methodId}`);
    }
    const method = methodById(request.methodId);
    if (!isEligible(method, working)) {
      throw new TurnRequestError(`Method ${request.methodId} is not available right now.`);
    }
    return { working, forcedMethod: method };
  }
  return { working, forcedMethod: null };
}

/** The pivot a turn records, when one fires: its trigger and stored reason. */
export type PivotDecision = { trigger: Pivot["trigger"]; reason: string };

/**
 * Decide whether this turn pivots, and with what reason. A user pivot uses the
 * user's own reason when given. In every branch the model's pivot reason is
 * stored only when the model actually recommended a pivot; otherwise the
 * branch's default text is used, so a non-recommendation can never leak its
 * reason into the session.
 *
 * @returns the decision, or null when the turn stays onward.
 */
export function decidePivot(
  request: TurnRequest,
  output: ModelOutput,
  streak: number,
): PivotDecision | null {
  const modelReason = output.pivot.recommended ? output.pivot.reason : "";
  if (request.type === "pivot") {
    const userReason = truncateReason(request.reason ?? "", "");
    return {
      trigger: "user",
      reason: userReason === "" ? truncateReason(modelReason, "You asked for another angle.") : userReason,
    };
  }
  if (request.type !== "next") return null;
  if (streak >= PIVOT_AFTER) {
    return {
      trigger: "stuck-streak",
      reason: truncateReason(
        modelReason,
        `${PIVOT_AFTER} answers in a row did not move the work forward — time for another angle.`,
      ),
    };
  }
  if (output.pivot.recommended) {
    return { trigger: "agent", reason: truncateReason(output.pivot.reason, "This direction has stopped producing.") };
  }
  return null;
}

/**
 * Run one turn and return the next session (input is never mutated).
 *
 * `next` requires no pending question; `pivot`/`method`/`stage` first record
 * a pending question as skipped. `method` requires an eligible method id.
 * The last history round is judged in this turn if it has no assessment yet.
 *
 * @throws TurnRequestError on precondition failures.
 * @throws ModelOutputError when the model twice returns unusable output.
 *   Errors thrown by the model itself propagate unchanged.
 */
export async function runTurn(
  session: Session,
  request: TurnRequest,
  model: Model,
  env: { now: () => Date; newId: () => string; signal?: AbortSignal },
): Promise<Session> {
  const { working: initial, forcedMethod } = applyRequest(session, request);
  let working = initial;

  const judgeTarget = working.history[working.history.length - 1] ?? null;
  const toJudge: AnsweredRound | null =
    judgeTarget !== null && judgeTarget.assessment === null ? judgeTarget : null;

  // A grill pass continues only on a plain `next` after an answered (not
  // skipped) grill round, and only below the round cap. Every other request
  // type, a skipped grill round, or the cap ends the pass this turn.
  const grillSkipped = toJudge !== null && toJudge.methodId === GRILL_METHOD_ID && toJudge.skipped;
  const runningGrill = activeGrill(working);
  const grillContinuation: GrillState | null =
    request.type === "next" && runningGrill !== null && !grillSkipped && runningGrill.round < GRILL_MAX_ROUNDS
      ? runningGrill
      : null;

  const lists = candidates(working);
  const onwardList: readonly [Method, ...Method[]] = forcedMethod !== null ? [forcedMethod] : lists.onward;
  const pivotList = lists.pivot;

  const input: TurnInput = {
    prompt: working.prompt,
    stage: working.stage,
    requestType: request.type,
    ideas: working.ideas.map((idea) => idea.quote),
    history: historyEntries(working, toJudge?.id ?? null),
    judge: toJudge === null ? null : {
      methodId: toJudge.methodId,
      title: methodById(toJudge.methodId).title,
      stuckSignal: methodById(toJudge.methodId).stuckSignal,
      questions: questionsOf(toJudge),
    },
    streak: stuckStreak(working),
    onward: onwardList.map(summarize),
    pivot: pivotList.map(summarize),
    grill: grillContinuation === null
      ? null
      : { round: grillContinuation.round, questions: grillContinuation.questions, maxRounds: GRILL_MAX_ROUNDS },
  };
  const userText = [
    `Request type: ${request.type}.`,
    request.type === "pivot" ? "A pivot was requested by the user: choose from the pivot list." : "",
    request.type === "method" ? `The user picked method ${forcedMethod?.id}: choose it.` : "",
    "Turn data (JSON):",
    JSON.stringify(input),
  ].filter(Boolean).join("\n");

  const output = await callModel(model, input, userText, env.signal, {
    // A grill reply is validated on every attempt: required when a pass
    // continues, when the grill method was forced, or when the model itself
    // chose the grill method; checked for consistency whenever present.
    validate: (candidate) => {
      const expectGrill =
        grillContinuation !== null || forcedMethod?.id === GRILL_METHOD_ID || candidate.methodId === GRILL_METHOD_ID;
      if (expectGrill || candidate.grill !== undefined) validateGrillOutput(candidate.grill);
    },
  });

  // Judge the round to judge, under the floor/neutral rules.
  if (toJudge !== null) {
    const assessment = judgeRound(toJudge, working.history.slice(0, -1), output.assessment);
    working = {
      ...working,
      history: working.history.map((r) => (r.id === toJudge.id ? { ...toJudge, assessment } : r)),
    };
  }

  const newIdeas = toJudge === null ? [] : extractIdeas(output.ideas, toJudge, working.ideas, env.newId);
  if (newIdeas.length > 0) working = { ...working, ideas: [...working.ideas, ...newIdeas] };

  // Pivot decision.
  const fromRound = working.history[working.history.length - 1] ?? null;
  const decision = decidePivot(request, output, stuckStreak(working));

  const chosenList: readonly Method[] = decision !== null ? pivotList : onwardList;
  const modelMethod = chosenList.find((m) => m.id === output.methodId) ?? null;
  let chosen: Method = modelMethod ?? chosenList[0];

  // Grill resolution. A continuing pass with no pivot asks its next round, or
  // ends on an empty frontier; a chosen grill method enters round one, or
  // falls back when its frontier is already empty. Any pivot, cap, skip or
  // explicit other request ends the pass (nextGrill stays null).
  let nextGrill: GrillState | null = null;
  let lead: string | null = null;
  let leadMax = LEAD_MAX;
  if (grillContinuation !== null && decision === null) {
    const questions = validateGrillOutput(output.grill);
    if (questions.length > 0) {
      chosen = methodById(GRILL_METHOD_ID);
      nextGrill = { round: grillContinuation.round + 1, questions };
      lead = grillLead(questions, nextGrill.round);
      leadMax = GRILL_LEAD_MAX;
    } else {
      chosen = firstNotGrill(chosenList);
    }
  } else if (chosen.id === GRILL_METHOD_ID) {
    const questions = validateGrillOutput(output.grill);
    if (questions.length > 0) {
      nextGrill = { round: 1, questions };
      lead = grillLead(questions, 1);
      leadMax = GRILL_LEAD_MAX;
    } else {
      chosen = forcedMethod?.id === GRILL_METHOD_ID ? firstNotGrill(lists.onward) : firstNotGrill(chosenList);
    }
  }

  if (lead === null && chosen.id === ALIEN_METHOD_ID) {
    // The pair is picked deterministically here, after this turn's idea
    // extraction; the model's own lead is discarded for this method.
    const pair = alienPair(working);
    if (pair !== null) {
      lead = alienLead(pair);
      leadMax = ALIEN_LEAD_MAX;
    }
  }
  if (lead === null) {
    lead = modelMethod !== null && modelMethod.id === chosen.id ? output.lead.trim() : "";
    if (lead === "") lead = chosen.lead;
  }
  lead = lead.slice(0, leadMax).trim();

  const pivots: Pivot[] = [...working.pivots];
  if (decision !== null && fromRound !== null) {
    pivots.push({
      afterRoundId: fromRound.id,
      trigger: decision.trigger,
      reason: decision.reason.slice(0, REASON_MAX),
      fromMethodId: fromRound.methodId,
      toMethodId: chosen.id,
    });
  }

  const result: Session = {
    ...working,
    pivots,
    grill: nextGrill,
    pending: {
      id: env.newId(),
      methodId: chosen.id,
      stage: chosen.stage,
      lead,
      askedAt: env.now().toISOString(),
    },
  };
  return SessionSchema.parse(result);
}
