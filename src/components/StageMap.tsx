/** The visible stage map: the four mindsets in order, then the write-up. */
"use client";

import { STAGES, STAGE_LABELS, type Stage } from "@/engine/method";

const HINTS: Record<Stage, string> = {
  survey: "Find fertile ground and the right problem",
  grid: "Guiding question, limits, transplants",
  dig: "Volume, no judging",
  sift: "Subtract, critique, test with feedback",
  final: "Write the finished idea in your words",
};

/**
 * The stages as a trail: one mark in the stage's ring hue per stage, joined
 * by a dashed line, labels beside the marks. Rendered inside the dark rail
 * (`on-canopy`), so labels read in canopy tones.
 * Current stage is marked `aria-current="step"`; completed stages are struck
 * through in text, not colour alone.
 */
export function StageMap({ current }: { current: Stage }) {
  const currentIndex = STAGES.indexOf(current);
  return (
    <nav aria-label="Stages" className="min-w-0">
      <ol className="flex min-w-0 flex-col gap-0">
        {STAGES.map((stage, i) => {
          const isCurrent = stage === current;
          const isDone = i < currentIndex;
          return (
            <li key={stage} className="flex min-w-0 items-stretch gap-3">
              <span className="flex shrink-0 flex-col items-center" aria-hidden="true">
                <span
                  // Keyed by current state so the marker lands again each time it moves here.
                  key={isCurrent ? "current" : "other"}
                  className={`mt-1.5 rounded-full ${isCurrent ? "stage-arrive size-3.5 ring-2 ring-amber ring-offset-2 ring-offset-canopy" : "size-2.5"}`}
                  style={{ background: `var(--ring-${stage})` }}
                />
                {i < STAGES.length - 1 && (
                  <span className="relative w-px flex-1 border-l border-dashed border-canopy-muted/60">
                    {isDone && <span className="draw-y absolute inset-y-0 -left-px w-px bg-canopy-fg" />}
                  </span>
                )}
              </span>
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={`min-w-0 pb-3 font-display text-base [overflow-wrap:anywhere] ${
                  isCurrent ? "font-semibold text-canopy-fg" : isDone ? "text-canopy-muted line-through" : "text-canopy-muted"
                }`}
              >
                {STAGE_LABELS[stage]}
                {isCurrent && <span className="sr-only">(current stage)</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1 text-sm text-canopy-muted [overflow-wrap:anywhere]">{HINTS[current]}</p>
    </nav>
  );
}
