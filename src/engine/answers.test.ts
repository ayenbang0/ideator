import { describe, expect, it } from "vitest";
import { blankRow, effectiveAnswer, emptyAnswer, takesSuggestions, withSuggestion } from "./answers";
import { FORMAT_KINDS, validateAnswer, type Answer, type AnswerFormat } from "./formats";

const resolve = () => ["Alpha", "Beta", "Gamma"] as const;

const FORMATS: Record<string, AnswerFormat> = {
  text: { kind: "text", multiline: true },
  fields: { kind: "fields", fields: [{ id: "name", label: "Name", required: true }] },
  list: { kind: "list", sections: [{ id: "items", label: "Items", min: 1 }] },
  choice: { kind: "choice", options: { from: "fixed", options: ["Alpha", "Beta"] }, min: 1, max: 2, allowCustom: true },
  scale: { kind: "scale", min: 1, max: 5, minLabel: "Low", maxLabel: "High", statements: [{ id: "s1", label: "Rate it" }] },
  table: {
    kind: "table",
    columns: [{ id: "c1", label: "Col", required: true, type: "text" }],
    rows: { from: "fixed", labels: ["Row A"] },
  },
  rank: { kind: "rank", options: { from: "fixed", options: ["Alpha", "Beta"] } },
  combine: {
    kind: "combine",
    decks: [{ id: "d1", label: "Deck", options: { from: "fixed", options: ["Alpha", "Beta"] } }],
    min: 1,
  },
  sketch: { kind: "sketch", shapes: ["blob"] },
  photos: { kind: "photos", min: 1, max: 3 },
};

describe("effectiveAnswer", () => {
  const fromStep = { from: "step", stepId: "earlier" } as const;
  const table: AnswerFormat = {
    kind: "table",
    columns: [{ id: "c1", label: "Col", required: true, type: "text" }],
    rows: { from: "options", options: fromStep, max: 2 },
  };
  const rank: AnswerFormat = { kind: "rank", options: fromStep };

  // If this fails: a table fed by an earlier step of the same run never gets rows and cannot be submitted.
  it("builds one row per option typed after the card opened, keeping typed cells", () => {
    const answer = effectiveAnswer(
      table,
      { kind: "table", rows: [{ label: "Beta", cells: { c1: "kept" } }, { label: "Gone", cells: { c1: "x" } }] },
      resolve,
    );
    expect(answer).toEqual({
      kind: "table",
      rows: [
        { label: "Alpha", cells: { c1: "" } },
        { label: "Beta", cells: { c1: "kept" } },
      ],
    });
  });

  // If this fails: a ranking the user never reorders is submitted empty or with deleted items.
  it("orders exactly the current options, keeping the user's order first", () => {
    const answer = effectiveAnswer(rank, { kind: "rank", order: ["Gamma", "Gone"] }, resolve);
    expect(answer).toEqual({ kind: "rank", order: ["Gamma", "Alpha", "Beta"] });
  });

  // If this fails: a tick on an item the user has since reworded stays selected, invisible, and blocks submit.
  it("drops selections that are no longer options", () => {
    const format: AnswerFormat = { kind: "choice", options: fromStep, min: 1, max: 3, allowCustom: false };
    const answer = effectiveAnswer(format, { kind: "choice", selected: ["Alpha", "Gone"] }, resolve);
    expect(answer).toEqual({ kind: "choice", selected: ["Alpha"] });
  });
});

describe("takesSuggestions", () => {
  // If this fails: suggestions offered for a non-text format (choice/scale/table/rank/combine/sketch/photos) would be meaningless picks the user cannot edit as words.
  it("is true only for text, fields and list formats", () => {
    for (const kind of FORMAT_KINDS) {
      expect(takesSuggestions(FORMATS[kind]!), kind).toBe(kind === "text" || kind === "fields" || kind === "list");
    }
  });
});

describe("withSuggestion", () => {
  // If this fails: taking a text suggestion must append it after typed words, never replace what the user typed.
  it("text: fills a blank, appends after typed words", () => {
    expect(withSuggestion({ kind: "text", text: "" }, "paper kite")).toEqual({ kind: "text", text: "paper kite" });
    expect(withSuggestion({ kind: "text", text: "solar " }, "paper kite")).toEqual({ kind: "text", text: "solar paper kite" });
  });

  // If this fails: a fields suggestion must land in the first blank field, leaving typed fields untouched.
  it("fields: goes into the first blank field, never replacing typed words", () => {
    const answer = { kind: "fields", values: { a: "typed", b: "", c: "" } } as const;
    expect(withSuggestion(answer, "hint")).toEqual({ kind: "fields", values: { a: "typed", b: "hint", c: "" } });
  });

  // If this fails: with no blank field the suggestion must append to the first field rather than overwrite a typed value.
  it("fields: appends to the first field when none is blank", () => {
    expect(withSuggestion({ kind: "fields", values: { a: "typed", b: "also typed" } }, "hint")).toEqual({
      kind: "fields",
      values: { a: "typed hint", b: "also typed" },
    });
  });

  // If this fails: a list suggestion must fill the first blank item, and append a new item when none is blank, preserving typed items.
  it("list: fills the first blank item, else appends, preserving typed items", () => {
    expect(withSuggestion({ kind: "list", sections: { s: ["typed", "", ""] } }, "hint")).toEqual({
      kind: "list",
      sections: { s: ["typed", "hint", ""] },
    });
    expect(withSuggestion({ kind: "list", sections: { s: ["typed", "also"] } }, "hint")).toEqual({
      kind: "list",
      sections: { s: ["typed", "also", "hint"] },
    });
  });

  // If this fails: taking a suggestion into a choice/scale/table/rank/combine/sketch/photos answer would corrupt a non-words answer.
  it("throws for answer kinds that take no suggestion", () => {
    const answers: Answer[] = [
      { kind: "choice", selected: [] },
      { kind: "scale", values: {} },
      { kind: "table", rows: [] },
      { kind: "rank", order: [] },
      { kind: "combine", picks: {}, items: [""] },
      { kind: "sketch", shape: "blob", strokes: [], caption: "" },
      { kind: "photos", items: [] },
    ];
    for (const answer of answers) {
      expect(() => withSuggestion(answer, "hint"), answer.kind).toThrow(/takes no suggestion/);
    }
  });
});

describe("emptyAnswer", () => {
  // If this fails: a format's blank answer has the wrong kind and validation/submit breaks for that format.
  it("covers every format kind with a matching-kind answer", () => {
    for (const kind of FORMAT_KINDS) {
      const format = FORMATS[kind]!;
      const answer = emptyAnswer(format);
      expect(answer.kind, kind).toBe(kind);
      // Blank answers must be well-formed enough that validateAnswer reports
      // problems instead of throwing on a kind mismatch.
      expect(() => validateAnswer(format, answer, resolve)).not.toThrow();
    }
  });

  // If this fails: a ranking starts pre-filled from a resolver the blank does
  // not have, so the first render shows options the user never confirmed.
  it("starts rank empty; effectiveAnswer fills it from the resolver", () => {
    const format = FORMATS.rank!;
    expect(emptyAnswer(format)).toEqual({ kind: "rank", order: [] });
    expect(effectiveAnswer(format, emptyAnswer(format), resolve)).toEqual({
      kind: "rank",
      order: ["Alpha", "Beta", "Gamma"],
    });
  });

  // If this fails: option-fed tables start with a labelled row for an option
  // nobody typed yet, stranding a phantom row in the submitted answer.
  it("starts an option-fed table with one unlabelled blank row", () => {
    const format: AnswerFormat = {
      kind: "table",
      columns: [{ id: "c1", label: "Col", required: true, type: "text" }],
      rows: { from: "options", options: { from: "step", stepId: "earlier" }, max: 2 },
    };
    expect(emptyAnswer(format)).toEqual({ kind: "table", rows: [{ label: null, cells: { c1: "" } }] });
    expect(effectiveAnswer(format, emptyAnswer(format), resolve)).toEqual({
      kind: "table",
      rows: [
        { label: "Alpha", cells: { c1: "" } },
        { label: "Beta", cells: { c1: "" } },
      ],
    });
  });

  // If this fails: a fixed-label table loses its row labels and rows merge in the UI.
  it("labels fixed table rows from the format and blanks every column", () => {
    const format = FORMATS.table!;
    if (format.kind !== "table") throw new Error("fixture drift");
    expect(blankRow(format, "Row A")).toEqual({ label: "Row A", cells: { c1: "" } });
    expect(emptyAnswer(format)).toEqual({ kind: "table", rows: [{ label: "Row A", cells: { c1: "" } }] });
  });
});
