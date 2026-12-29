/**
 * Turn orchestration for the brainstorm shell: the busy flag, asking the
 * provider for the next question (`ask`), and committing a locally advanced
 * session before asking (`commit`). Components never call takeTurn or
 * toggle busy themselves.
 */
"use client";

import { useCallback, useState } from "react";
import type { ProvidersResponse, TurnRequest } from "@/engine/api";
import { isWritten } from "@/engine/pacing";
import { createSession } from "@/engine/transitions";
import type { Session } from "@/engine/session";
import { apiErrorMessage, takeTurn } from "@/lib/http-client";
import { useBrainstormStore } from "@/lib/store";
import { toast } from "@/components/liquid-glass/glass-toast";

export type { ProvidersResponse };

/**
 * The shell's turn actions.
 * @postcondition `busy` is true exactly while a turn request is in flight;
 *   `ask` stores the returned session before resolving.
 */
export function useTurns() {
  const setSession = useBrainstormStore((s) => s.setSession);
  const [busy, setBusy] = useState(false);

  /**
   * Ask for `request` against `base` (default: the stored
   * session) and store the returned session. A missing provider/model or
   * a failed request is reported as a toast and stores nothing.
   */
  const ask = useCallback(
    async (request: TurnRequest, base?: Session) => {
      const session = base ?? useBrainstormStore.getState().session;
      if (!session) return;
      const { provider, model } = useBrainstormStore.getState();
      if (!provider || !model) {
        toast.error("Choose a provider and model first.");
        return;
      }
      setBusy(true);
      try {
        setSession(await takeTurn({ session, provider, model, request }));
      } catch (err) {
        toast.error(apiErrorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [setSession],
  );

  /**
   * Commit a locally advanced session `after` (an answer submitted, question
   * skipped, or a fresh session), then ask for the next question unless the
   * write-up is done.
   */
  const commit = useCallback(
    (after: Session) => {
      setSession(after);
      // A written-up session is over; one more question is asked only on request.
      if (!isWritten(after)) void ask({ type: "next" }, after);
    },
    [ask, setSession],
  );

  /**
   * Create a session from the intake prompt, store it, and ask the first
   * question. @throws nothing: an invalid prompt is a toast.
   */
  const start = useCallback(
    (prompt: string) => {
      let created: Session;
      try {
        created = createSession(prompt, { now: new Date(), id: crypto.randomUUID() });
      } catch (err) {
        toast.error(apiErrorMessage(err));
        return;
      }
      commit(created);
    },
    [commit],
  );

  return { busy, ask, commit, start };
}
