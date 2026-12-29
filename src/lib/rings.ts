/**
 * Growth-ring geometry: one organic ring per brainstorm round, centred on 0,0.
 * Pure and deterministic, so a session always grows the same tree.
 */
import type { Stage } from "@/engine/method";
import type { Session } from "@/engine/session";

export type RingInput = { id: string; stage: Stage; pivot: boolean; skipped: boolean };

export type Ring = {
  id: string;
  stage: Stage;
  skipped: boolean;
  /** Nominal radius; the path wobbles around it by less than half the ring spacing. */
  r: number;
  /** Closed SVG path. */
  d: string;
  /** A point on the ring where the round caused a pivot; null otherwise. */
  knot: { x: number; y: number } | null;
};

const POINTS = 72;
/** Share of the radius kept free for the pith at the centre. */
const PITH = 0.1;
/** Young trees have wide rings, but never wider than this share of the radius. */
const MAX_SPACING = 0.12;
/** Peak wobble as a share of the ring spacing; below 0.5 so rings cannot cross. */
const WOBBLE = 0.35;
/** Amplitudes of the three wobble harmonics; they sum to 1. */
const HARMONICS = [
  { k: 2, share: 0.5 },
  { k: 3, share: 0.3 },
  { k: 5, share: 0.2 },
] as const;

/** Ring spacing for `count` rings inside `radius`, capped for young trees. */
function spacingFor(count: number, radius: number): number {
  return Math.min((radius * (1 - PITH)) / Math.max(count, 1), radius * MAX_SPACING);
}

/** @precondition count is a positive integer. @throws {RangeError} otherwise. */
function assertCount(count: number, name: string): void {
  if (!Number.isInteger(count) || count < 1) throw new RangeError(`Invalid ${name}: ${count}`);
}

/**
 * The nominal radius of every ring in a tree planned for `total` questions,
 * innermost first. The disc is sized by this plan from the first question, so
 * a young session already shows the full trunk it will grow into; answered
 * rings occupy the innermost radii and each new answer fills the next one.
 *
 * @precondition total is a positive integer and radius is positive and finite.
 * @postcondition `total` radii, strictly increasing, none past radius.
 * @throws {RangeError} on an invalid total or radius.
 */
export function plannedRadii(total: number, radius: number): number[] {
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError(`Invalid ring radius: ${radius}`);
  assertCount(total, "planned ring count");
  const spacing = spacingFor(total, radius);
  return Array.from({ length: total }, (_, i) => radius * PITH + spacing * (i + 1));
}

/** FNV-1a, mapped to an angle in [0, 2π). */
function angle(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return ((hash >>> 0) / 0x1_0000_0000) * Math.PI * 2;
}

/**
 * Rings for `rounds`, innermost first.
 *
 * @precondition radius is a positive finite number; `total` (the planned ring
 *   count, defaulting to the rounds at hand) is a non-negative integer no
 *   smaller than the rounds, and positive when there are rounds. Spacing is
 *   sized by `total`, so grown rings sit exactly
 *   on the planned radii a display drew for them in advance.
 * @postcondition one ring per input, in order; r strictly increases and never
 *   exceeds radius; neighbouring paths never touch; knot is set iff pivot.
 * @throws {RangeError} when radius, or total against the rounds, is invalid.
 */
export function growthRings(rounds: readonly RingInput[], radius: number, total: number = rounds.length): Ring[] {
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError(`Invalid ring radius: ${radius}`);
  if (!Number.isInteger(total) || total < 0 || (total === 0 && rounds.length > 0)) {
    throw new RangeError(`Invalid planned ring count: ${total}`);
  }
  if (total < rounds.length) throw new RangeError(`Planned ring count ${total} is below ${rounds.length} rounds`);
  const spacing = spacingFor(total, radius);
  return rounds.map((round, i) => {
    const r = radius * PITH + spacing * (i + 1);
    const phases = HARMONICS.map(({ k }) => angle(`${round.id}/${k}`));
    const at = (theta: number) => {
      const wobble = HARMONICS.reduce((sum, { k, share }, h) => sum + share * Math.sin(k * theta + phases[h]!), 0);
      const reach = r + wobble * spacing * WOBBLE;
      return { x: reach * Math.cos(theta), y: reach * Math.sin(theta) };
    };
    const d = Array.from({ length: POINTS }, (_, p) => {
      const { x, y } = at((p / POINTS) * Math.PI * 2);
      return `${p === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    }).join("");
    return {
      id: round.id,
      stage: round.stage,
      skipped: round.skipped,
      r,
      d: `${d}Z`,
      knot: round.pivot ? at(angle(`${round.id}/knot`)) : null,
    };
  });
}

/** The answered rounds of `session` as ring inputs; a round pivots when a pivot follows it. */
export function ringsInput(session: Session): RingInput[] {
  const pivoted = new Set(session.pivots.map((pivot) => pivot.afterRoundId));
  return session.history.map(({ id, stage, skipped }) => ({ id, stage, skipped, pivot: pivoted.has(id) }));
}
