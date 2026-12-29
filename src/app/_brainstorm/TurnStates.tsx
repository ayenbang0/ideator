/**
 * What the question column says around or instead of the question card: the
 * next question is coming, a turn failed, the stage can be left, or the idea
 * is written.
 */
"use client";

import { stageReady } from "@/engine/director";
import { FINAL_METHOD_ID, STAGES, STAGE_LABELS } from "@/engine/method";
import type { Session } from "@/engine/session";
import type { TurnRequest } from "@/engine/api";
import { delayed } from "@/lib/motion";
import { PrimaryButton, smallButtonClass } from "@/components/ui";

/** The next question is being written. */
export function WaitingTurn({ first }: { first: boolean }) {
  return (
    <div role="status" className="enter-rise py-10">
      <h2 className="font-display text-3xl font-semibold">
        {first ? "Planting the first question" : "Reading your answers"}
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

/**
 * Offers the next stage once the engine says this one can be left
 * (`stageReady`); renders nothing otherwise. Moving on records the pending
 * question as skipped.
 */
export function StageAdvance({
  session,
  busy,
  ask,
}: {
  session: Session;
  busy: boolean;
  ask: (request: TurnRequest) => Promise<void>;
}) {
  if (!stageReady(session)) return null;
  const upcoming = STAGES[STAGES.indexOf(session.stage) + 1];
  if (upcoming === undefined) throw new Error(`No stage follows ${session.stage}, yet it reports ready.`);
  return (
    <div className="enter-rise mb-8 flex flex-wrap items-center justify-between gap-4 border-y border-border py-4">
      <p className="min-w-0 flex-1 basis-60">
        <span
          aria-hidden="true"
          className="stage-arrive mr-2 inline-block size-3 rounded-full"
          style={{ background: `var(--ring-${upcoming})` }}
        />
        You have enough to leave {STAGE_LABELS[session.stage]}. Move to {STAGE_LABELS[upcoming]} now, or keep answering.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void ask({ type: "stage", stage: upcoming })}
        className={smallButtonClass}
      >
        Move to {STAGE_LABELS[upcoming]}
      </button>
    </div>
  );
}

/** Says the idea is written once the final method has been answered. */
export function FinishedNotice({ session, onRestartRequest }: { session: Session; onRestartRequest: () => void }) {
  if (!session.history.some((round) => round.methodId === FINAL_METHOD_ID && !round.skipped)) return null;
  return (
    <div className="mb-8">
      <span aria-hidden="true" className="draw-x block h-px bg-accent" />
      <h2 className="enter-lead mt-6 font-display text-3xl font-semibold" style={delayed(200)}>
        Your finished idea is written
      </h2>
      <div className="enter-rise" style={delayed(450)}>
        <p className="mt-2 max-w-prose">
          Download PDF, above, keeps it. Answer on to sharpen it, or start a fresh run.
        </p>
        <button type="button" onClick={onRestartRequest} className={`${smallButtonClass} mt-4`}>
          Start over
        </button>
      </div>
      <span aria-hidden="true" className="draw-x mt-6 block h-px bg-border" style={delayed(450)} />
    </div>
  );
}
