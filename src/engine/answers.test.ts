import { describe, expect, it } from "vitest";
import { blankRow, effectiveAnswer, emptyAnswer } from "./answers";
import { FORMAT_KINDS, validateAnswer, type AnswerFormat } from "./formats";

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

  // If this fails: a table fed by an earlier step of the same card never gets rows and cannot be submitted.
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
