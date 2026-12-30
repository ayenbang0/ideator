/**
 * Growth-ring geometry: the cross-section of one tree per session, one ring
 * per question. Pure and deterministic, so a session always grows the same
 * tree. Every ring is a cut of the same trunk outline shrunk toward a pith
 * that sits off-centre, wide while the tree is young and narrow when it is
 * old, and each ring after a pivot grows around the knot the pivot left.
 */
import type { Stage } from "@/engine/method";
import type { Session } from "@/engine/session";

export type RingInput = { id: string; stage: Stage; pivot: boolean; skipped: boolean };

type Point = { x: number; y: number };

export type Ring = RingInput & {
  /** Size as a share of the full trunk, in (0, 1]; scaling a ring by `a / b` about the pith maps share b to a. */
  share: number;
  /** Closed SVG path. */
  d: string;
  /** Centre of the knot and the direction it points, in degrees; null when the round caused no pivot. */
  knot: (Point & { degrees: number }) | null;
};

/** A tree; every coordinate is relative to the pith at 0,0. */
export type Tree = {
  /** The pith's position relative to the centre of the trunk. */
  pith: Point;
  /** One grown ring per round, innermost first. */
  rings: Ring[];
  /** Closed SVG paths of the rings still to come, innermost first; the last is the full trunk. */
  future: string[];
  /** Closed SVG path of the bark, just outside the full trunk. */
  bark: string;
};

const POINTS = 90;
/** Below 1, so early rings are wide and late ones narrow, as in a real trunk. */
const TAPER = 0.62;
/** Share of the trunk taken by the pith. */
const PITH = 0.04;
/** Distance of the pith from the trunk's centre, as a share of its radius. */
const OFF_CENTRE = 0.17;
/** Distance from the last ring to the bark, as a share of the trunk. */
const BARK = 0.05;
/** The trunk's own lumps: amplitude per harmonic, as shares of its radius. */
const LUMPS = [
  { k: 2, size: 0.028 },
  { k: 3, size: 0.02 },
  { k: 5, size: 0.009 },
] as const;
const LUMPS_TOTAL = LUMPS.reduce((sum, { size }) => sum + size, 0);

/*
 * How far a ring strays from its nominal share, in units of the narrower gap
 * beside it. Neighbours cannot cross while
 * 2 * JITTER + 2 * WAVER + (1 - HEALING) * BULGE < 1.
 */
const JITTER = 0.12;
const WAVER = 0.1;
/** A waver never exceeds this share of the trunk, so the wide first rings stay round. */
const WAVER_MAX = 0.005;
const BULGE = 1.8;
/** Share of a knot's bulge left in the next ring out. */
const HEALING = 0.78;
/** A bulge never exceeds this share of the trunk, however young the tree. */
const BULGE_MAX = 0.05;
/** Half-width of a knot's bulge, in radians. */
const KNOT_WIDTH = 0.24;

/** FNV-1a, mapped to [0, 1). */
function unit(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  // One more mix, since FNV barely moves the high bits for a changed last character.
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return ((hash ^ (hash >>> 13)) >>> 0) / 0x1_0000_0000;
}
const TURN = Math.PI * 2;

/** Nominal share of ring `n` (1-based) of `total`; ring `total + 1` is the bark. */
function shareOf(n: number, total: number): number {
  return n > total ? 1 + BARK : PITH + (1 - PITH) * (n / total) ** TAPER;
}

/**
 * The tree of a session.
 *
 * @param seed shapes the trunk; the same seed and rounds give the same tree.
 * @param radius bounds the trunk, bark included, around its centre.
 * @param total rings the tree is planned to have.
 * @precondition radius is positive and finite; total is a positive integer no
 *   smaller than the number of rounds.
 * @postcondition `rings` has one ring per round and `future` one path for each
 *   of the `total - rounds.length` others; every ring lies strictly inside the
 *   next one, and the last inside the bark; `knot` is set iff the round pivoted;
 *   `future[0]` is exactly the path the next plain round will take.
 * @throws {RangeError} when radius or total is invalid.
 */
export function growTree(seed: string, rounds: readonly RingInput[], radius: number, total: number): Tree {
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError(`Invalid trunk radius: ${radius}`);
  if (!Number.isInteger(total) || total < 1 || total < rounds.length) {
    throw new RangeError(`Invalid planned ring count ${total} for ${rounds.length} rounds`);
  }
  const lean = unit(`${seed}/lean`) * TURN;
  // Leaves room for the lumps, the bark and a bulge healing under it.
  const mean = radius / ((1 + LUMPS_TOTAL) * (1 + BARK + BULGE_MAX));
  const pith = { x: mean * OFF_CENTRE * Math.cos(lean), y: mean * OFF_CENTRE * Math.sin(lean) };
  const lumps = LUMPS.map(({ k, size }) => ({ k, size, phase: unit(`${seed}/lump/${k}`) * TURN }));
  /** The point at `share` of the way from the pith to the trunk's edge in direction `theta`. */
  const at = (share: number, theta: number): Point => {
    // Young wood is rounder than old wood.
    const lump = lumps.reduce((sum, { k, size, phase }) => sum + size * Math.sin(k * theta + phase), 0) * share;
    const reach = mean * (1 + lump);
    return { x: share * (reach * Math.cos(theta) - pith.x), y: share * (reach * Math.sin(theta) - pith.y) };
  };
  const thetas = Array.from({ length: POINTS }, (_, p) => (p / POINTS) * TURN);
  let bulge = thetas.map(() => 0);
  const rings: Ring[] = [];
  const future: string[] = [];
  let bark = "";
  for (let n = 1; n <= total + 1; n++) {
    const isBark = n > total;
    const nominal = shareOf(n, total);
    const inner = nominal - (n === 1 ? 0 : shareOf(n - 1, total));
    const gap = isBark ? inner : Math.min(inner, shareOf(n + 1, total) - nominal);
    const share = isBark || n === total ? nominal : nominal + gap * JITTER * (2 * unit(`${seed}/year/${n}`) - 1);
    const round = rounds[n - 1];
    const knotAt = round?.pivot ? unit(`${round.id}/knot`) * TURN : null;
    const cap = Math.min(gap * BULGE, BULGE_MAX);
    bulge = bulge.map((left, p) => {
      const off = knotAt === null ? Infinity : Math.abs(Math.atan2(Math.sin(thetas[p]! - knotAt), Math.cos(thetas[p]! - knotAt)));
      return Math.min(cap, left * HEALING + cap * Math.exp(-((off / KNOT_WIDTH) ** 2)));
    });
    const phase = unit(`${seed}/waver/${n}`) * TURN;
    const waver = isBark ? 0 : Math.min(gap * WAVER, WAVER_MAX);
    const d = `${thetas
      .map((theta, p) => {
        const { x, y } = at(share + bulge[p]! + waver * Math.sin(3 * theta + phase), theta);
        return `${p === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
      })
      .join("")}Z`;
    if (round) {
      const centre = knotAt === null ? null : at(share, knotAt);
      const knot = centre && { ...centre, degrees: (Math.atan2(centre.y, centre.x) * 360) / TURN };
      rings.push({ ...round, share, d, knot });
    } else if (isBark) bark = d;
    else future.push(d);
  }
  return { pith, rings, future, bark };
}

/** The answered rounds of `session` as ring inputs; a round pivots when a pivot follows it. */
export function ringsInput(session: Session): RingInput[] {
  const pivoted = new Set(session.pivots.map((pivot) => pivot.afterRoundId));
  return session.history.map(({ id, stage, skipped }) => ({ id, stage, skipped, pivot: pivoted.has(id) }));
}
