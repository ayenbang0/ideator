/**
 * Resolving an OptionSource against a session and the answers drafted for the
 * pending round. Options are always unique, trimmed, non-empty strings in the
 * order first seen.
 */
import { answerStrings } from "./formats";
import type { Answer, OptionSource } from "./formats";
import { mergeAnswers } from "./questions";
import type { Session } from "./session";

/** Trim, drop blanks, dedupe preserving first-seen order. */
function clean(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed !== "" && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Resolve `source` to concrete option strings.
 *
 * - `fixed`: the listed options.
 * - `step`: strings from `draft[stepId]` (an earlier step of the method's run).
 * - `round`: strings from that step's answers across the method's rounds.
 * - `ideas`: the session's captured idea quotes.
 *
 * Missing sources resolve to an empty list; the director decides whether that
 * makes a method ineligible.
 */
export function resolveOptions(source: OptionSource, session: Session, draft: Record<string, Answer>): string[] {
  switch (source.from) {
    case "fixed":
      return clean(source.options);
    case "step": {
      const answer = draft[source.stepId];
      return answer === undefined ? [] : clean(answerStrings(answer));
    }
    case "round": {
      const rounds = session.history.filter((r) => r.methodId === source.methodId && !r.skipped);
      const answer = mergeAnswers(rounds.map((r) => r.answers))[source.stepId];
      return answer === undefined ? [] : clean(answerStrings(answer));
    }
    case "ideas":
      return clean(session.ideas.map((idea) => idea.quote));
  }
}
