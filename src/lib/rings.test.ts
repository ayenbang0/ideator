import { describe, expect, it } from "vitest";
import { growthRings, plannedRadii, type RingInput } from "./rings";

const RADIUS = 100;

const rounds = (count: number): RingInput[] =>
  Array.from({ length: count }, (_, i) => ({ id: `round-${i}`, stage: "survey" as const, pivot: i % 3 === 0, skipped: false }));

/** Distance from the centre to each vertex of a ring path. */
const reaches = (d: string): number[] =>
  [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Math.hypot(Number(m[1]), Number(m[2])));

describe("growthRings", () => {
  // If this fails: an empty session draws rings it never grew.
  it("grows nothing from no rounds", () => {
    expect(growthRings([], RADIUS)).toEqual([]);
  });

  // If this fails: rings cross or spill out of the trunk at some session length.
  it.each([1, 2, 9, 40, 400])("keeps %i rings ordered, apart and inside the radius", (count) => {
    const rings = growthRings(rounds(count), RADIUS);
    expect(rings).toHaveLength(count);
    let inner = 0;
    for (const ring of rings) {
      const reach = reaches(ring.d);
      expect(Math.min(...reach)).toBeGreaterThan(inner);
      expect(ring.r).toBeLessThanOrEqual(RADIUS + 1e-9);
      inner = Math.max(...reach);
    }
  });

  // If this fails: the tree changes shape on every render or reload.
  it("draws the same rounds the same way", () => {
    expect(growthRings(rounds(5), RADIUS)).toEqual(growthRings(rounds(5), RADIUS));
  });

  // If this fails: pivots are not marked, or ordinary rounds are.
  it("knots exactly the pivot rounds", () => {
    expect(growthRings(rounds(7), RADIUS).map((ring) => ring.knot !== null)).toEqual(rounds(7).map((r) => r.pivot));
  });

  // If this fails: a bad size silently yields NaN paths instead of failing.
  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects a radius of %s", (radius) => {
    expect(() => growthRings(rounds(1), radius)).toThrow(RangeError);
  });

  // If this fails: a young tree is drawn small instead of into its planned trunk.
  it("sizes spacing by the planned total, landing on the planned radii", () => {
    const planned = plannedRadii(27, RADIUS);
    expect(planned).toHaveLength(27);
    expect(planned.at(-1)).toBeLessThanOrEqual(RADIUS);
    expect(growthRings(rounds(3), RADIUS, 27).map((ring) => ring.r)).toEqual(planned.slice(0, 3));
  });

  // If this fails: a plan smaller than the session silently overlaps the trunk edge.
  it.each([
    [rounds(3), 2],
    [rounds(1), 0],
    [rounds(1), 2.5],
    [rounds(1), Number.NaN],
  ])("rejects a planned total the rounds cannot fit", (input, total) => {
    expect(() => growthRings(input, RADIUS, total)).toThrow(RangeError);
  });

  // If this fails: the future rings a display draws drift from the grown ones.
  it.each([0, -1, 1.5, Number.NaN])("plannedRadii rejects a total of %s", (total) => {
    expect(() => plannedRadii(total, RADIUS)).toThrow(RangeError);
  });
});
