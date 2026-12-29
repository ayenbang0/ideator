import { describe, expect, it } from "vitest";
import { FORMAT_KINDS, MAX_TEXT, authoredStrings, validateAnswer } from "./formats";
import type { Answer, AnswerFormat, FormatKind } from "./formats";

type Case = { kind: FormatKind; format: AnswerFormat; good: Answer; bad: Answer };

const resolve = () => ["a", "b", "c", "x", "y"];

const CASES: Case[] = [
  {
    kind: "text",
    format: { kind: "text", multiline: true },
    good: { kind: "text", text: "a real answer" },
    bad: { kind: "text", text: "   " },
  },
  {
    kind: "fields",
    format: {
      kind: "fields",
      fields: [
        { id: "name", label: "Name", required: true },
        { id: "note", label: "Note", required: false },
      ],
    },
    good: { kind: "fields", values: { name: "x" } },
    bad: { kind: "fields", values: { note: "only the optional field" } },
  },
  {
    kind: "list",
    format: { kind: "list", sections: [{ id: "items", label: "Items", min: 2 }] },
    good: { kind: "list", sections: { items: ["one", "two"] } },
    bad: { kind: "list", sections: { items: ["one"] } },
  },
  {
    kind: "choice",
    format: { kind: "choice", options: { from: "fixed", options: ["a", "b", "c"] }, min: 1, max: 2, allowCustom: false },
    good: { kind: "choice", selected: ["a"] },
    bad: { kind: "choice", selected: ["not-an-option"] },
  },
  {
    kind: "scale",
    format: {
      kind: "scale",
      min: 1,
      max: 5,
      minLabel: "low",
      maxLabel: "high",
      statements: [{ id: "s1", label: "Statement one" }],
    },
    good: { kind: "scale", values: { s1: 3 } },
    bad: { kind: "scale", values: { s1: 9 } },
  },
  {
    kind: "table",
    format: {
      kind: "table",
      columns: [{ id: "c1", label: "Col", required: true, type: "text" }],
      rows: { from: "fixed", labels: ["r1", "r2"] },
    },
    good: { kind: "table", rows: [{ label: "r1", cells: { c1: "x" } }, { label: "r2", cells: { c1: "y" } }] },
    bad: { kind: "table", rows: [{ label: "r1", cells: { c1: "x" } }] },
  },
  {
    kind: "rank",
    format: { kind: "rank", options: { from: "fixed", options: ["a", "b", "c"] }, top: 2 },
    good: { kind: "rank", order: ["b", "a"] },
    bad: { kind: "rank", order: ["a"] },
  },
  {
    kind: "combine",
    format: {
      kind: "combine",
      decks: [{ id: "d1", label: "Deck", options: { from: "fixed", options: ["x", "y"] } }],
      min: 1,
    },
    good: { kind: "combine", picks: { d1: "x" }, items: ["something combined"] },
    bad: { kind: "combine", picks: {}, items: [] },
  },
  {
    kind: "sketch",
    format: { kind: "sketch", shapes: ["circle"] },
    good: { kind: "sketch", shape: "circle", strokes: [[[0, 0], [5, 5]]], caption: "" },
    bad: { kind: "sketch", shape: "square", strokes: [], caption: "" },
  },
  {
    kind: "photos",
    format: { kind: "photos", min: 1, max: 2 },
    good: { kind: "photos", items: [{ caption: "a cat" }] },
    bad: { kind: "photos", items: [] },
  },
];

// If this fails: a FORMAT_KINDS member has no good/bad validation case here — coverage of the closed set is incomplete.
it("every FORMAT_KINDS member has exactly one validation case", () => {
  expect(CASES.map((c) => c.kind).sort()).toEqual([...FORMAT_KINDS].sort());
});

describe("validateAnswer size limits", () => {
  // If this fails: an over-long answer passes validation, is stored, and then makes the whole session fail schema validation on reload.
  it("rejects a text answer over MAX_TEXT with a readable size problem", () => {
    const format: AnswerFormat = { kind: "text", multiline: true };
    const problems = validateAnswer(format, { kind: "text", text: "x".repeat(MAX_TEXT + 1) }, resolve);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join(" ")).toMatch(/too long/i);
  });

  // If this fails: schema limits on nested strings (a list item) are bypassed the same way.
  it("rejects a list item over MAX_TEXT", () => {
    const format: AnswerFormat = { kind: "list", sections: [{ id: "items", label: "Items", min: 1 }] };
    const problems = validateAnswer(
      format,
      { kind: "list", sections: { items: ["x".repeat(MAX_TEXT + 1)] } },
      resolve,
    );
    expect(problems.join(" ")).toMatch(/too long/i);
  });
});

describe("authoredStrings", () => {
  // If this fails: a pick of a given option can be quoted back as the user's own idea.
  it("choice contributes only its custom text, never the picked options", () => {
    const format: AnswerFormat = {
      kind: "choice",
      options: { from: "fixed", options: ["given-a", "given-b"] },
      min: 1,
      max: 2,
      allowCustom: true,
    };
    expect(authoredStrings({ kind: "choice", selected: ["given-a"], custom: "my own words" }, format)).toEqual([
      "my own words",
    ]);
    expect(authoredStrings({ kind: "choice", selected: ["given-a"] }, format)).toEqual([]);
  });

  // If this fails: rankings and ratings (pure picks) count as authored text and can be quoted.
  it("rank and scale contribute nothing", () => {
    expect(
      authoredStrings(
        { kind: "rank", order: ["given-a"] },
        { kind: "rank", options: { from: "fixed", options: ["given-a"] } },
      ),
    ).toEqual([]);
    expect(
      authoredStrings(
        { kind: "scale", values: { s1: 4 } },
        { kind: "scale", min: 1, max: 5, minLabel: "lo", maxLabel: "hi", statements: [{ id: "s1", label: "S" }] },
      ),
    ).toEqual([]);
  });

  // If this fails: a given-option table cell (choice/scale column) becomes quotable as if the user wrote it.
  it("table contributes only its text columns", () => {
    const format: AnswerFormat = {
      kind: "table",
      columns: [
        { id: "note", label: "Note", required: true, type: "text" },
        { id: "verdict", label: "Verdict", required: true, type: "choice", options: ["given-v"] },
        { id: "score", label: "Score", required: true, type: "scale", min: 1, max: 5 },
      ],
      rows: { from: "open", min: 1 },
    };
    const answer: Answer = {
      kind: "table",
      rows: [{ label: null, cells: { note: "written by me", verdict: "given-v", score: "4" } }],
    };
    expect(authoredStrings(answer, format)).toEqual(["written by me"]);
  });
});

describe("validateAnswer per format kind", () => {
  for (const c of CASES) {
    // If this fails: this kind accepts a bad answer or rejects a good one.
    it(`${c.kind}: accepts a good answer and rejects a bad one`, () => {
      expect(validateAnswer(c.format, c.good, resolve)).toEqual([]);
      expect(validateAnswer(c.format, c.bad, resolve).length).toBeGreaterThan(0);
    });
  }
});
