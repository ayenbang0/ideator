/**
 * Alien-space combination: pick the two captured ideas that are farthest
 * apart in this session (adapted from the Alien Space of Science method;
 * the detection there is trained, here it is a deterministic score over
 * provenance and shared words). The engine picks the pair; the user alone
 * says what a coherent combination of the pair would look like.
 */
import type { Idea, Session } from "./session";

/** The farthest pair of captured ideas, with the distance that won. */
export type AlienPair = { first: Idea; second: Idea; score: number };

/** Longest quote shown in the alien lead; longer quotes are cut with an ellipsis. */
const QUOTE_DISPLAY_MAX = 400;

const STOPWORDS: Record<string, true> = {
  a: true, an: true, the: true, for: true, of: true, to: true, and: true, or: true,
  in: true, on: true, with: true, is: true, are: true, be: true, by: true, at: true,
  from: true, that: true, this: true, it: true, its: true, as: true, into: true,
  over: true, my: true,
};

/** Lower-cased content words of `quote` (letters/digits, stopwords removed). */
function contentWords(quote: string): Set<string> {
  const words = quote.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((w) => STOPWORDS[w] !== true));
}

/** `1 - Jaccard` of the content-word sets; 0 when neither quote has content words. */
function wordDistance(a: Set<string>, b: Set<string>): number {
  const union = new Set([...a, ...b]).size;
  if (union === 0) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return 1 - shared / union;
}

/**
 * Distance between two captured ideas: different stage weighs most, then
 * different method, different round, the gap between their rounds in the
 * history, and finally how few content words they share.
 *
 * @precondition both ideas come from `session` (their rounds are in its history).
 * @postcondition the result is deterministic for a given session.
 */
function ideaDistance(a: Idea, b: Idea, session: Session): number {
  const ia = session.history.findIndex((r) => r.id === a.roundId);
  const ib = session.history.findIndex((r) => r.id === b.roundId);
  const roundA = ia >= 0 ? session.history[ia] : undefined;
  const roundB = ib >= 0 ? session.history[ib] : undefined;
  const maxGap = Math.max(1, session.history.length - 1);
  const gap = Math.abs(ia - ib) / maxGap;
  let score = gap;
  if (a.roundId !== b.roundId) score += 1;
  if (roundA !== undefined && roundB !== undefined) {
    if (roundA.methodId !== roundB.methodId) score += 2;
    if (roundA.stage !== roundB.stage) score += 3;
  }
  return score + 2 * wordDistance(contentWords(a.quote), contentWords(b.quote));
}

/**
 * The farthest-apart pair among the session's captured ideas, or null when
 * fewer than two ideas have been captured. Ties go to the earliest pair in
 * captured order, so the same session always yields the same pair.
 *
 * @postcondition a non-null result holds two distinct ideas from `session.ideas`.
 */
export function alienPair(session: Session): AlienPair | null {
  const ideas = session.ideas;
  if (ideas.length < 2) return null;
  let best: AlienPair | null = null;
  for (let i = 0; i < ideas.length; i++) {
    for (let j = i + 1; j < ideas.length; j++) {
      const first = ideas[i]!;
      const second = ideas[j]!;
      const score = ideaDistance(first, second, session);
      if (best === null || score > best.score) best = { first, second, score };
    }
  }
  return best;
}

/** `quote` cut to the display cap, with an ellipsis when cut. */
function displayQuote(quote: string): string {
  const flat = quote.replace(/\s+/g, " ").trim();
  return flat.length <= QUOTE_DISPLAY_MAX ? flat : `${flat.slice(0, QUOTE_DISPLAY_MAX)}…`;
}

/**
 * The engine-built opening line for an alien-space round: the two captured
 * quotes verbatim and the question only. The model writes none of this, so
 * no model wording (and no suggested combination) can enter the round.
 */
export function alienLead(pair: AlienPair): string {
  return [
    "Two of your own ideas, written far apart in this session:",
    "",
    `- “${displayQuote(pair.first.quote)}”`,
    `- “${displayQuote(pair.second.quote)}”`,
    "",
    "What would a coherent combination of these two look like, in your own words?",
  ].join("\n");
}
