/**
 * The brainstorm shell: hydrates the stored session, and
 * composes header, intake / session view, toolkit and restart dialog.
 * Turn orchestration lives in `useTurns`; the live session in `SessionView`.
 */
"use client";

import { useEffect, useState } from "react";
import { useBrainstormStore } from "@/lib/store";
import { DataToggle } from "@/dev/DataToggle";
import { Excerpt } from "@/components/Excerpt";
import { Intake } from "@/components/Intake";
import { Logo } from "@/components/Logo";
import { Toolkit } from "@/components/Toolkit";
import { smallButtonClass } from "@/components/ui";
import { PdfButton } from "./PdfButton";
import { RestartDialog } from "./RestartDialog";
import { SessionView } from "./SessionView";
import { useProviders } from "./useProviders";
import { useTurns } from "./useTurns";

/**
 * The brainstorm page shell.
 * @postcondition exactly one of loading, intake, or session view renders.
 */
export default function BrainstormApp() {
  const session = useBrainstormStore((s) => s.session);
  const hydrated = useBrainstormStore((s) => s.hydrated);
  const hydrate = useBrainstormStore((s) => s.hydrate);
  const clearSession = useBrainstormStore((s) => s.clearSession);
  const storageError = useBrainstormStore((s) => s.storageError);
  const { providers, error: providersError, retry: retryProviders } = useProviders();
  const [confirmRestart, setConfirmRestart] = useState(false);
  const { busy, ask, commit, start } = useTurns();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  /** Delete the stored session after closing the confirmation dialog. */
  const restart = async () => {
    setConfirmRestart(false);
    await clearSession();
  };

  if (!hydrated) {
    return (
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-10 sm:px-6">
        <p className="font-display text-2xl text-muted">Loading…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
      {/* The intake screen carries its own headline, so the header holds only the logo there. */}
      <header
        className={`flex flex-wrap items-end justify-between gap-4 ${session ? "border-b border-border pb-6" : ""}`}
      >
        <div className="min-w-0">
          <Logo className="mb-2 h-12 sm:h-14" knocks={session?.history.length ?? 0} />
          {session && (
            <>
              <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Brainstorm</h1>
              <p className="mt-2 max-w-xl min-w-0 text-muted [overflow-wrap:anywhere]">
                Prompt: <span className="text-fg"><Excerpt text={session.prompt} /></span>
              </p>
            </>
          )}
        </div>
        {session && (
          <div className="flex flex-wrap items-center gap-2">
            <Toolkit
              session={session}
              busy={busy}
              onPick={(methodId) => void ask({ type: "method", methodId })}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void ask({ type: "pivot" })}
              className={smallButtonClass}
            >
              {busy ? "Working…" : "Pivot direction"}
            </button>
            {session.stage !== "final" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void ask({ type: "finish" })}
                className={smallButtonClass}
              >
                Write it up now
              </button>
            )}
            <PdfButton session={session} />
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmRestart(true)}
              className={smallButtonClass}
            >
              Start over
            </button>
          </div>
        )}
      </header>

      {/* Only once there is a brainstorm to lose; before that the warning is noise. */}
      {storageError && session && (
        <p role="status" className="mt-4 flex items-baseline gap-2.5 text-sm text-muted [overflow-wrap:anywhere]">
          <span aria-hidden="true" className="size-2 flex-none rounded-full bg-amber" />
          <span className="min-w-0">
            This browser can&apos;t save. Keep this tab open and download the PDF before you leave.
          </span>
        </p>
      )}

      {session ? (
        <div className="mt-8">
          <SessionView
            session={session}
            providers={providers}
            busy={busy}
            ask={ask}
            commit={commit}
            onRestartRequest={() => setConfirmRestart(true)}
          />
        </div>
      ) : (
        <div className="mt-6">
          <Intake
            data={providers}
            loadError={providersError}
            busy={busy}
            onStart={start}
            onRetryProviders={retryProviders}
          />
        </div>
      )}

      <RestartDialog
        open={confirmRestart}
        onOpenChange={setConfirmRestart}
        onConfirm={() => void restart()}
      />
      {process.env.NODE_ENV === "development" && <DataToggle />}
    </main>
  );
}
