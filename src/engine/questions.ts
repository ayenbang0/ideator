/**
 * The user answers one question at a time. A question is a whole catalog step,
 * or one part of a multi-part step (one field of a fields step, one section of
 * a list step). A round answers exactly one question; a run is the trailing
 * rounds of one method, whose partial answers add up to the method's answers.
 */
import type { Answer, AnswerFormat } from "./formats";
import { optionSources } from "./method";
import type { Method, Step } from "./method";
import { resolveOptions } from "./options";
import type { AnsweredRound, Session } from "./session";

export type Question = {
  /** `stepId`, or `stepId:partId` for one part of a step; rounds store it. */
  id: string;
  step: Step;
  /** The step's format narrowed to this question's part. */
  format: AnswerFormat;
  /** Catalog wording, used when the model writes none. */
  prompt: string;
};

/**
 * Most items any one question demands. The book's quotas (up to 20 lines)
 * would break the 30-minute session, so a question asks for at most this many.
 */
export const ITEMS_MIN_CAP = 3;

/** `format` with any item quota lowered to `ITEMS_MIN_CAP`. */
function capped(format: AnswerFormat): AnswerFormat {
  const cap = (min: number) => Math.min(min, ITEMS_MIN_CAP);
  switch (format.kind) {
    case "list":
      return { ...format, sections: format.sections.map((section) => ({ ...section, min: cap(section.min) })) };
    case "combine":
      return { ...format, min: cap(format.min) };
    case "photos":
      return { ...format, min: cap(format.min) };
    case "table":
      return format.rows.from === "open" ? { ...format, rows: { ...format.rows, min: cap(format.rows.min) } } : format;
    default:
      return format;
  }
}

/** The questions of one step, in order; a single-part step is one question. */
function questionsOfStep(step: Step): Question[] {
  const format = capped(step.format);
  const whole = [{ id: step.id, step, format, prompt: step.prompt }];
  const part = (partId: string, label: string, narrowed: AnswerFormat): Question => ({
    id: `${step.id}:${partId}`,
    step,
    format: narrowed,
    prompt: `${step.prompt} — ${label}`,
  });
  if (format.kind === "fields" && format.fields.length > 1) {
    return format.fields.map((field) => part(field.id, field.label, { ...format, fields: [field] }));
  }
  if (format.kind === "list" && format.sections.length > 1) {
    return format.sections.map((section) => part(section.id, section.label, { ...format, sections: [section] }));
  }
  return whole;
}

/** Every question of `method`, in catalog order. */
export function questionsOfMethod(method: Method): readonly Question[] {
  return method.steps.flatMap(questionsOfStep);
}

/**
 * The question of `method` with `id`.
 * @throws Error when the method has no such question.
 */
export function questionById(method: Method, id: string): Question {
  const found = questionsOfMethod(method).find((question) => question.id === id);
  if (found === undefined) throw new Error(`Method ${method.id} has no question ${id}.`);
  return found;
}

/**
 * The partial answers of `parts` folded into one answer per step: fields and
 * list parts of the same step merge, any other later answer replaces.
 */
export function mergeAnswers(parts: readonly Record<string, Answer>[]): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const answers of parts) {
    for (const [stepId, answer] of Object.entries(answers)) {
      const previous = out[stepId];
      if (previous?.kind === "fields" && answer.kind === "fields") {
        out[stepId] = { kind: "fields", values: { ...previous.values, ...answer.values } };
      } else if (previous?.kind === "list" && answer.kind === "list") {
        out[stepId] = { kind: "list", sections: { ...previous.sections, ...answer.sections } };
      } else {
        out[stepId] = answer;
      }
    }
  }
  return out;
}

/** The trailing rounds of `methodId`: the run in progress when it is the last method. */
export function currentRun(session: Session, methodId: string): AnsweredRound[] {
  const start = session.history.findLastIndex((round) => round.methodId !== methodId) + 1;
  return session.history.slice(start);
}

/**
 * The questions of `method` still askable: not asked yet (in the current run
 * when the method is repeatable, anywhere in the session otherwise), with
 * every option source resolvable from the session and the run's answers.
 * Catalog order.
 */
export function openQuestions(session: Session, method: Method): Question[] {
  const run = currentRun(session, method.id);
  const scope = method.repeatable ? run : session.history.filter((round) => round.methodId === method.id);
  const asked = new Set(scope.map((round) => round.questionId));
  const answers = mergeAnswers(run.map((round) => round.answers));
  const sources = optionSources(method);
  return questionsOfMethod(method).filter(
    (question) =>
      !asked.has(question.id) &&
      sources
        .filter((requirement) => requirement.stepId === question.step.id)
        .every((requirement) => resolveOptions(requirement.source, session, answers).length >= requirement.needed),
  );
}
