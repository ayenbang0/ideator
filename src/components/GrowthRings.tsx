/**
 * The session as a tree cross-section: one ring per answered question,
 * coloured by stage, with a knot wherever the brainstorm pivoted. The rings
 * still to come are drawn faintly from the start, at the radii grown rings
 * will land on, so the trunk reads whole from the first question and each
 * answer fills the next guide. Rings grow in from the pith on first render;
 * a later answer grows its own ring as it arrives.
 */
"use client";

import { useId, useState } from "react";
import type { Stage } from "@/engine/method";
import { withBase } from "@/lib/base-path";
import { delayed } from "@/lib/motion";
import { growthRings, plannedRadii, type RingInput } from "@/lib/rings";

/** Ring radius inside a 240-unit view box; the rest is bark. */
const RADIUS = 100;
const BARK = 10;
/** Longest first-render sequence, so a long session does not take seconds to draw. */
const SEQUENCE_MS = 700;
/** Past this many rings the strokes merge into a solid disc, so only every few are drawn. */
const MAX_DRAWN = 40;

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

type Props = {
  rounds: readonly RingInput[];
  /** Rendered width and height in CSS pixels. */
  size: number;
  className?: string;
  /** A next ring is forming (a question is being written). */
  growing?: boolean;
  /** Questions the session is planned to ask in all; defaults to the rounds at hand. */
  total?: number;
  /** Stage of each planned question, in order, for colouring the future rings. */
  plannedStages?: readonly Stage[];
};

export function GrowthRings({ rounds, size, className, growing = false, total, plannedStages }: Props) {
  const id = useId();
  // Rings present at first render are staggered; ones added later grow at once.
  const [initial] = useState(rounds.length);
  const planned = plannedRadii(Math.max(total ?? rounds.length, 1), RADIUS);
  const rings = growthRings(rounds, RADIUS, planned.length);
  const step = Math.min(70, SEQUENCE_MS / Math.max(initial, 1));
  const outer = planned.at(-1) ?? RADIUS * 0.2;
  const pivots = rings.filter((ring) => ring.knot).length;
  const stride = Math.ceil(rings.length / MAX_DRAWN);
  // Counted back from the newest ring so it is always drawn; knotted rings stay with their knots.
  const drawn = rings.filter((ring, i) => ring.knot || (rings.length - 1 - i) % stride === 0);
  const fallbackStage: Stage = rings.at(-1)?.stage ?? plannedStages?.at(0) ?? "survey";
  // The ring now forming sits exactly on the next planned radius, replacing its guide.
  const formingAt = planned[rings.length];
  const label =
    rings.length === 0
      ? `No questions answered yet, about ${count(planned.length, "question")} planned`
      : `${count(rings.length, "question")} answered of about ${count(planned.length, "question")}, ${count(pivots, "pivot")}`;
  const delayOf = (i: number) => (i < initial ? i * step : 0);
  return (
    <svg role="img" aria-label={label} viewBox="-120 -120 240 240" width={size} height={size} className={className}>
      <defs>
        <pattern id={`${id}bark`} patternUnits="userSpaceOnUse" x="-48" y="-48" width="96" height="96">
          <image href={withBase("/textures/bark.webp")} width="96" height="96" />
        </pattern>
      </defs>
      <circle className="ring-disc" r={outer + BARK + 3} />
      {/* Future rings: faint guides in the hue of the stage that will grow them. */}
      {planned.map((r, i) =>
        i < rings.length || (growing && i === rings.length) ? null : (
          <circle
            key={i}
            className="ring-ghost"
            style={delayed(Math.min((planned.length - i) * 14, 420))}
            r={r}
            fill="none"
            stroke={`var(--ring-${plannedStages?.[i] ?? fallbackStage})`}
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ),
      )}
      <circle className="ring-bark" r={outer + BARK} fill="none" stroke={`url(#${id}bark)`} strokeWidth="6" />
      <circle r="3.5" fill="var(--ring-newest)" />
      {drawn.map((ring) => {
        const i = rings.indexOf(ring);
        const newest = i === rings.length - 1;
        return (
          <path
            key={ring.id}
            data-ring-id={ring.id}
            className="ring-grow"
            d={ring.d}
            // The CSS `d` lets older rings ease inward when spacing tightens.
            style={{ ...delayed(delayOf(i)), d: `path("${ring.d}")` }}
            fill="none"
            stroke={newest ? "var(--ring-newest)" : `var(--ring-${ring.stage})`}
            strokeWidth={newest ? 2.5 : 1.25}
            strokeDasharray={ring.skipped ? "5 5" : undefined}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
      {rings.map(
        (ring, i) =>
          ring.knot && (
            <circle
              key={ring.id}
              className="knot-set"
              style={delayed(delayOf(i) + 500)}
              cx={ring.knot.x}
              cy={ring.knot.y}
              r="5"
              fill="var(--wood)"
              stroke="var(--ring-newest)"
              strokeWidth="1.5"
            />
          ),
      )}
      {growing && (
        <circle
          className="ring-forming"
          r={formingAt ?? outer + 5}
          fill="none"
          stroke="var(--ring-newest)"
          strokeWidth="1.5"
          strokeDasharray="3 7"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
