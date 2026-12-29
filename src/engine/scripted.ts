/**
 * Deterministic model for tests (and the `scripted` provider): no network, no
 * randomness. It chooses the first onward method, judges the round productive
 * unless an authored string says "idk", quotes the first authored string as
 * the idea, and never recommends a pivot. For a grill-me round it asks two
 * fixed decision questions on entry and reports an empty frontier on the
 * next round, so a scripted pass always ends.
 */
import { GRILL_METHOD_ID } from "./method";
import type { Model } from "./model";

export const scriptedModel: Model = async (request) => {
  const strings = request.input.judge?.questions.flatMap((q) => q.answer) ?? [];
  const productive = !strings.some((s) => /\bidk\b/i.test(s));
  const methodId = request.input.onward[0]?.id ?? request.input.pivot[0]?.id ?? "";
  const grillContext = request.input.grill ?? null;
  const grill =
    grillContext !== null
      ? { questions: [] as string[], frontierEmpty: true }
      : methodId === GRILL_METHOD_ID
        ? {
            questions: [
              "What have you not yet decided about who this is for?",
              "What have you not yet decided about what happens first?",
            ],
            frontierEmpty: false,
          }
        : undefined;
  const first = strings[0];
  return JSON.stringify({
    assessment: {
      productive,
      reason: productive ? "Scripted: the answer added something." : "Scripted: the answer said idk.",
    },
    ideas: first === undefined ? [] : [first],
    pivot: { recommended: false, reason: "Scripted: no pivot." },
    methodId,
    lead: "**Scripted lead.**\n\n| Round | Built from |\n| --- | --- |\n| next | your words |",
    ...(grill === undefined ? {} : { grill }),
  });
};
