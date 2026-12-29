/**
 * Answer values for a format, without any option resolution: the blank
 * answer for a format, one blank table row, an answer brought up to date
 * with the options a resolver currently yields, and a suggestion taken up.
 */
import type { Answer, AnswerFormat, OptionResolver } from "./formats";

type TableFormat = Extract<AnswerFormat, { kind: "table" }>;

/** Formats whose answer is typed words, so a suggested answer can fill them. */
const TAKES_SUGGESTIONS: Record<AnswerFormat["kind"], boolean> = {
  text: true,
  fields: true,
  list: true,
  choice: false,
  scale: false,
  table: false,
  rank: false,
  combine: false,
  sketch: false,
  photos: false,
};

/** Whether a suggested answer can be offered for `format`. */
export function takesSuggestions(format: AnswerFormat): boolean {
  return TAKES_SUGGESTIONS[format.kind];
}

/**
 * `answer` with `suggestion` taken up for the user to edit: added after any
 * typed text, or put in the first blank field or list item (else a new item).
 * Typed words are never replaced.
 *
 * @throws Error when the answer's kind takes no suggestion.
 */
export function withSuggestion(answer: Answer, suggestion: string): Answer {
  const added = (typed: string) => (typed.trim() === "" ? suggestion : `${typed.trimEnd()} ${suggestion}`);
  switch (answer.kind) {
    case "text":
      return { kind: "text", text: added(answer.text) };
    case "fields": {
      const ids = Object.keys(answer.values);
      const target = ids.find((id) => answer.values[id]?.trim() === "") ?? ids[0];
      if (target === undefined) throw new Error("The answer has no field to fill.");
      return { kind: "fields", values: { ...answer.values, [target]: added(answer.values[target] ?? "") } };
    }
    case "list": {
      // A question shows one section of a list.
      const [sectionId] = Object.keys(answer.sections);
      if (sectionId === undefined) throw new Error("The answer has no list to fill.");
      const items = answer.sections[sectionId] ?? [];
      const blank = items.findIndex((item) => item.trim() === "");
      const filled = blank === -1 ? [...items, suggestion] : items.map((item, i) => (i === blank ? suggestion : item));
      return { kind: "list", sections: { ...answer.sections, [sectionId]: filled } };
    }
    default:
      throw new Error(`A ${answer.kind} answer takes no suggestion.`);
  }
}

/**
 * One blank table row for `format`, labelled `label` (null for open rows).
 * @postcondition every column id of `format` is present with an empty cell.
 */
export function blankRow(
  format: TableFormat,
  label: string | null,
): Extract<Answer, { kind: "table" }>["rows"][number] {
  return { label, cells: Object.fromEntries(format.columns.map((c) => [c.id, ""])) };
}

/**
 * The well-formed blank answer for `format` (kind always matches the format).
 *
 * Resolver-free on purpose: formats whose rows/options come from a resolver
 * (rank, option-fed tables) start empty and are filled by `effectiveAnswer`
 * once a resolver exists; `choice`/`scale`/`combine` blanks need no options.
 *
 * @postcondition `answer.kind === format.kind`, and `validateAnswer` reports
 *   problems for it instead of throwing on a kind mismatch.
 */
export function emptyAnswer(format: AnswerFormat): Answer {
  switch (format.kind) {
    case "text":
      return { kind: "text", text: "" };
    case "fields":
      return { kind: "fields", values: Object.fromEntries(format.fields.map((f) => [f.id, ""])) };
    case "list":
      return { kind: "list", sections: Object.fromEntries(format.sections.map((s) => [s.id, [""]])) };
    case "choice":
      return { kind: "choice", selected: [] };
    case "scale":
      return { kind: "scale", values: {} };
    case "table":
      return {
        kind: "table",
        rows:
          format.rows.from === "fixed"
            ? format.rows.labels.map((label) => blankRow(format, label))
            : [blankRow(format, null)],
      };
    case "rank":
      return { kind: "rank", order: [] };
    case "combine":
      return { kind: "combine", picks: {}, items: [""] };
    case "sketch":
      return { kind: "sketch", shape: format.shapes[0] ?? "", strokes: [], caption: "" };
    case "photos":
      return { kind: "photos", items: [] };
  }
}

/**
 * `answer` brought up to date with the options `resolve` yields now. Options can
 * come from an earlier step of the same card, so they change while the user
 * types. Use the result both to render and to submit.
 *
 * Postconditions: `rank` orders exactly the current options (earlier order
 * kept, new ones appended); a `table` with option rows has exactly one row per
 * current option (typed cells kept); `choice` selects only current options.
 * Every other kind is returned unchanged.
 */
export function effectiveAnswer(format: AnswerFormat, answer: Answer, resolve: OptionResolver): Answer {
  if (format.kind === "rank" && answer.kind === "rank") {
    const options = resolve(format.options);
    const kept = answer.order.filter((item) => options.includes(item));
    return { kind: "rank", order: [...kept, ...options.filter((option) => !kept.includes(option))] };
  }
  if (format.kind === "table" && format.rows.from === "options" && answer.kind === "table") {
    const byLabel = new Map(answer.rows.map((row) => [row.label, row]));
    const labels = resolve(format.rows.options).slice(0, format.rows.max);
    return {
      kind: "table",
      rows: labels.map((label) => byLabel.get(label) ?? blankRow(format, label)),
    };
  }
  if (format.kind === "choice" && answer.kind === "choice") {
    const options = resolve(format.options);
    return { ...answer, selected: answer.selected.filter((item) => options.includes(item)) };
  }
  return answer;
}
