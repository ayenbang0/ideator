/**
 * Catalog builders: the one way stage files declare steps and formats, so a
 * step's shape is written once here instead of as a raw literal per file.
 * Every builder omits optional keys it was not given, keeping stored catalog
 * data free of `undefined` members.
 */
import type { AnswerFormat, Column, NamedField, OptionSource, TableRows } from "../formats";
import type { Step } from "../method";

/** Options a step may carry besides its format. */
export type StepOptions = { help?: string };

/**
 * One catalog step.
 *
 * @postcondition `help` is present exactly when `options.help` was given.
 */
export function step(id: string, prompt: string, format: AnswerFormat, options: StepOptions = {}): Step {
  return options.help === undefined ? { id, prompt, format } : { id, prompt, help: options.help, format };
}

/** The `fixed` option source carrying `options` verbatim. */
export function fixed(options: readonly string[]): OptionSource {
  return { from: "fixed", options };
}

/** The `step` option source naming an earlier step of the same method. */
export function fromStep(stepId: string): OptionSource {
  return { from: "step", stepId };
}

/** A text format (multiline and/or timed when the options say so). */
export function text(options: { multiline?: boolean; timerSeconds?: number } = {}): AnswerFormat {
  return {
    kind: "text",
    multiline: options.multiline ?? true,
    ...(options.timerSeconds !== undefined ? { timerSeconds: options.timerSeconds } : {}),
  };
}

/** A sectioned list format (timed when `options.timerSeconds` is set). */
export function list(
  sections: readonly (NamedField & { min: number })[],
  options: { timerSeconds?: number } = {},
): AnswerFormat {
  return {
    kind: "list",
    sections,
    ...(options.timerSeconds !== undefined ? { timerSeconds: options.timerSeconds } : {}),
  };
}

/** A named-fields format. */
export function fields(fieldList: readonly (NamedField & { required: boolean })[]): AnswerFormat {
  return { kind: "fields", fields: fieldList };
}

/** A choice format over `options`, picking between `min` and `max` (plus custom text when allowed). */
export function choice(
  options: OptionSource,
  min: number,
  max: number,
  allowCustom: boolean,
): AnswerFormat {
  return { kind: "choice", options, min, max, allowCustom };
}

/** A ranking format over `options`, with only the first `top` positions mattering when set. */
export function rank(options: OptionSource, top?: number): AnswerFormat {
  return top === undefined ? { kind: "rank", options } : { kind: "rank", options, top };
}

/** A table format with `columns` and the given row source. */
export function table(columns: readonly Column[], rows: TableRows): AnswerFormat {
  return { kind: "table", columns, rows };
}

/** A scale format rating `statements` between `min` and `max` (1–7 by default). */
export function scale(
  statements: readonly NamedField[],
  minLabel: string,
  maxLabel: string,
  min = 1,
  max = 7,
): AnswerFormat {
  return { kind: "scale", min, max, minLabel, maxLabel, statements };
}

/** A combine format drawing one card per deck, then listing at least `min` suggestions. */
export function combine(
  decks: readonly (NamedField & { options: OptionSource })[],
  min: number,
  options: { timerSeconds?: number } = {},
): AnswerFormat {
  return {
    kind: "combine",
    decks,
    min,
    ...(options.timerSeconds !== undefined ? { timerSeconds: options.timerSeconds } : {}),
  };
}

/** A sketch format starting from one of `shapes`. */
export function sketch(shapes: readonly string[]): AnswerFormat {
  return { kind: "sketch", shapes };
}

/** A photos format with between `min` and `max` captioned photos. */
export function photos(min: number, max: number): AnswerFormat {
  return { kind: "photos", min, max };
}
