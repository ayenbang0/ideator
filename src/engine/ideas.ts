/**
 * Idea extraction: matching the model's quoted ideas against the user's own
 * authored words in the judged round. A quote is stored only as a verbatim
 * slice of text the user wrote; picks of given options can never become ideas.
 */
import { methodById } from "./catalog/index";
import { authoredStrings } from "./formats";
import { isNeutralRound } from "./productivity";
import type { AnsweredRound, Session } from "./session";

/** Token spans of `text`: each maximal non-whitespace run with its offsets. */
function tokenSpans(text: string): { start: number; end: number; word: string }[] {
  const spans: { start: number; end: number; word: string }[] = [];
  for (const match of text.matchAll(/\S+/gu)) {
    spans.push({ start: match.index, end: match.index + match[0].length, word: match[0] });
  }
  return spans;
}

/** `token` lower-cased with surrounding punctuation stripped (inner punctuation kept). */
function comparableToken(token: string): string {
  return token.toLowerCase().replace(/^[^\p{L}\p{N}]+/u, "").replace(/[^\p{L}\p{N}]+$/u, "");
}

/**
 * The slice of `haystack` matching `quote` case- and whitespace-insensitively,
 * or null. Punctuation-only tokens are ignored on both sides, so `solar - kites`
 * matches itself and its slice keeps the original punctuation between the
 * matched words.
 *
 * @postcondition a non-null result is a contiguous slice of `haystack`.
 */
export function findQuote(haystack: string, quote: string): string | null {
  const wanted = quote.trim().split(/\s+/).filter(Boolean).map(comparableToken).filter(Boolean);
  if (wanted.length === 0) return null;
  const spans = tokenSpans(haystack).filter((span) => comparableToken(span.word) !== "");
  for (let i = 0; i + wanted.length <= spans.length; i++) {
    if (wanted.every((w, j) => comparableToken(spans[i + j].word) === w)) {
      return haystack.slice(spans[i].start, spans[i + wanted.length - 1].end);
    }
  }
  return null;
}

/** Normalized form of a stored quote, for duplicate detection. */
function normalizedQuote(value: string): string {
  return value.trim().split(/\s+/).filter(Boolean).map(comparableToken).filter(Boolean).join(" ").toLowerCase();
}

/**
 * Ideas from `quotes` that appear verbatim in text the user authored in
 * `round`. Skipped and neutral rounds yield nothing; quotes matching only a
 * picked option, or nothing, are dropped; duplicates of `existing` (or of
 * each other) are dropped.
 *
 * @precondition `round.methodId` is in the catalog; `newId` returns fresh ids.
 * @postcondition every returned quote is a slice of an authored string of `round`.
 */
export function extractIdeas(
  quotes: readonly string[],
  round: AnsweredRound,
  existing: Session["ideas"],
  newId: () => string,
): Session["ideas"] {
  if (round.skipped || isNeutralRound(round)) return [];
  const method = methodById(round.methodId);
  const haystacks = method.steps.flatMap((step) => {
    const answer = round.answers[step.id];
    return answer === undefined ? [] : authoredStrings(answer, step.format);
  });
  const seen = new Set(existing.map((idea) => normalizedQuote(idea.quote)));
  const out: Session["ideas"] = [];
  for (const quote of quotes) {
    if (quote.trim() === "") continue;
    let slice: string | null = null;
    for (const haystack of haystacks) {
      slice = findQuote(haystack, quote);
      if (slice !== null) break;
    }
    if (slice === null) continue;
    const key = normalizedQuote(slice);
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    out.push({ id: newId(), roundId: round.id, quote: slice });
  }
  return out;
}
