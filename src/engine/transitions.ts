/**
 * Pure session changes the browser makes itself: creating a session, submitting
 * the pending round's answers, and skipping the pending round. None of these
 * mutate their input.
 */
import { methodById } from "./catalog/index";
import { validateAnswer } from "./formats";
import type { Answer, OptionResolver } from "./formats";
import { resolveOptions } from "./options";
import { currentRun, mergeAnswers, questionById } from "./questions";
import type { Session } from "./session";

/**
 * Start a new session in the Surveying stage.
 *
 * @throws Error when `prompt` is blank or over 500 characters (after trimming).
 */
export function createSession(prompt: string, env: { now: Date; id: string }): Session {
  const trimmed = prompt.trim();
  if (trimmed === "") throw new Error("A starting prompt is required.");
  if (trimmed.length > 500) throw new Error("The starting prompt is too long (500 characters max).");
  return {
    version: 2,
    id: env.id,
    prompt: trimmed,
    createdAt: env.now.toISOString(),
    stage: "survey",
    history: [],
    pending: null,
    ideas: [],
    pivots: [],
  };
}

/**
 * The option resolver for the pending question with `draft` typed: earlier
 * steps of the method's run feed `step` sources.
 *
 * @throws Error when nothing is pending.
 */
export function pendingResolver(session: Session, draft: Record<string, Answer>): OptionResolver {
  if (session.pending === null) throw new Error("There is no pending question.");
  const run = currentRun(session, session.pending.methodId);
  const answers = mergeAnswers([...run.map((round) => round.answers), draft]);
  return (source) => resolveOptions(source, session, answers);
}

/**
 * Move the pending question into history with `answer`, unjudged
 * (`assessment: null`), stored under the question's step id.
 *
 * @throws Error when nothing is pending or the answer fails the question's
 *   format. The message lists every problem found.
 */
export function submitAnswer(session: Session, answer: Answer): Session {
  if (session.pending === null) throw new Error("There is no pending question to answer.");
  const question = questionById(methodById(session.pending.methodId), session.pending.questionId);
  const answers = { [question.step.id]: answer };
  const problems = validateAnswer(question.format, answer, pendingResolver(session, answers));
  if (problems.length > 0) throw new Error(problems.join(" "));
  return {
    ...session,
    history: [...session.history, { ...session.pending, answers, skipped: false, assessment: null }],
    pending: null,
  };
}

/**
 * Move the pending round into history as skipped (empty answers, unjudged).
 *
 * @throws Error when nothing is pending.
 */
export function skipPending(session: Session): Session {
  if (session.pending === null) throw new Error("There is no pending question to skip.");
  return {
    ...session,
    history: [...session.history, { ...session.pending, answers: {}, skipped: true, assessment: null }],
    pending: null,
  };
}
