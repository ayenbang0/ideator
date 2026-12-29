/**
 * Session data: everything about one brainstorm. It lives in the browser and is
 * sent whole to the server on each turn; the server keeps nothing.
 */
import { z } from "zod";
import { isMethodId, methodById } from "./catalog/index";
import { AnswerSchema, MAX_IDEAS, MAX_TEXT } from "./formats";
import type { Answer } from "./formats";
import { FINAL_METHOD_ID, STAGES } from "./method";
import { mergeAnswers, questionsOfMethod } from "./questions";

const id = z.string().min(1).max(100);
const text = z.string().max(MAX_TEXT);

/**
 * A method id that exists in the catalog. Sessions store ids across deploys,
 * so an unknown id is a schema failure, never a runtime fallback.
 */
const methodId = z.string().refine((value) => isMethodId(value), "Unknown method.");

/** Most suggestions offered with one question, and the longest one kept. */
export const SUGGESTIONS_MAX = 3;
export const SUGGESTION_MAX_LENGTH = 200;

/** One asked question. */
const QuestionAskedSchema = z.object({
  id,
  methodId,
  /** Which question of the method (see `questions.ts`). */
  questionId: z.string().min(1).max(200),
  stage: z.enum(STAGES),
  /** The question as the user saw it. */
  question: text.min(1),
  /** The agent's possible answers; the user may take, edit or ignore them. */
  suggestions: z.array(z.string().min(1).max(SUGGESTION_MAX_LENGTH)).max(SUGGESTIONS_MAX),
  askedAt: z.iso.datetime(),
});

/** A stored question must name a question the catalog still has. */
function hasKnownQuestion(round: { methodId: string; questionId: string }): boolean {
  return isMethodId(round.methodId) && questionsOfMethod(methodById(round.methodId)).some((q) => q.id === round.questionId);
}
const UNKNOWN_QUESTION = "Unknown question.";

export const RoundSchema = QuestionAskedSchema.refine(hasKnownQuestion, UNKNOWN_QUESTION);

export const AssessmentSchema = z.object({
  /** null when the answer had nothing to judge (ratings or rankings only). */
  productive: z.boolean().nullable(),
  reason: text,
});

export const AnsweredRoundSchema = QuestionAskedSchema.extend({
  /** The question's answer, keyed by its step id; empty when skipped. */
  answers: z.record(z.string(), AnswerSchema),
  skipped: z.boolean(),
  /** null until the next turn has judged it. */
  assessment: AssessmentSchema.nullable(),
}).refine(hasKnownQuestion, UNKNOWN_QUESTION);

/** An idea the user stated: `quote` is verbatim from the answers of round `roundId`. */
export const IdeaSchema = z.object({ id, roundId: id, quote: text.min(1) });

export const PivotSchema = z.object({
  afterRoundId: id,
  trigger: z.enum(["stuck-streak", "agent", "user"]),
  reason: text,
  fromMethodId: methodId,
  toMethodId: methodId,
});

export const SessionSchema = z.object({
  version: z.literal(2),
  id,
  prompt: z.string().trim().min(1).max(500),
  createdAt: z.iso.datetime(),
  stage: z.enum(STAGES),
  history: z.array(AnsweredRoundSchema).max(400),
  /** The question waiting for an answer. */
  pending: RoundSchema.nullable(),
  ideas: z.array(IdeaSchema).max(MAX_IDEAS),
  pivots: z.array(PivotSchema).max(400),
});

export type Round = z.infer<typeof RoundSchema>;
export type AnsweredRound = z.infer<typeof AnsweredRoundSchema>;
export type Assessment = z.infer<typeof AssessmentSchema>;
export type Idea = z.infer<typeof IdeaSchema>;
export type Pivot = z.infer<typeof PivotSchema>;
export type Session = z.infer<typeof SessionSchema>;

/**
 * The user's write-up so far, keyed by step id: every answered write-up
 * question merged, or null before the first.
 */
export function finalAnswers(session: Session): Record<string, Answer> | null {
  const rounds = session.history.filter((r) => r.methodId === FINAL_METHOD_ID && !r.skipped);
  return rounds.length === 0 ? null : mergeAnswers(rounds.map((r) => r.answers));
}
