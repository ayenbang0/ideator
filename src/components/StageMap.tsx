/** The visible stage map: the four mindsets in order, then the write-up. */
"use client";

import { STAGES, STAGE_LABELS, type Stage } from "@/engine/method";
import type { StageProgress } from "@/engine/pacing";

const HINTS: Record<Stage, string> = {
  survey: "Find fertile ground and the right problem",
  grid: "Guiding question, limits, transplants",
  dig: "Volume, no judging",
  sift: "Subtract, critique, test with feedback",
  final: "Write the finished idea in your words",
};

type Props = {
  current: Stage;
  /** Per-stage question counts; without them the trail shows position only. */
  stages?: readonly StageProgress[];
};

/**
 * The stages as a trail: one mark in the stage's ring hue per stage, joined
 * by a dashed line, labels beside the marks. The line under the current
 * stage fills in proportion to the questions still to ask in it, so the
 * hand-off to the next stage is already half-drawn. Rendered inside the
 * dark rail (`on-canopy`), so labels read in canopy tones.
 * Current stage is marked `aria-current="step"`; completed stages are struck
 * through in text, not colour alone.
 */
export function StageMap({ current, stages }: Props) {
  const currentIndex = STAGES.indexOf(current);
  const progressOf = (stage: Stage, i: number): number => {
    if (i < currentIndex) return 1;
    if (stage !== current) return 0;
    const stageProgress = stages?.find((entry) => entry.stage === stage);
    return stageProgress && stageProgress.budget > 0 ? stageProgress.done / stageProgress.budget : 0;
  };
  const currentProgress = stages?.find((entry) => entry.stage === current);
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
                    <span
                      className={`stage-link-fill absolute inset-y-0 -left-px w-px ${isCurrent ? "bg-amber" : "bg-canopy-fg"}`}
                      style={{ transform: `scaleY(${progressOf(stage, i)})` }}
                    />
                  </span>
                )}
              </span>
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={`min-w-0 pb-3 font-display text-base [overflow-wrap:anywhere] ${
                  isCurrent ? "font-semibold text-canopy-fg" : "text-canopy-muted"
                }`}
              >
                {STAGE_LABELS[stage]}
                {isDone && <span className="sr-only"> (done)</span>}
                {isCurrent && currentProgress && currentProgress.done > 0 && (
                  <span className="ml-2 align-middle font-sans text-xs font-normal text-canopy-muted tabular-nums">
                    {currentProgress.done} of {currentProgress.budget}
                  </span>
                )}
                {isCurrent && (
                  <span className="sr-only">
                    (current stage
                    {currentProgress ? `, ${currentProgress.done} of ${currentProgress.budget} questions answered` : ""})
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <p key={current} className="enter-item mt-1 text-sm text-canopy-muted [overflow-wrap:anywhere]">
        {HINTS[current]}
      </p>
    </nav>
  );
}
