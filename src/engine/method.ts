/**
 * A method is one exercise or technique from "How Great Ideas Happen",
 * expressed as the questions the agent asks to run it. Method text is
 * paraphrased; the book's wording is never shipped.
 */
import type { AnswerFormat, OptionSource } from "./formats";

/** The method whose answers are the user's finished idea. */
export const FINAL_METHOD_ID = "final-idea";

/** The adapted (not-in-the-book) alien-space combination method: two far-apart captured ideas, combined by the user. */
export const ALIEN_METHOD_ID = "alien-space-combination";

/** The adapted (not-in-the-book) grill-me loop method: rounds of model-generated questions about unsettled decisions. */
export const GRILL_METHOD_ID = "grill-me-decisions";

/** Hard cap on grill-me rounds in one pass; the loop also ends early on an empty frontier. */
export const GRILL_MAX_ROUNDS = 4;

/** Most independent open questions the model may ask in one grill-me round. */
export const GRILL_MAX_QUESTIONS = 5;

/** The book's four stages, in order, then the user's own write-up. */
export const STAGES = ["survey", "grid", "dig", "sift", "final"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  survey: "Surveying",
  grid: "Gridding",
  dig: "Digging",
  sift: "Sifting",
  final: "Your idea",
};

export type Step = {
  id: string;
  /** The question, addressed to the user. Never suggests an idea. */
  prompt: string;
  help?: string;
  format: AnswerFormat;
};

export type Method = {
  /** kebab-case, unique across the catalog; stable because sessions store it. */
  id: string;
  stage: Stage;
  title: string;
  /** Where the book teaches it. `pages` are PDF page numbers, e.g. "pp. 29–30". */
  source: { pages: string; chapter: string; exercise?: number };
  /** One sentence: what running it is for. */
  purpose: string;
  /** Default opening line when the model writes none. */
  lead: string;
  steps: readonly [Step, ...Step[]];
  /** gate: the director runs it before leaving the stage. unstuck: offered after a pivot. */
  roles: readonly ("gate" | "unstuck")[];
  /** What a non-working answer looks like; given to the model for assessment. */
  stuckSignal: string;
  /** May the director run it again in the same session? */
  repeatable: boolean;
  /** Minimum captured idea quotes the session must hold before this method may run. Absent means none. */
  minIdeas?: number;
};

/** One option source a method references, with how many resolved options it needs to be runnable. */
export type OptionSourceRequirement = {
  source: OptionSource;
  /** Minimum resolved options for the referencing step to be answerable. */
  needed: number;
  /** The step that references `source`. */
  stepId: string;
  /** Index of the referencing step within the method. */
  stepIndex: number;
};

/**
 * Every option source `method` references, in step order.
 *
 * @postcondition sources are listed in the order their steps appear, choice
 *   decks before table rows within a step.
 */
export function optionSources(method: Method): OptionSourceRequirement[] {
  const out: OptionSourceRequirement[] = [];
  method.steps.forEach((step, stepIndex) => {
    const format = step.format;
    const add = (source: OptionSource, needed: number) =>
      out.push({ source, needed, stepId: step.id, stepIndex });
    if (format.kind === "choice") add(format.options, format.min);
    else if (format.kind === "rank") add(format.options, 2);
    else if (format.kind === "combine") for (const deck of format.decks) add(deck.options, 1);
    else if (format.kind === "table" && format.rows.from === "options") add(format.rows.options, 1);
  });
  return out;
}
