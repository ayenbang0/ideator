import { describe, expect, it } from "vitest";
import type { Pivot, Session } from "@/engine/session";
import { visiblePivot } from "./PivotNotice";

const pivot = (afterRoundId: string): Pivot => ({
  afterRoundId,
  trigger: "stuck-streak",
  reason: "because",
  fromMethodId: "a-method",
  toMethodId: "b-method",
});

const session = (over: Partial<Session>): Session => ({
  version: 2,
  id: "s1",
  prompt: "p",
  createdAt: "2026-01-01T00:00:00.000Z",
  stage: "survey",
  history: [],
  pending: null,
  ideas: [],
  pivots: [],
  ...over,
});

/** A minimal answered round with id `id` (only the id matters to visiblePivot). */
function round(id: string): Session["history"][number] {
  return {
    id,
    methodId: "a-method",
    questionId: "a-question",
    stage: "survey",
    question: "A question?",
    suggestions: [],
    askedAt: "2026-01-01T00:00:00.000Z",
    answers: {},
    skipped: false,
    assessment: null,
  };
}

describe("visiblePivot", () => {
  // If this fails: a pivot from rounds ago resurfaces under every later
  // question, nagging about a direction change that is long past.
  it("shows nothing when the only pivot is after an older round", () => {
    const s = session({ history: [round("r1"), round("r2")], pivots: [pivot("r1")] });
    expect(visiblePivot(s)).toBeNull();
  });

  // If this fails: the fresh pivot notice never appears after the stuck
  // streak that triggered it, so the user is not told why the angle changed.
  it("shows the pivot recorded after the last round", () => {
    const fresh = pivot("r2");
    const s = session({ history: [round("r1"), round("r2")], pivots: [pivot("r1"), fresh] });
    expect(visiblePivot(s)).toBe(fresh);
  });

  // If this fails: a session with no answered rounds crashes or invents a
  // pivot (e.g. right after intake returns the first question).
  it("shows nothing before any round is answered", () => {
    expect(visiblePivot(session({ pivots: [pivot("r1")] }))).toBeNull();
    expect(visiblePivot(session({ history: [round("r1")] }))).toBeNull();
  });
});
