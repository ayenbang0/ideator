/**
 * Productivity rules: whether a round's answers moved the user's work
 * forward. One place owns neutral rounds, the deterministic floor, the
 * stuck streak, and the final judgment of a round, so the turn path and
 * the streak count can never disagree about what "unproductive" means.
 */
import { methodById } from "./catalog/index";
import { answerStrings, authoredStrings, MAX_TEXT } from "./formats";
import type { AnsweredRound, Assessment, Session } from "./session";

/** The model's own judgment for a round, before the engine's rules are applied. */
export type ModelJudgment = { productive: boolean; reason: string };

const NON_ANSWERS: Record<string, true> = {
  idk: true,
  "i don't know": true,
  "i dont know": true,
  "no idea": true,
  "not sure": true,
  nothing: true,
  "n/a": true,
  none: true,
  pass: true,
  skip: true,
};

/**
 * Lower-case, straighten apostrophes, collapse whitespace, drop trailing punctuation.
 * @postcondition the result is a single trimmed line fit for equality checks.
 */
function normalizeText(value: string): string {
  return value
    .replace(/[‘’]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?,;:]+$/, "")
    .trim();
}

/** True when `value` says nothing: blank, punctuation-only, or a known non-answer. */
function isNonAnswer(value: string): boolean {
  const normalized = normalizeText(value);
  return normalized === "" || NON_ANSWERS[normalized] === true || !/[\p{L}\p{N}]/u.test(value);
}

/** Count of whitespace-separated tokens in `value` holding a letter or digit. */
function wordCount(value: string): number {
  return value.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

/**
 * The strings the user authored in `round`, resolved through the catalog
 * format of each answered step (picks of given options excluded).
 *
 * @precondition `round.methodId` is in the catalog (the session schema enforces this).
 */
export function authoredRoundStrings(round: AnsweredRound): string[] {
  const method = methodById(round.methodId);
  const out: string[] = [];
  for (const step of method.steps) {
    const answer = round.answers[step.id];
    if (answer !== undefined) out.push(...authoredStrings(answer, step.format));
  }
  return out;
}

/**
 * A round is neutral when it carries no user-authored text: only ratings,
 * rankings or picks of given options (and no drawing). Neutral rounds are
 * neither productive nor unproductive.
 *
 * @precondition `round.methodId` is in the catalog.
 */
export function isNeutralRound(round: AnsweredRound): boolean {
  if (round.skipped) return false;
  if (authoredRoundStrings(round).length > 0) return false;
  return !Object.values(round.answers).some((a) => a.kind === "sketch" && a.strokes.length > 0);
}

/**
 * The deterministic productivity floor. True when the round was skipped, has
 * authored text but every authored string is a non-answer, has under 3 words
 * of text for a text/fields/list step, or only repeats text already given in
 * an earlier round. The floor overrides the model's judgment.
 *
 * @precondition every round's `methodId` is in the catalog.
 */
export function isUnproductiveFloor(round: AnsweredRound, earlier: readonly AnsweredRound[]): boolean {
  if (round.skipped) return true;
  const authored = authoredRoundStrings(round);
  if (authored.length > 0 && authored.every(isNonAnswer)) return true;

  const shortKindAnswers = Object.values(round.answers).filter((a) =>
    a.kind === "text" || a.kind === "fields" || a.kind === "list"
  );
  if (shortKindAnswers.length > 0) {
    const words = shortKindAnswers.reduce((n, a) => n + answerStrings(a).reduce((m, s) => m + wordCount(s), 0), 0);
    if (words < 3) return true;
  }

  if (authored.length > 0) {
    const earlierTexts = new Set(earlier.flatMap((r) => authoredRoundStrings(r).map(normalizeText)));
    if (authored.every((s) => earlierTexts.has(normalizeText(s)))) return true;
  }
  return false;
}

/**
 * The engine's judgment of `round`: neutral rounds judge null and skipped,
 * non-answer, too-short or repeated answers judge unproductive, whatever the
 * model said. Anything else takes the model's judgment.
 *
 * @param judgment the model's assessment, used only when neither rule above applies.
 * @param earlier rounds before `round`, for the repeated-text floor check.
 * @returns the assessment to store on the round (reason capped at the session schema limit).
 * @precondition every round's `methodId` is in the catalog.
 */
export function judgeRound(
  round: AnsweredRound,
  earlier: readonly AnsweredRound[],
  judgment: ModelJudgment,
): Assessment {
  if (isNeutralRound(round)) {
    return { productive: null, reason: "Ratings or rankings only — no written answer to judge." };
  }
  if (isUnproductiveFloor(round, earlier)) {
    return {
      productive: false,
      reason: "The answer was skipped, a non-answer, too short, or repeated earlier text.",
    };
  }
  const reason = judgment.reason.trim();
  return {
    productive: judgment.productive,
    reason: (reason === "" ? "Judged by the agent." : reason).slice(0, MAX_TEXT),
  };
}

/** Neutral placeholder judgment for streak counting, where only the rule outcome matters. */
const STREAK_PROBE: ModelJudgment = { productive: true, reason: "" };

/**
 * Trailing unproductive rounds since the last pivot; neutral rounds neither
 * extend nor break the streak. Rounds the model has judged use that judgment;
 * an unjudged round falls back to `judgeRound`'s rules.
 *
 * @precondition every round's `methodId` is in the catalog.
 */
export function stuckStreak(session: Session): number {
  const pivotAt = session.pivots.length > 0
    ? session.history.findLastIndex((r) => r.id === session.pivots[session.pivots.length - 1].afterRoundId)
    : -1;
  let streak = 0;
  for (let i = session.history.length - 1; i > pivotAt; i--) {
    const round = session.history[i];
    const assessment = round.assessment ?? judgeRound(round, session.history.slice(0, i), STREAK_PROBE);
    if (assessment.productive === null) continue;
    if (assessment.productive) break;
    streak++;
  }
  return streak;
}
