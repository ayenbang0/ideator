/**
 * The session as the cross-section of one tree. The bark is drawn from the
 * first question; wood grows out from the pith to meet it, one ring per
 * question, so how much of the trunk is filled is how far the session is.
 * Finished stages are dark heartwood, the current one is pale sapwood, and
 * the newest ring is the amber living edge. Motion: globals.css, "The tree".
 */
"use client";

import { useState, type CSSProperties } from "react";
import type { Stage } from "@/engine/method";
import { growTree, type Ring, type RingInput } from "@/lib/rings";

/** The drawing is a square of this side; the trunk fills it but for the edge of its bark line. */
const SIDE = 200;
const RADIUS = SIDE / 2 - 2;
/** Rings closer than this would blur into a solid, so only every few are drawn, and none dashed. */
const MIN_GAP = 1.6 / RADIUS;
/** Longest stagger across the rings, so a long session does not take seconds to draw. */
const STAGGER_MS = 700;

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** `d` as a CSS property too, so a reshaped ring eases into place where the browser can. */
const shape = (d: string) => ({ d: `path("${d}")` }) as CSSProperties;

/**
 * The indexes in `rings` to draw, outermost first: the newest, every knotted
 * one, and the others no closer than MIN_GAP to the last one drawn.
 */
function legibleRings(rings: readonly Ring[]): number[] {
  const drawn: number[] = [];
  let outer = Infinity;
  for (let i = rings.length - 1; i >= 0; i--) {
    const { knot, share } = rings[i]!;
    if (!knot && outer - share < MIN_GAP) continue;
    drawn.push(i);
    outer = share;
  }
  return drawn;
}

type Props = {
  /** Shapes the trunk: the same seed always grows the same tree. */
  seed: string;
  rounds: readonly RingInput[];
  /** Rings the full trunk will have. */
  total: number;
  stage: Stage;
  /** Questions left in the current stage; the ring that ends it is outlined. */
  leftInStage: number;
  /** The next question is being written. */
  growing: boolean;
  /** The session is written up: the bark closes. */
  finished: boolean;
};

/** @precondition `total` is a positive integer no smaller than `rounds.length`. */
export function GrowthRings({ seed, rounds, total, stage, leftInStage, growing, finished }: Props) {
  // Rings present at first render grow from the pith in turn; later ones from the ring inside them.
  const [initial] = useState(rounds.length);
  const { pith, rings, future, bark } = growTree(seed, rounds, RADIUS, total);
  const liveFrom = rounds.findLastIndex((round) => round.stage !== stage) + 1;
  const stagger = Math.min(45, STAGGER_MS / Math.max(rings.length, 1));
  const next = future[0];
  const goal = leftInStage < future.length ? future[leftInStage - 1] : undefined;

  const pivots = rings.filter((ring) => ring.knot).length;
  return (
    <svg
      role="img"
      aria-label={`Tree cross-section: ${rings.length} of about ${count(total, "ring")} grown, ${count(pivots, "knot")} where you changed direction`}
      viewBox={`0 0 ${SIDE} ${SIDE}`}
      className="tree block size-16 shrink-0 overflow-visible lg:size-[260px]"
      data-growing={growing || undefined}
      data-finished={finished || undefined}
    >
      <g transform={`translate(${SIDE / 2 + pith.x} ${SIDE / 2 + pith.y})`}>
        <path className="tree-bark" d={bark} style={shape(bark)} />
        {goal && <path key={stage} className="tree-goal" d={goal} style={shape(goal)} />}
        {/* Outermost first, so each ring's wood covers the middle of the one outside it. */}
        {legibleRings(rings).map((i) => {
          const { id, d, share, stage: grownIn, skipped } = rings[i]!;
          const outside = rings[i + 1];
          const inner = rings[i - 1]?.share ?? 0;
          return (
            <path
              key={id}
              className="tree-ring"
              data-wood={i < liveFrom ? "heart" : "sap"}
              data-line={!outside ? "edge" : outside.stage !== grownIn ? "stage" : "year"}
              data-skipped={(skipped && share - inner >= MIN_GAP) || undefined}
              d={d}
              style={
                {
                  ...shape(d),
                  "--from": i < initial ? 0 : inner / share,
                  "--delay": `${i < initial ? i * stagger : 0}ms`,
                  "--wave": `${i * stagger}ms`,
                } as CSSProperties
              }
            />
          );
        })}
        {rings.map(
          ({ id, knot }) =>
            knot && (
              <g key={id} transform={`translate(${knot.x} ${knot.y}) rotate(${knot.degrees})`}>
                <ellipse className="tree-knot" rx="5" ry="3.2" />
              </g>
            ),
        )}
        <circle className="tree-pith" data-seed={rings.length === 0 || undefined} r="2.6" />
        {next && (
          <>
            <path className="tree-next-track" d={next} style={shape(next)} />
            <path className="tree-next" d={next} style={shape(next)} pathLength={1} />
            <path className="tree-sap" d={next} style={shape(next)} pathLength={1} />
          </>
        )}
        {finished && <path className="tree-closed" d={bark} pathLength={1} />}
      </g>
    </svg>
  );
}
