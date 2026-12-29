/** A pivot notice: the direction changed, with the reason the engine recorded. */
"use client";

import { useState } from "react";
import { methodById } from "@/engine/catalog/index";
import type { Pivot, Session } from "@/engine/session";
import { delayed } from "@/lib/motion";
import { Markdown } from "./Markdown";
import { pressClass } from "./ui";

const TRIGGER_LABELS: Record<Pivot["trigger"], string> = {
  "stuck-streak": "This direction stopped producing",
  agent: "The agent suggested a change of direction",
  user: "You asked for another angle",
};

/**
 * The pivot to surface for `session`, if any: the latest pivot recorded
 * after the most recent answered round. An older pivot is history, not
 * news, so it is never shown again.
 * @returns the pivot exactly when its `afterRoundId` is the last round's id.
 */
export function visiblePivot(session: Session): Pivot | null {
  const lastRoundId = session.history[session.history.length - 1]?.id;
  if (lastRoundId === undefined) return null;
  for (let i = session.pivots.length - 1; i >= 0; i--) {
    if (session.pivots[i]!.afterRoundId === lastRoundId) return session.pivots[i]!;
  }
  return null;
}

/**
 * The pivot notice, dismissible for this visit only (the record stays in
 * history). Mount it with `key={pivot.afterRoundId}` so a new pivot starts
 * undismissed. @precondition `pivot`'s method ids are in the catalog.
 */
export function PivotNotice({ pivot }: { pivot: Pivot }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <aside
      data-testid="pivot-notice"
      aria-label="Direction changed"
      className="enter-title mb-8 min-w-0 rounded-[4px] border border-border bg-surface-2 p-4"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
          <span aria-hidden="true" className="knot-set inline-block size-3 rounded-full bg-wood" style={delayed(200)} />
          Another angle
        </h2>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss pivot notice"
          className={`${pressClass} inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[4px] border border-border px-2 font-display text-sm focus-visible:outline-2 focus-visible:outline-accent`}
        >
          Dismiss
        </button>
      </div>
      <p className="mt-1 text-sm text-muted">{TRIGGER_LABELS[pivot.trigger]}.</p>
      <Markdown source={pivot.reason} className="mt-1" />
      <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">
        From “{methodById(pivot.fromMethodId).title}” to “{methodById(pivot.toMethodId).title}”.
      </p>
    </aside>
  );
}
