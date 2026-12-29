/**
 * The toolkit: a command palette (cmdk) listing every method the director
 * says may run next, inside a Base UI Dialog (focus trap and Escape come
 * from the dialog, not hand-rolled handlers). Picking one asks the server
 * to run it as a `method` turn.
 */
"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";
import { METHODS } from "@/engine/catalog/index";
import { isEligible } from "@/engine/director";
import { STAGES, STAGE_LABELS } from "@/engine/method";
import type { Session } from "@/engine/session";
import { inputClass, pressClass, smallButtonClass } from "./ui";

type Props = {
  session: Session;
  busy: boolean;
  onPick: (methodId: string) => void;
};

/**
 * Eligible methods for the toolkit, excluding the pending method itself.
 * @precondition `session` is a live session (its ids are catalog ids).
 */
export function eligibleMethods(session: Session) {
  return METHODS.filter((m) => isEligible(m, session) && m.id !== session.pending?.methodId);
}

/**
 * The toolkit button and palette. Ctrl/Cmd-K toggles it; the dialog owns
 * focus trapping and Escape while open.
 * @postcondition picking an item closes the palette and calls `onPick`
 *   exactly once with that method's id.
 */
export function Toolkit({ session, busy, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const methods = eligibleMethods(session);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        disabled={busy || methods.length === 0}
        onClick={() => setOpen(true)}
        className={smallButtonClass}
        aria-label="Open toolkit of methods"
      >
        Toolkit
      </button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 bg-fg/40" />
          <Dialog.Popup className="fixed inset-0 flex items-start justify-center p-4">
            <Dialog.Title className="sr-only">Toolkit: choose a method</Dialog.Title>
            <Dialog.Description className="sr-only">Choose a method to run next.</Dialog.Description>
            <Command
              label="Toolkit: choose a method"
              className="mt-[10vh] flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-[4px] border border-border bg-surface shadow-sm"
              loop
            >
              <div className="border-b border-border p-3">
                <label htmlFor="toolkit-search" className="sr-only">
                  Search methods
                </label>
                <Command.Input id="toolkit-search" placeholder="Search methods…" className={inputClass} autoFocus />
              </div>
              <Command.List className="min-h-0 overflow-y-auto p-2">
                <Command.Empty className="px-3 py-6 text-sm text-muted">
                  No eligible method matches. Try another angle instead.
                </Command.Empty>
                {STAGES.map((stage) => {
                  const inStage = methods.filter((m) => m.stage === stage);
                  if (inStage.length === 0) return null;
                  return (
                    <Command.Group
                      key={stage}
                      heading={STAGE_LABELS[stage]}
                      className="px-1 py-2 [&>[cmdk-group-heading]]:px-2 [&>[cmdk-group-heading]]:font-display [&>[cmdk-group-heading]]:text-sm [&>[cmdk-group-heading]]:font-semibold [&>[cmdk-group-heading]]:text-accent"
                    >
                      {inStage.map((method) => (
                        <Command.Item
                          key={method.id}
                          value={`${method.id} ${method.title} ${method.purpose}`}
                          disabled={busy}
                          onSelect={() => {
                            setOpen(false);
                            onPick(method.id);
                          }}
                          className="flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-[4px] px-3 py-2 aria-selected:bg-surface-2"
                        >
                          <span className="font-medium [overflow-wrap:anywhere]">{method.title}</span>
                          <span className="text-sm text-muted [overflow-wrap:anywhere]">{method.purpose}</span>
                          <span className="text-xs text-muted">{method.source.pages}</span>
                        </Command.Item>
                      ))}
                    </Command.Group>
                  );
                })}
              </Command.List>
              <div className="flex items-center justify-between border-t border-border px-3 py-2">
                <span className="text-xs text-muted">Esc to close · ↑↓ to move · Enter to run</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className={`${pressClass} inline-flex min-h-9 items-center rounded-[4px] border border-border px-3 font-display text-sm focus-visible:outline-2 focus-visible:outline-accent`}
                >
                  Close toolkit
                </button>
              </div>
            </Command>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
