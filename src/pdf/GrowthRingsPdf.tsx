/**
 * The session as a fine-line tree cross-section for the printed cover:
 * one ring per round in its stage hue, skipped rounds dashed, a knot where the brainstorm pivoted. Geometry comes from
 * `growTree` (src/lib/rings.ts), the same source as the web graphic.
 */
import { Circle, G, Path, Svg } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import { growTree, type RingInput } from "../lib/rings";
import { AMBER, STAGE_COLORS, WOOD, WOOD_DEEP } from "./theme";

/** Trunk radius inside a 240-unit view box; the remainder is margin for the bark line. */
const RADIUS = 118;

/**
 * Fine-line growth rings filling the trunk.
 *
 * @precondition `size` is a positive length in PDF points; `seed` is the one the session's rail uses.
 * @postcondition one stroked path per round in order; skipped rings are
 *   dashed; every pivot carries a knot.
 */
export function GrowthRingsPdf({ seed, rounds, size }: { seed: string; rounds: readonly RingInput[]; size: number }): ReactElement {
  const { pith, rings, bark } = growTree(seed, rounds, RADIUS, Math.max(rounds.length, 1));
  return (
    <Svg viewBox="0 0 240 240" width={size} height={size}>
      <G transform={`translate(${120 + pith.x} ${120 + pith.y})`}>
        <Path d={bark} fill="none" stroke={WOOD} strokeWidth={2} />
        <Circle cx={0} cy={0} r={2.5} fill={WOOD_DEEP} />
        {rings.map((ring) => (
          <Path
            key={ring.id}
            d={ring.d}
            fill="none"
            stroke={STAGE_COLORS[ring.stage]}
            strokeWidth={1.4}
            strokeDasharray={ring.skipped ? "4 4" : undefined}
          />
        ))}
        {rings.map(
          (ring) =>
            ring.knot && (
              <Circle key={ring.id} cx={ring.knot.x} cy={ring.knot.y} r={4} fill={WOOD_DEEP} stroke={AMBER} strokeWidth={1.2} />
            ),
        )}
      </G>
    </Svg>
  );
}
