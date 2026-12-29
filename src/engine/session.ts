/**
 * Session data: everything about one brainstorm. It lives in the browser and is
 * sent whole to the server on each turn; the server keeps nothing.
 */
import { z } from "zod";
import { isMethodId } from "./catalog/index";
import { AnswerSchema, MAX_IDEAS, MAX_TEXT } from "./formats";
import { FINAL_METHOD_ID, GRILL_MAX_QUESTIONS, GRILL_MAX_ROUNDS, STAGES } from "./method";

const id = z.string().min(1).max(100);
const text = z.string().max(MAX_TEXT);

/**
 * A method id that exists in the catalog. Sessions store ids across deploys,
 * so an unknown id is a schema failure, never a runtime fallback.
 */
const methodId = z.string().refine((value) => isMethodId(value), "Unknown method.");

export const RoundSchema = z.object({
  id,
  methodId,
  stage: z.enum(STAGES),
  /** The agent's opening line for this round. */
  lead: text,
  askedAt: z.iso.datetime(),
});

export const AssessmentSchema = z.object({
  /** null when the answer had nothing to judge (ratings or rankings only). */
  productive: z.boolean().nullable(),
  reason: text,
});

export const AnsweredRoundSchema = RoundSchema.extend({
  /** Keyed by step id; empty when skipped. */
  answers: z.record(z.string(), AnswerSchema),
  skipped: z.boolean(),
  /** null until the next turn has judged it. */
  assessment: AssessmentSchema.nullable(),
});

/** An idea the user stated: `quote` is verbatim from the answers of round `roundId`. */
export const IdeaSchema = z.object({ id, roundId: id, quote: text.min(1) });

/**
 * An active grill-me pass: `round` is the 1-based round currently pending (or
 * last asked, while it awaits judgment) and `questions` are the questions the
 * model asked in it, verbatim. Absent or null when no pass is running; sessions
 * saved before this field existed parse with it undefined and behave as idle.
 */
export const GrillStateSchema = z.object({
  round: z.number().int().min(1).max(GRILL_MAX_ROUNDS),
  questions: z.array(text.min(1)).min(1).max(GRILL_MAX_QUESTIONS),
});

export const PivotSchema = z.object({
  afterRoundId: id,
  trigger: z.enum(["stuck-streak", "agent", "user"]),
  reason: text,
  fromMethodId: methodId,
  toMethodId: methodId,
});

export const SessionSchema = z.object({
  version: z.literal(1),
  id,
  prompt: z.string().trim().min(1).max(500),
  createdAt: z.iso.datetime(),
  stage: z.enum(STAGES),
  history: z.array(AnsweredRoundSchema).max(400),
  /** The question waiting for an answer. */
  pending: RoundSchema.nullable(),
  ideas: z.array(IdeaSchema).max(MAX_IDEAS),
  pivots: z.array(PivotSchema).max(400),
  /** The running grill-me pass, when one is in flight. Optional so pre-grill sessions still load. */
  grill: GrillStateSchema.nullable().optional(),
});

export type Round = z.infer<typeof RoundSchema>;
export type AnsweredRound = z.infer<typeof AnsweredRoundSchema>;
export type Assessment = z.infer<typeof AssessmentSchema>;
export type Idea = z.infer<typeof IdeaSchema>;
export type Pivot = z.infer<typeof PivotSchema>;
export type GrillState = z.infer<typeof GrillStateSchema>;
export type Session = z.infer<typeof SessionSchema>;

/**
 * The latest answered write-up, or null while the user has not written it.
 * @postcondition the result, when present, is the last non-skipped final round.
 */
export function finalRound(session: Session): AnsweredRound | null {
  return session.history.findLast((r) => r.methodId === FINAL_METHOD_ID && !r.skipped) ?? null;
}
