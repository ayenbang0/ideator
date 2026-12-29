/** The "Start over?" confirmation dialog (Base UI Dialog). */
"use client";

import { Dialog } from "@base-ui/react/dialog";
import { pressClass, smallButtonClass } from "@/components/ui";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
};

/**
 * Confirms deleting the whole brainstorm from this browser.
 * @postcondition confirming calls `onConfirm` once; cancelling or Escape
 *   calls `onOpenChange(false)` and nothing else.
 */
export function RestartDialog({ open, onOpenChange, onConfirm }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-fg/40 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-[4px] border border-border bg-surface p-5 shadow-sm transition-[opacity,scale] duration-200 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none">
          <Dialog.Title className="font-display text-2xl font-semibold">Start over?</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-muted">
            This deletes the whole brainstorm — every question, answer, and captured idea — from this browser. This
            cannot be undone.
          </Dialog.Description>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Dialog.Close className={smallButtonClass}>Cancel</Dialog.Close>
            <button
              type="button"
              onClick={onConfirm}
              className={`${pressClass} inline-flex min-h-11 items-center rounded-[4px] bg-danger px-4 font-display text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-accent`}
            >
              Start over
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
