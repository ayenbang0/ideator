import { describe, expect, it } from "vitest";
import { growTree, type RingInput } from "./rings";

const RADIUS = 100;
type Point = readonly [number, number];

const rounds = (count: number, pivotEvery = 3): RingInput[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `round-${i}`,
    stage: "survey" as const,
    pivot: i % pivotEvery === 0,
    skipped: false,
  }));

const vertices = (d: string): Point[] =>
  [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

/** Even-odd test: is `point` inside the closed polygon? */
function inside([x, y]: Point, polygon: readonly Point[]): boolean {
  let within = false;
  polygon.forEach(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  });
  return within;
}

describe("growTree", () => {
  // If this fails: rings cross, or spill out of the trunk or the drawing, at
  // some session length or with some number of pivots.
  it.each([
    [0, 1, 3],
    [1, 1, 1],
    [1, 22, 1],
    [7, 22, 3],
    [22, 22, 1],
    [22, 22, 3],
    [150, 400, 1],
  ])("nests %i rings of %i, pivoting every %i", (count, total, pivotEvery) => {
    for (const seed of ["a", "session", "3f0c"]) {
      const tree = growTree(seed, rounds(count, pivotEvery), RADIUS, total);
      const outlines = [...tree.rings.map((ring) => ring.d), ...tree.future, tree.bark].map(vertices);
      expect(outlines).toHaveLength(total + 1);
      outlines.slice(1).forEach((outer, i) => {
        expect(outlines[i]!.every((point) => inside(point, outer))).toBe(true);
      });
      for (const [x, y] of outlines.at(-1)!) {
        expect(Math.hypot(x + tree.pith.x, y + tree.pith.y)).toBeLessThanOrEqual(RADIUS);
      }
    }
  });

  // If this fails: the ring drawn for the waiting question jumps when its answer lands.
  it("grows the next round exactly on the path promised for it", () => {
    const next = growTree("s", rounds(3), RADIUS, 22).future[0];
    expect(growTree("s", rounds(5, 3).slice(0, 4).map((r, i) => (i === 3 ? { ...r, pivot: false } : r)), RADIUS, 22).rings[3]!.d).toBe(next);
  });

  // If this fails: the tree changes shape on every render, or every session grows the same one.
  it("depends on the seed alone for its shape", () => {
    const tree = growTree("one", rounds(5), RADIUS, 22);
    expect(growTree("one", rounds(5), RADIUS, 22)).toEqual(tree);
    expect(growTree("two", rounds(5), RADIUS, 22).bark).not.toBe(tree.bark);
  });

  // If this fails: pivots are not marked, or ordinary rounds are.
  it("knots exactly the pivot rounds", () => {
    expect(growTree("s", rounds(7), RADIUS, 7).rings.map((ring) => ring.knot !== null)).toEqual(rounds(7).map((r) => r.pivot));
  });

  // If this fails: a bad size silently yields NaN paths instead of failing.
  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects a radius of %s", (radius) => {
    expect(() => growTree("s", rounds(1), radius, 1)).toThrow(RangeError);
  });

  // If this fails: a plan smaller than the session silently drops rings.
  it.each([
    [0, 0],
    [3, 2],
    [1, 2.5],
    [1, Number.NaN],
  ])("rejects %i rounds in a plan for %s", (count, total) => {
    expect(() => growTree("s", rounds(count), RADIUS, total)).toThrow(RangeError);
  });
});
