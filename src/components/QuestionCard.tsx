/**
 * The one pending question: its method for context, the question, the agent's
 * suggestions, and one answer control. Owns the draft answer and validates it
 * before handing it to the caller.
 */
"use client";

import { useState } from "react";
import { methodById } from "@/engine/catalog";
import { effectiveAnswer, emptyAnswer, withSuggestion } from "@/engine/answers";
import { validateAnswer, type Answer } from "@/engine/formats";
import { questionById } from "@/engine/questions";
import type { Round, Session } from "@/engine/session";
import { pendingResolver } from "@/engine/transitions";
import { delayed } from "@/lib/motion";
import { AnswerField } from "./AnswerField";
import { Markdown } from "./Markdown";
import { PrimaryButton, pressClass, smallButtonClass } from "./ui";

type Props = {
  /** The live session, so step-fed options resolve against real history. */
  session: Session;
  pending: Round;
  busy: boolean;
  onSubmit: (answer: Answer) => void;
  onSkip: () => void;
};

const suggestionClass = `${pressClass} flex min-h-11 w-full items-center rounded-[4px] border border-dashed border-border px-3 py-2 text-left text-sm text-fg [overflow-wrap:anywhere] hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50`;

/**
 * The pending question with its draft answer.
 * @precondition `pending` is `session.pending`; the card is remounted (keyed
 *   by `pending.id`) for each new question.
 */
export function QuestionCard({ session, pending, busy, onSubmit, onSkip }: Props) {
  const method = methodById(pending.methodId);
  const question = questionById(method, pending.questionId);
  const [draft, setDraft] = useState<Answer>(() => emptyAnswer(question.format));
  const [errors, setErrors] = useState<string[]>([]);

  const resolve = pendingResolver(session, { [question.step.id]: draft });
  /** The answer as shown on screen, which is also what gets submitted. */
  const answer = effectiveAnswer(question.format, draft, resolve);

  const submit = () => {
    const problems = validateAnswer(question.format, answer, resolve);
    setErrors(problems);
    if (problems.length === 0) onSubmit(answer);
  };

  return (
    <section aria-label="Current question" data-testid="question-card" method-id={method.id} className="min-w-0">
      <div className="enter-title">
        <p className="font-display text-base font-semibold text-accent [overflow-wrap:anywhere]">{method.title}</p>
        <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">
          {method.source.chapter} · {method.source.pages}
        </p>
      </div>
      <div className="enter-lead" style={delayed(90)}>
        <h2 className="sr-only">Question</h2>
        {/* A long question at display size would push the answer screens away. */}
        <Markdown
          source={pending.question}
          className={`mt-5 max-w-[38rem] font-display leading-snug ${pending.question.length > 160 ? "text-lg" : "text-[1.7rem]"}`}
        />
      </div>
      {question.step.help && (
        <p className="enter-rise mt-3 max-w-prose text-sm text-muted [overflow-wrap:anywhere]" style={delayed(160)}>
          {question.step.help}
        </p>
      )}

      {pending.suggestions.length > 0 && (
        <div className="enter-rise mt-6 max-w-[38rem]" style={delayed(200)}>
          <p className="text-sm text-muted">Stuck? Take one and make it yours.</p>
          <ul className="mt-2 flex flex-col gap-2">
            {pending.suggestions.map((suggestion) => (
              <li key={suggestion}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDraft(withSuggestion(answer, suggestion))}
                  className={suggestionClass}
                >
                  {suggestion}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="enter-rise mt-6 min-w-0" style={delayed(240)}>
        <AnswerField
          format={question.format}
          idPrefix={`${pending.id}-${question.step.id}`}
          stepId={question.step.id}
          value={answer}
          onChange={setDraft}
          resolve={resolve}
        />
      </div>

      <div aria-live="polite">
        {errors.length > 0 && (
          <div role="alert" className="enter-item mt-5 rounded-[4px] border border-danger bg-surface-2 p-3">
            <p className="text-sm font-semibold text-danger">Please fix this before continuing:</p>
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

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-6">
        <PrimaryButton disabled={busy} onClick={submit}>
          {busy ? "Sending…" : "Next question"}
        </PrimaryButton>
        <button type="button" disabled={busy} onClick={onSkip} className={smallButtonClass}>
          Skip
        </button>
      </div>
    </section>
  );
}
