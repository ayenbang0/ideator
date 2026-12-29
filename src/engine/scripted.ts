/**
 * Deterministic model for tests (and the `scripted` provider): no network, no
 * randomness. It asks the first open question of the first onward method (or
 * of the first pivot method on a pivot request), judges the answer productive
 * unless an authored string says "idk", quotes the first authored string as
 * the idea, offers two fixed suggestions, and never recommends a pivot.
 */
import type { Model } from "./model";

export const scriptedModel: Model = async (request) => {
  const strings = request.input.judge?.questions.flatMap((q) => q.answer) ?? [];
  const productive = !strings.some((s) => /\bidk\b/i.test(s));
  const list = request.input.requestType === "pivot" ? request.input.pivot : request.input.onward;
  const method = list[0];
  const question = method?.questions[0];
  const first = strings[0];
  return JSON.stringify({
    assessment: {
      productive,
      reason: productive ? "Scripted: the answer added something." : "Scripted: the answer said idk.",
    },
    ideas: first === undefined ? [] : [first],
    pivot: { recommended: false, reason: "Scripted: no pivot." },
    methodId: method?.id ?? "",
    questionId: question?.id ?? "",
    question: question === undefined ? "" : `Scripted: ${question.prompt}`,
    suggestions: ["Scripted suggestion one", "Scripted suggestion two"],
  });
};
