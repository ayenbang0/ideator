/**
 * Answer values for a format, without any option resolution: the blank
 * answer for a format, one blank table row, and an answer brought up to
 * date with the options a resolver currently yields.
 */
import type { Answer, AnswerFormat, OptionResolver } from "./formats";

type TableFormat = Extract<AnswerFormat, { kind: "table" }>;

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
