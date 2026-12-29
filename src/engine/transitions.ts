/**
 * Pure session changes the browser makes itself: creating a session, submitting
 * the pending round's answers, and skipping the pending round. None of these
 * mutate their input.
 */
import { methodById } from "./catalog/index";
import { validateAnswer } from "./formats";
import type { Answer, OptionResolver } from "./formats";
import { resolveOptions } from "./options";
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
    version: 1,
    id: env.id,
    prompt: trimmed,
    createdAt: env.now.toISOString(),
    stage: "survey",
    history: [],
    pending: null,
    ideas: [],
    pivots: [],
    grill: null,
  };
}

/**
 * Move the pending round into history with `answers`, unjudged (`assessment: null`).
 *
 * Every step of the pending method must have an answer, no extra steps may be
 * present, and every answer must validate against its step's format. Option
 * sources resolve against the session plus the answers being submitted, so an
 * earlier step of the same round can feed a later `step` source.
 *
 * @throws Error when nothing is pending, a step is missing/extra, or any answer
 *   fails validation. The message lists every problem found.
 */
export function submitAnswers(session: Session, answers: Record<string, Answer>): Session {
  if (session.pending === null) throw new Error("There is no pending question to answer.");
  const method = methodById(session.pending.methodId);
  const stepIds = new Set(method.steps.map((step) => step.id));
  const problems: string[] = [
    ...Object.keys(answers).filter((id) => !stepIds.has(id)).map((id) => `Unknown step “${id}”.`),
  ];
  const resolve: OptionResolver = (source) => resolveOptions(source, session, answers);
  for (const step of method.steps) {
    const answer = answers[step.id];
    if (answer === undefined) {
      problems.push(`Missing answer for “${step.prompt}”.`);
      continue;
    }
    problems.push(...validateAnswer(step.format, answer, resolve).map((p) => `${step.prompt}: ${p}`));
  }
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
