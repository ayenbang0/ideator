import { describe, expect, it } from "vitest";
import type { Answer, AnswerFormat } from "./formats";
import { describeAnswer } from "./describe-answer";

const ALL: [string, Answer, AnswerFormat][] = [
  [
    "text",
    { kind: "text", text: "  " },
    { kind: "text", multiline: true },
  ],
  [
    "fields",
    { kind: "fields", values: { name: "Ada", note: "" } },
    {
      kind: "fields",
      fields: [
        { id: "name", label: "Your name", required: true },
        { id: "note", label: "Note", required: false },
      ],
    },
  ],
  [
    "list",
    { kind: "list", sections: { good: ["one", " ", "two"], bad: [] } },
    {
      kind: "list",
      sections: [
        { id: "good", label: "Keep", min: 1 },
        { id: "bad", label: "Drop", min: 1 },
      ],
    },
  ],
  [
    "choice",
    { kind: "choice", selected: ["Alpha"], custom: "Mine" },
    { kind: "choice", options: { from: "fixed", options: ["Alpha", "Beta"] }, min: 1, max: 2, allowCustom: true },
  ],
  [
    "scale",
    { kind: "scale", values: { s1: 4 } },
    {
      kind: "scale",
      min: 1,
      max: 5,
      minLabel: "Low",
      maxLabel: "High",
      statements: [{ id: "s1", label: "How bold?" }],
    },
  ],
  [
    "table",
    {
      kind: "table",
      rows: [
        { label: "Row A", cells: { c1: "x", c2: "" } },
        { label: null, cells: { c1: "", c2: "y" } },
      ],
    },
    {
      kind: "table",
      columns: [
        { id: "c1", label: "First", required: true, type: "text" },
        { id: "c2", label: "Second", required: false, type: "text" },
      ],
      rows: { from: "open", min: 1 },
    },
  ],
  [
    "rank",
    { kind: "rank", order: ["Beta", "Alpha"] },
    { kind: "rank", options: { from: "fixed", options: ["Alpha", "Beta"] }, top: 1 },
  ],
  [
    "combine",
    { kind: "combine", picks: { d1: "Card 7" }, items: ["Idea one", ""] },
    {
      kind: "combine",
      decks: [{ id: "d1", label: "Surprise deck", options: { from: "fixed", options: ["Card 7"] } }],
      min: 1,
    },
  ],
  [
    "sketch",
    { kind: "sketch", shape: "blob", strokes: [[[1, 2], [3, 4]]], caption: "Rough wheel" },
    { kind: "sketch", shapes: ["blob"] },
  ],
  [
    "photos",
    {
      kind: "photos",
      items: [{ caption: "Hub", image: "data:image/png;base64,AAAA" }, { caption: "Described only" }],
    },
    { kind: "photos", min: 1, max: 3 },
  ],
];

describe("describeAnswer", () => {
  // If this fails: history or the PDF prints an internal id, or drops a kind
  // the user answered, because label lookup moved out of this one place.
  it("describes every answer kind with labels from its format", () => {
    const byKind = new Map(ALL.map(([name, answer, format]) => [name, describeAnswer(answer, format)]));
    expect(byKind.get("text")).toEqual([]);
    expect(byKind.get("fields")).toEqual([{ kind: "text", label: "Your name", text: "Ada" }]);
    expect(byKind.get("list")).toEqual([
      { kind: "items", label: "Keep", items: ["one", "two"], ordered: false, top: null },
    ]);
    expect(byKind.get("choice")).toEqual([
      { kind: "items", label: null, items: ["Alpha", "Mine"], ordered: false, top: null },
    ]);
    expect(byKind.get("scale")).toEqual([
      { kind: "rating", label: "How bold?", value: 4, min: 1, max: 5, minLabel: "Low", maxLabel: "High" },
    ]);
    expect(byKind.get("table")).toEqual([
      {
        kind: "table",
        columns: ["First", "Second"],
        rows: [
          { label: "Row A", cells: ["x", ""] },
          { label: null, cells: ["", "y"] },
        ],
      },
    ]);
    expect(byKind.get("rank")).toEqual([
      { kind: "items", label: null, items: ["Beta", "Alpha"], ordered: true, top: 1 },
    ]);
    expect(byKind.get("combine")).toEqual([
      { kind: "text", label: "Surprise deck", text: "Card 7" },
      {
        kind: "items",
        label: "What this combination suggests",
        items: ["Idea one"],
        ordered: false,
        top: null,
      },
    ]);
    expect(byKind.get("sketch")).toEqual([
      { kind: "sketch", shape: "blob", strokes: [[[1, 2], [3, 4]]], caption: "Rough wheel" },
    ]);
    expect(byKind.get("photos")).toEqual([
      { kind: "photo", label: "Photo 1", caption: "Hub", image: "data:image/png;base64,AAAA" },
      { kind: "photo", label: "Photo 2", caption: "Described only" },
    ]);
  });

  // If this fails: a blank or skipped answer renders as an empty section in
  // history/PDF instead of the single "(no answer)" the drawers show for [].
  it("returns no blocks for answers holding nothing", () => {
    expect(describeAnswer({ kind: "text", text: " " })).toEqual([]);
    expect(describeAnswer({ kind: "fields", values: { name: "" } })).toEqual([]);
    expect(describeAnswer({ kind: "list", sections: { s: [""] } })).toEqual([]);
    expect(describeAnswer({ kind: "choice", selected: [] })).toEqual([]);
    expect(describeAnswer({ kind: "scale", values: {} })).toEqual([]);
    expect(describeAnswer({ kind: "table", rows: [{ label: null, cells: { c1: "" } }] })).toEqual([]);
    expect(describeAnswer({ kind: "rank", order: [] })).toEqual([]);
    expect(describeAnswer({ kind: "combine", picks: {}, items: [""] })).toEqual([]);
    expect(describeAnswer({ kind: "sketch", shape: "", strokes: [], caption: " " })).toEqual([]);
    expect(describeAnswer({ kind: "photos", items: [] })).toEqual([]);
  });

  // If this fails: an answer whose format is unknown (or of another kind)
  // crashes the history/PDF instead of falling back to its own ids/labels.
  it("falls back to ids when the format is absent or mismatched", () => {
    expect(describeAnswer({ kind: "fields", values: { secret_id: "v" } })).toEqual([
      { kind: "text", label: "secret_id", text: "v" },
    ]);
    expect(
      describeAnswer({ kind: "fields", values: { secret_id: "v" } }, { kind: "text", multiline: false }),
    ).toEqual([{ kind: "text", label: "secret_id", text: "v" }]);
    expect(describeAnswer({ kind: "scale", values: { s9: 3 } })).toEqual([
      { kind: "rating", label: "s9", value: 3, min: null, max: null, minLabel: null, maxLabel: null },
    ]);
  });
});
