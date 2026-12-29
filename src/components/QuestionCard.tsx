/**
 * One question card at a time: the agent's lead, then every step of the
 * pending method in order. Owns the draft answers and validates them with
 * validateAnswer before handing a complete set to the caller.
 */
"use client";

import { useState } from "react";
import { effectiveAnswer, emptyAnswer } from "@/engine/answers";
import { validateAnswer, type Answer, type OptionSource } from "@/engine/formats";
import type { Method, Step } from "@/engine/method";
import { resolveOptions } from "@/engine/options";
import type { Round, Session } from "@/engine/session";
import { delayed } from "@/lib/motion";
import { AnswerField } from "./AnswerField";
import { Markdown } from "./Markdown";
import { PrimaryButton, smallButtonClass } from "./ui";

type Props = {
  method: Method;
  pending: Round;
  /** The live session, so step-fed options resolve against real history. */
  session: Session;
  busy: boolean;
  onSubmit: (answers: Record<string, Answer>) => void;
  onSkip: () => void;
};

/**
 * The pending method's questions with their draft answers.
 * @precondition `pending` is `session.pending` and `method` is its method;
 *   options from earlier steps resolve against this card's own draft.
 */
export function QuestionCard({ method, pending, session, busy, onSubmit, onSkip }: Props) {
  const [draft, setDraft] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(method.steps.map((s) => [s.id, emptyAnswer(s.format)])),
  );
  const [errors, setErrors] = useState<string[]>([]);

  /** Options from history plus this card's draft, for one OptionSource. */
  const resolveForDraft = (source: OptionSource): readonly string[] => resolveOptions(source, session, draft);

  /** The step's answer as shown on screen, which is also what gets submitted. */
  const answerFor = (step: Step): Answer =>
    effectiveAnswer(step.format, draft[step.id] ?? emptyAnswer(step.format), resolveForDraft);

  const submit = () => {
    // Numbered like the headings, so the user can tell which question each problem belongs to.
    const problems = method.steps.flatMap((step, index) =>
      validateAnswer(step.format, answerFor(step), resolveForDraft).map((p) => `Question ${index + 1}: ${p}`),
    );
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    setErrors([]);
    onSubmit(Object.fromEntries(method.steps.map((step) => [step.id, answerFor(step)])));
  };

  const setAnswer = (stepId: string, answer: Answer) => setDraft((d) => ({ ...d, [stepId]: answer }));

  return (
    <section aria-label="Current question" data-testid="question-card" method-id={method.id} className="min-w-0">
      <div className="enter-title">
        <p className="font-display text-xl font-semibold text-accent [overflow-wrap:anywhere]">{method.title}</p>
        <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">
          {method.source.chapter} · {method.source.pages}
        </p>
      </div>
      <div className="enter-lead" style={delayed(90)}>
        {/* A long lead at display size would push the questions screens away. */}
        <Markdown
          source={pending.lead}
          className={`mt-6 max-w-[38rem] font-display leading-snug ${pending.lead.length > 160 ? "text-lg" : "text-[1.7rem]"}`}
        />
      </div>
      <p className="enter-rise mt-3 max-w-prose text-muted [overflow-wrap:anywhere]" style={delayed(200)}>
        {method.purpose}
      </p>

      <div className="mt-4 flex flex-col">
        {method.steps.map((step, index) => (
          // Steps after the fourth share its delay, so long cards are ready as fast as short ones.
          <div key={step.id} className="enter-rise min-w-0 py-7" style={delayed(240 + Math.min(index, 3) * 70)}>
            {index > 0 && (
              <span aria-hidden="true" className="draw-x -mt-7 mb-7 block h-px bg-border" style={delayed(240 + Math.min(index, 3) * 70)} />
            )}
            <h3 className="font-display text-[1.35rem] font-semibold leading-snug [overflow-wrap:anywhere]">
              {index + 1}. {step.prompt}
            </h3>
            {step.help && <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{step.help}</p>}
            <div className="mt-3">
              <AnswerField
                format={step.format}
                idPrefix={`${pending.id}-${step.id}`}
                stepId={step.id}
                value={answerFor(step)}
                onChange={(a) => setAnswer(step.id, a)}
                resolve={resolveForDraft}
              />
            </div>
          </div>
        ))}
      </div>

      <div aria-live="polite">
        {errors.length > 0 && (
          <div role="alert" className="enter-item mt-5 rounded-[4px] border border-danger bg-surface-2 p-3">
            <p className="text-sm font-semibold text-danger">Please fix these before continuing:</p>
            <ul className="mt-1 list-disc pl-5 text-sm text-danger">
              {errors.map((e, i) => (
                <li key={i} className="[overflow-wrap:anywhere]">
                  {e}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-6">
        <PrimaryButton disabled={busy} onClick={submit}>
          {busy ? "Sending…" : "Submit answers"}
        </PrimaryButton>
        <button type="button" disabled={busy} onClick={onSkip} className={smallButtonClass}>
          Skip this question
        </button>
      </div>
    </section>
  );
}
