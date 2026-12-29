/**
 * Answer formats: the closed set of ways a question can be answered, the
 * matching answer values, and their validation. Every question the app asks is
 * one of these; adding a member breaks every exhaustive switch until handled.
 */
import { z } from "zod";

/** Where the choices of a choice/rank/combine/table-row step come from. */
export type OptionSource =
  | { from: "fixed"; options: readonly string[] }
  /** Strings the user typed in an earlier step of the same method. */
  | { from: "step"; stepId: string }
  /** Strings the user typed in the latest earlier round of another method. */
  | { from: "round"; methodId: string; stepId: string }
  /** The user's captured idea quotes. */
  | { from: "ideas" };

export type NamedField = { id: string; label: string };

export type Column = NamedField & { required: boolean } & (
    | { type: "text"; multiline?: boolean }
    | { type: "choice"; options: readonly string[] }
    | { type: "scale"; min: number; max: number }
  );

export type TableRows =
  | { from: "fixed"; labels: readonly string[] }
  | { from: "open"; min: number }
  | { from: "options"; options: OptionSource; max: number };

export type AnswerFormat =
  | { kind: "text"; multiline: boolean; timerSeconds?: number }
  | { kind: "fields"; fields: readonly (NamedField & { required: boolean })[] }
  | { kind: "list"; sections: readonly (NamedField & { min: number })[]; timerSeconds?: number }
  | { kind: "choice"; options: OptionSource; min: number; max: number; allowCustom: boolean }
  | {
      kind: "scale";
      min: number;
      max: number;
      minLabel: string;
      maxLabel: string;
      statements: readonly NamedField[];
    }
  | { kind: "table"; columns: readonly Column[]; rows: TableRows }
  /** Order the options; only the first `top` positions matter when set. */
  | { kind: "rank"; options: OptionSource; top?: number }
  /** Draw one card per deck (or randomise), then list what the combination suggests. */
  | { kind: "combine"; decks: readonly (NamedField & { options: OptionSource })[]; min: number; timerSeconds?: number }
  | { kind: "sketch"; shapes: readonly string[] }
  | { kind: "photos"; min: number; max: number };

export type FormatKind = AnswerFormat["kind"];

export const FORMAT_KINDS = [
  "text",
  "fields",
  "list",
  "choice",
  "scale",
  "table",
  "rank",
  "combine",
  "sketch",
  "photos",
] as const satisfies readonly FormatKind[];

/** Longest single string a user may submit. */
export const MAX_TEXT = 8_000;
/** Longest list / table / photo collection a user may submit. */
export const MAX_ITEMS = 600;
/** Most idea quotes a session holds; a rank over captured ideas orders all of them. */
export const MAX_IDEAS = 2_000;
/** Longest downscaled photo, as a data URL. */
export const MAX_IMAGE_CHARS = 400_000;

const text = z.string().max(MAX_TEXT);
const stringRecord = z.record(z.string(), text);
const point = z.tuple([z.number(), z.number()]);

export const AnswerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text }),
  z.object({ kind: z.literal("fields"), values: stringRecord }),
  z.object({ kind: z.literal("list"), sections: z.record(z.string(), z.array(text).max(MAX_ITEMS)) }),
  z.object({ kind: z.literal("choice"), selected: z.array(text).max(MAX_ITEMS), custom: text.optional() }),
  z.object({ kind: z.literal("scale"), values: z.record(z.string(), z.number()) }),
  z.object({
    kind: z.literal("table"),
    rows: z.array(z.object({ label: text.nullable(), cells: stringRecord })).max(MAX_ITEMS),
  }),
  z.object({ kind: z.literal("rank"), order: z.array(text).max(MAX_IDEAS) }),
  z.object({ kind: z.literal("combine"), picks: stringRecord, items: z.array(text).max(MAX_ITEMS) }),
  z.object({
    kind: z.literal("sketch"),
    shape: text,
    /** Polylines in a 0..100 square. */
    strokes: z.array(z.array(point).max(2_000)).max(300),
    caption: text,
  }),
  z.object({
    kind: z.literal("photos"),
    items: z
      .array(
        z.object({
          caption: text,
          /** JPEG/PNG/WebP data URL; absent when the user only described the photo. */
          image: z
            .string()
            .max(MAX_IMAGE_CHARS)
            .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
            .optional(),
        }),
      )
      .max(MAX_ITEMS),
  }),
]);

export type Answer = z.infer<typeof AnswerSchema>;
export type OptionResolver = (source: OptionSource) => readonly string[];

/** True when `value` is present and holds non-whitespace text. */
const filled = (value: string | undefined): boolean => value !== undefined && value.trim() !== "";

/**
 * Every string the user wrote or picked in `answer`, trimmed, blanks removed.
 * Used for option sources and the productivity floor's word count.
 *
 * @postcondition the result contains no blank or untrimmed string.
 */
export function answerStrings(answer: Answer): string[] {
  const out: string[] = [];
  const add = (value: string | undefined) => {
    if (filled(value)) out.push(value!.trim());
  };
  switch (answer.kind) {
    case "text":
      add(answer.text);
      break;
    case "fields":
      Object.values(answer.values).forEach(add);
      break;
    case "list":
      Object.values(answer.sections).forEach((items) => items.forEach(add));
      break;
    case "choice":
      answer.selected.forEach(add);
      add(answer.custom);
      break;
    case "scale":
      break;
    case "table":
      answer.rows.forEach((row) => Object.values(row.cells).forEach(add));
      break;
    case "rank":
      answer.order.forEach(add);
      break;
    case "combine":
      answer.items.forEach(add);
      break;
    case "sketch":
      add(answer.caption);
      break;
    case "photos":
      answer.items.forEach((item) => add(item.caption));
      break;
  }
  return out;
}

/**
 * The strings in `answer` that the user authored, trimmed, blanks removed.
 * Picks of given options are excluded: a `choice` contributes only its custom
 * text, `rank` and `scale` contribute nothing, and a `table` contributes only
 * its text columns (choice/scale cells are picks, not writing). This is the
 * only text an idea quote may be taken from, and what the productivity rules
 * judge as the user's own words.
 *
 * @precondition `answer.kind === format.kind` for the table text-column rule;
 *   other kinds are read from the answer itself, so a mismatched pair still
 *   yields the answer's authored kinds (a table without its format yields all cells).
 * @postcondition the result contains no blank or untrimmed string.
 */
export function authoredStrings(answer: Answer, format: AnswerFormat): string[] {
  const out: string[] = [];
  const add = (value: string | undefined) => {
    if (filled(value)) out.push(value!.trim());
  };
  switch (answer.kind) {
    case "text":
      add(answer.text);
      break;
    case "fields":
      Object.values(answer.values).forEach(add);
      break;
    case "list":
      Object.values(answer.sections).forEach((items) => items.forEach(add));
      break;
    case "choice":
      add(answer.custom);
      break;
    case "scale":
      break;
    case "table": {
      const textColumns = format.kind === "table"
        ? new Set(format.columns.filter((c) => c.type === "text").map((c) => c.id))
        : null;
      for (const row of answer.rows) {
        for (const [columnId, value] of Object.entries(row.cells)) {
          if (textColumns === null || textColumns.has(columnId)) add(value);
        }
      }
      break;
    }
    case "rank":
      break;
    case "combine":
      answer.items.forEach(add);
      break;
    case "sketch":
      add(answer.caption);
      break;
    case "photos":
      answer.items.forEach((item) => add(item.caption));
      break;
  }
  return out;
}

/**
 * One readable problem for a failed `AnswerSchema` parse, or the schema's own
 * message when the failure is not a size limit.
 */
function schemaProblem(issue: z.core.$ZodIssue): string {
  if (issue.code === "too_big") return "Answer is too long.";
  if (issue.code === "too_small") return "Answer is too short.";
  return issue.message;
}

/**
 * Check `answer` against `format`.
 *
 * Runs `AnswerSchema` first, so an answer that could never be stored in a
 * session (over a size limit) is reported here instead of being saved and
 * then failing session validation. Per-kind rules run only after that.
 *
 * @returns human-readable problems; empty exactly when the answer is acceptable.
 * @precondition `resolve` returns the options every OptionSource in `format` refers to.
 */
export function validateAnswer(format: AnswerFormat, answer: Answer, resolve: OptionResolver): string[] {
  const parsed = AnswerSchema.safeParse(answer);
  if (!parsed.success) return parsed.error.issues.map(schemaProblem);
  if (format.kind !== answer.kind) return [`Expected a ${format.kind} answer.`];
  switch (format.kind) {
    case "text":
      return answer.kind === "text" ? VALIDATORS.text(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "fields":
      return answer.kind === "fields" ? VALIDATORS.fields(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "list":
      return answer.kind === "list" ? VALIDATORS.list(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "choice":
      return answer.kind === "choice" ? VALIDATORS.choice(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "scale":
      return answer.kind === "scale" ? VALIDATORS.scale(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "table":
      return answer.kind === "table" ? VALIDATORS.table(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "rank":
      return answer.kind === "rank" ? VALIDATORS.rank(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "combine":
      return answer.kind === "combine" ? VALIDATORS.combine(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "sketch":
      return answer.kind === "sketch" ? VALIDATORS.sketch(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
    case "photos":
      return answer.kind === "photos" ? VALIDATORS.photos(format, answer, resolve) : [`Expected a ${format.kind} answer.`];
  }
}

/** The validator for one format kind: its format and answer extracts, plus the resolver. */
type Validator<K extends FormatKind> = (
  format: Extract<AnswerFormat, { kind: K }>,
  answer: Extract<Answer, { kind: K }>,
  resolve: OptionResolver,
) => string[];

/**
 * Per-kind answer rules, keyed by format kind so adding a kind breaks this map.
 * Size limits are not repeated here; `validateAnswer` enforces `AnswerSchema` first.
 */
const VALIDATORS: { [K in FormatKind]: Validator<K> } = {
  text: (_format, answer) => (filled(answer.text) ? [] : ["Write an answer."]),
  fields: (format, answer) => {
    const missing = format.fields.filter((f) => f.required && !filled(answer.values[f.id]));
    if (missing.length > 0) return missing.map((f) => `Fill in “${f.label}”.`);
    return Object.values(answer.values).some(filled) ? [] : ["Fill in at least one field."];
  },
  list: (format, answer) =>
    format.sections.flatMap((section) => {
      const count = (answer.sections[section.id] ?? []).filter(filled).length;
      return count >= section.min ? [] : [`“${section.label}” needs ${section.min} or more items (${count} so far).`];
    }),
  choice: (format, answer, resolve) => {
    const options = resolve(format.options);
    if (answer.selected.some((s) => !options.includes(s))) return ["Pick from the listed options."];
    if (new Set(answer.selected).size !== answer.selected.length) return ["Each option can be picked once."];
    if (filled(answer.custom) && !format.allowCustom) return ["This question has no custom answer."];
    const count = answer.selected.length + (filled(answer.custom) ? 1 : 0);
    if (count < format.min) return [`Pick at least ${format.min}.`];
    return count > format.max ? [`Pick at most ${format.max}.`] : [];
  },
  scale: (format, answer) =>
    format.statements.flatMap((s) => {
      const v = answer.values[s.id];
      return v !== undefined && Number.isInteger(v) && v >= format.min && v <= format.max
        ? []
        : [`Rate “${s.label}”.`];
    }),
  table: (format, answer, resolve) => validateTable(format, answer.rows, resolve),
  rank: (format, answer, resolve) => {
    const options = resolve(format.options);
    const needed = Math.min(format.top ?? options.length, options.length);
    const valid = answer.order.every((o) => options.includes(o)) && new Set(answer.order).size === answer.order.length;
    return valid && answer.order.length >= needed ? [] : [`Put ${needed} items in order.`];
  },
  combine: (format, answer, resolve) => {
    const errors = format.decks.flatMap((deck) =>
      resolve(deck.options).includes(answer.picks[deck.id] ?? "") ? [] : [`Draw a card for “${deck.label}”.`],
    );
    const count = answer.items.filter(filled).length;
    if (count < format.min) errors.push(`Write ${format.min} or more ideas (${count} so far).`);
    return errors;
  },
  sketch: (format, answer) => {
    if (!format.shapes.includes(answer.shape)) return ["Pick a starting shape."];
    return answer.strokes.length > 0 || filled(answer.caption) ? [] : ["Draw something or describe it."];
  },
  photos: (format, answer) => {
    if (answer.items.length > format.max) return [`Use at most ${format.max} photos.`];
    const count = answer.items.filter((item) => filled(item.caption)).length;
    return count >= format.min ? [] : [`Caption ${format.min} or more photos (${count} so far).`];
  },
};

/**
 * Check table `rows` against `format`; shared by the table validator.
 *
 * @returns human-readable problems; empty exactly when every required row is complete.
 */
function validateTable(
  format: Extract<AnswerFormat, { kind: "table" }>,
  rows: Extract<Answer, { kind: "table" }>["rows"],
  resolve: OptionResolver,
): string[] {
  const required = format.columns.filter((c) => c.required);
  const complete = (row: (typeof rows)[number]) => required.every((c) => filled(row.cells[c.id]));

  for (const row of rows) {
    for (const column of format.columns) {
      const value = row.cells[column.id];
      if (!filled(value)) continue;
      if (column.type === "choice" && !column.options.includes(value!)) return [`“${column.label}” has an unknown value.`];
      if (column.type === "scale") {
        const n = Number(value);
        if (!Number.isInteger(n) || n < column.min || n > column.max) return [`“${column.label}” is out of range.`];
      }
    }
  }

  if (format.rows.from === "open") {
    const done = rows.filter(complete).length;
    return done >= format.rows.min ? [] : [`Complete ${format.rows.min} or more rows (${done} so far).`];
  }
  const labels =
    format.rows.from === "fixed" ? format.rows.labels : resolve(format.rows.options).slice(0, format.rows.max);
  if (rows.some((row) => row.label === null || !labels.includes(row.label))) return ["The table has an unknown row."];
  const byLabel = new Map(rows.map((row) => [row.label, row]));
  const incomplete = labels.filter((label) => !byLabel.has(label) || !complete(byLabel.get(label)!));
  return incomplete.length === 0 ? [] : [`Complete every row (${incomplete.length} left).`];
}
