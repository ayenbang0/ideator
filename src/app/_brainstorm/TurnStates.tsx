/**
 * What the question column says instead of the question card: the next
 * question is coming, a turn failed, or the session is complete.
 */
"use client";

import { finalAnswers, type Session } from "@/engine/session";
import { delayed } from "@/lib/motion";
import { PrimaryButton, smallButtonClass } from "@/components/ui";

/** The next question is being written. */
export function WaitingTurn({ first }: { first: boolean }) {
  return (
    <div role="status" className="enter-rise py-10">
      <h2 className="font-display text-3xl font-semibold">
        {first ? "Planting the first question" : "Reading your answer"}
      </h2>
      <span aria-hidden="true" className="waiting-line mt-5 block h-[3px] w-full max-w-md" style={{ background: "var(--ring-newest)" }} />
      <p className="mt-4 max-w-prose text-muted">
        {first ? "This usually takes a few seconds." : "The next question grows from what you just wrote."}
      </p>
    </div>
  );
}

/** A turn failed (its reason was toasted); the session is safe and can ask again. */
export function StalledTurn({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="enter-rise py-10">
      <h2 className="font-display text-3xl font-semibold">The next question didn’t arrive</h2>
      <p className="mt-2 max-w-prose text-muted">
        Your answers are saved. Check the provider and model below, then ask again.
      </p>
      <div className="mt-5">
        <PrimaryButton onClick={onRetry}>Ask again</PrimaryButton>
      </div>
    </div>
  );
}

/** The end of a session: every write-up question has been answered or skipped. */
export function FinishedNotice({
  session,
  onContinue,
  onRestartRequest,
}: {
  session: Session;
  onContinue: () => void;
  onRestartRequest: () => void;
}) {
  return (
    <div className="mb-8">
      <span aria-hidden="true" className="draw-x block h-px bg-accent" />
      <h2 className="enter-lead mt-6 font-display text-3xl font-semibold" style={delayed(200)}>
        {finalAnswers(session) === null ? "Your session is complete" : "Your finished idea is written"}
      </h2>
      <div className="enter-rise" style={delayed(450)}>
        <p className="mt-2 max-w-prose">Download PDF, above, keeps it with the whole brainstorm.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={onContinue} className={smallButtonClass}>
            Ask me one more
          </button>
          <button type="button" onClick={onRestartRequest} className={smallButtonClass}>
            Start over
          </button>
        </div>
      </div>
      <span aria-hidden="true" className="draw-x mt-6 block h-px bg-border" style={delayed(450)} />
    </div>
  );
}
