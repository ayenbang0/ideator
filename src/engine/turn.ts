/**
 * One turn: apply the request to the session, judge the last answered
 * question, call the model once, extract the user's own idea quotes, decide
 * any pivot, and set the one pending question.
 */
import { alienPair, alienQuestion } from "./alien";
import { takesSuggestions } from "./answers";
import { isMethodId, methodById } from "./catalog/index";
import { extractIdeas } from "./ideas";
import { callModel, historyEntries, questionsOf, summarize } from "./model";
import type { Model, ModelOutput, TurnInput } from "./model";
import { PIVOT_AFTER, candidates, isEligible } from "./director";
import { judgeRound, stuckStreak } from "./productivity";
import { skipPending } from "./transitions";
import { pacedStage, progress } from "./pacing";
import { openQuestions } from "./questions";
import { ALIEN_METHOD_ID } from "./method";
import type { Method } from "./method";
import type { AnsweredRound, Pivot, Session } from "./session";
import { SUGGESTIONS_MAX, SUGGESTION_MAX_LENGTH, SessionSchema } from "./session";
import type { TurnRequest } from "./api";

/** The request breaks a precondition (e.g. `next` with a pending question). -> HTTP 400 */
export class TurnRequestError extends Error {}

const QUESTION_MAX = 600;
/** The engine-built alien question quotes two captured ideas verbatim (each cut in `alien.ts`). */
const ALIEN_QUESTION_MAX = 1_500;
const REASON_MAX = 8_000;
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
 * `next` requires no pending question; `pivot`/`method`/`finish` first record
 * a pending question as skipped; `finish` also moves to the write-up.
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
  if (request.type === "finish") working = { ...working, stage: "final" };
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
      reason: userReason === "" ? truncateReason(modelReason, "A different question may surface what this one missed.") : userReason,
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

/** `raw` trimmed, blanks and repeats dropped, capped to the session limits. */
function cleanSuggestions(raw: readonly string[]): string[] {
  const trimmed = raw.map((s) => s.trim().slice(0, SUGGESTION_MAX_LENGTH).trim()).filter((s) => s !== "");
  return [...new Set(trimmed)].slice(0, SUGGESTIONS_MAX);
}

/**
 * The next pending question's method, id, wording and suggestions. The model's
 * wording and suggestions count only when it named an offered method and one of
 * its open questions; otherwise the first offered one is asked in catalog words.
 *
 * @precondition every method in `offered` has an open question.
 */
function nextQuestion(session: Session, offered: readonly [Method, ...Method[]], output: ModelOutput) {
  const named = offered.find((m) => m.id === output.methodId);
  const method = named ?? offered[0];
  const open = openQuestions(session, method);
  const picked = named === undefined ? undefined : open.find((q) => q.id === output.questionId);
  const question = picked ?? open[0];
  if (question === undefined) throw new Error(`Method ${method.id} was offered without an open question.`);

  let text = (picked === undefined ? "" : output.question.trim()).slice(0, QUESTION_MAX).trim();
  if (method.id === ALIEN_METHOD_ID && question.step.id === method.steps[0].id) {
    // The pair is picked deterministically here, after this turn's idea
    // extraction; the model's own wording is discarded.
    const pair = alienPair(session);
    if (pair !== null) text = alienQuestion(pair).slice(0, ALIEN_QUESTION_MAX).trim();
  }
  return {
    methodId: method.id,
    questionId: question.id,
    question: text === "" ? question.prompt : text,
    suggestions: picked !== undefined && takesSuggestions(question.format) ? cleanSuggestions(output.suggestions) : [],
  };
}

/**
 * Run one turn and return the next session (input is never mutated).
 *
 * `next` requires no pending question; `pivot`/`method`/`finish` first record
 * a pending question as skipped. `method` requires an eligible method id.
 * The last history round is judged in this turn if it has no assessment yet.
 *
 * @postcondition the result has exactly one pending question.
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
  const applied = applyRequest(session, request);
  let working: Session = { ...applied.working, stage: pacedStage(applied.working) };
  const { forcedMethod } = applied;

  const judgeTarget = working.history[working.history.length - 1] ?? null;
  const toJudge: AnsweredRound | null =
    judgeTarget !== null && judgeTarget.assessment === null ? judgeTarget : null;

  const lists = candidates(working);
  const onwardList: [Method, ...Method[]] = forcedMethod !== null ? [forcedMethod] : lists.onward;
  const summarizeOpen = (method: Method) => summarize(method, openQuestions(working, method));

  const input: TurnInput = {
    prompt: working.prompt,
    stage: working.stage,
    requestType: request.type,
    questionsLeft: progress(working).upcoming.length,
    ideas: working.ideas.map((idea) => idea.quote),
    history: historyEntries(working, toJudge?.id ?? null),
    judge: toJudge === null ? null : {
      methodId: toJudge.methodId,
      title: methodById(toJudge.methodId).title,
      stuckSignal: methodById(toJudge.methodId).stuckSignal,
      questions: questionsOf(toJudge),
    },
    streak: stuckStreak(working),
    onward: onwardList.map(summarizeOpen),
    pivot: lists.pivot.map(summarizeOpen),
  };
  const userText = [
    `Request type: ${request.type}.`,
    request.type === "pivot" ? "A pivot was requested by the user: choose from the pivot list." : "",
    request.type === "method" ? `The user picked method ${forcedMethod?.id}: choose it.` : "",
    "Turn data (JSON):",
    JSON.stringify(input),
  ].filter(Boolean).join("\n");

  const output = await callModel(model, input, userText, env.signal);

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

  // The write-up is never interrupted by an automatic pivot.
  const fromRound = working.history[working.history.length - 1] ?? null;
  const decision =
    request.type === "next" && working.stage === "final" ? null : decidePivot(request, output, stuckStreak(working));
  const asked = nextQuestion(working, decision === null ? onwardList : lists.pivot, output);

  const pivots: Pivot[] = [...working.pivots];
  if (decision !== null && fromRound !== null) {
    pivots.push({
      afterRoundId: fromRound.id,
      trigger: decision.trigger,
      reason: decision.reason,
      fromMethodId: fromRound.methodId,
      toMethodId: asked.methodId,
    });
  }

  return SessionSchema.parse({
    ...working,
    pivots,
    pending: { id: env.newId(), stage: working.stage, askedAt: env.now().toISOString(), ...asked },
  });
}
