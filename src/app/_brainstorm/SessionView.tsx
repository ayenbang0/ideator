/**
 * The live session: stage rail, the question card (or why there is none),
 * the provider picker so a resumed session can still change provider/model/key,
 * and the shelf/history below. Turn actions come from `useTurns` via props;
 * this component only wires them to the controls.
 */
"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Answer } from "@/engine/formats";
import { isWritten } from "@/engine/pacing";
import type { Session } from "@/engine/session";
import { skipPending, submitAnswer } from "@/engine/transitions";
import { apiErrorMessage } from "@/lib/http-client";
import { SessionRail } from "@/components/SessionRail";
import { HistoryList } from "@/components/HistoryList";
import { IdeaShelf } from "@/components/IdeaShelf";
import { PivotNotice, visiblePivot } from "@/components/PivotNotice";
import { ProviderPicker, useProviderPicker } from "@/components/ProviderPicker";
import { QuestionCard } from "@/components/QuestionCard";
import { Panel } from "@/components/ui";
import { toast } from "@/components/liquid-glass/glass-toast";
import type { ProvidersResponse, TurnRequest } from "@/engine/api";
import { FinishedNotice, StalledTurn, WaitingTurn } from "./TurnStates";

type Props = {
  session: Session;
  providers: ProvidersResponse | null;
  busy: boolean;
  ask: (request: TurnRequest, base?: Session) => Promise<void>;
  commit: (after: Session) => void;
  onRestartRequest: () => void;
};

/**
 * When the question column changes to a new question (or to waiting for one),
 * bring its top back into view if the user has scrolled past it.
 */
function useReturnToQuestion(viewKey: string) {
  const column = useRef<HTMLDivElement>(null);
  const shown = useRef(viewKey);
  useEffect(() => {
    if (shown.current === viewKey) return;
    shown.current = viewKey;
    const element = column.current;
    if (!element || element.getBoundingClientRect().top >= 0) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  }, [viewKey]);
  return column;
}

/**
 * The full session view for `session`.
 * @precondition `session.pending.methodId` (when set) is in the catalog.
 * @postcondition the question column shows exactly one of: the pending
 *   question, waiting for the next one (`busy`), the end of a written-up
 *   session, or a retry after a failed turn.
 */
export function SessionView({ session, providers, busy, ask, commit, onRestartRequest }: Props) {
  const picker = useProviderPicker(providers);
  const pivot = visiblePivot(session);
  const pending = session.pending;
  const column = useReturnToQuestion(pending?.id ?? (busy ? "waiting" : "idle"));

  const roundMethod = useMemo(
    () => new Map(session.history.map((round) => [round.id, round.methodId])),
    [session.history],
  );

  /**
   * Validate-and-submit: QuestionCard already validated, the transition
   * refuses an incomplete answer, and either failure is a toast.
   */
  const submit = (answer: Answer) => {
    try {
      commit(submitAnswer(session, answer));
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  };

  /** Skip the pending question; the director picks the next one. */
  const skip = () => {
    commit(skipPending(session));
  };

  return (
    <div className="flex min-w-0 flex-col gap-10 lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-x-12">
      <SessionRail session={session} busy={busy} />

      <div ref={column} className="order-2 min-w-0 scroll-mt-6 lg:col-start-2 lg:row-start-1">
        {pending ? (
          <>
            {pivot && <PivotNotice key={pivot.afterRoundId} pivot={pivot} />}
            <QuestionCard
              key={pending.id}
              session={session}
              pending={pending}
              busy={busy}
              onSubmit={submit}
              onSkip={skip}
            />
          </>
        ) : busy ? (
          <WaitingTurn first={session.history.length === 0} />
        ) : isWritten(session) ? (
          <FinishedNotice
            session={session}
            onContinue={() => void ask({ type: "next" })}
            onRestartRequest={onRestartRequest}
          />
        ) : (
          <StalledTurn onRetry={() => void ask({ type: "next" })} />
        )}
      </div>

      <div className="order-3 flex min-w-0 flex-col gap-10 lg:col-start-2 lg:row-start-2">
        <Panel>
          <h2 className="font-display text-xl font-semibold">Provider and model</h2>
          <p className="mt-1 text-sm text-muted">
            Takes effect on the next question — change provider, model, or key at any point.
          </p>
          <div className="mt-4">
            <ProviderPicker picker={picker} />
          </div>
        </Panel>
        <IdeaShelf ideas={session.ideas} roundMethod={roundMethod} />
        <HistoryList history={session.history} />
      </div>
    </div>
  );
}
