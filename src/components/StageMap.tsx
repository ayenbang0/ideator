/** The stages as a footpath: a station per stage and a walker at the point the session has reached. */
"use client";

import type { CSSProperties } from "react";
import { STAGES, STAGE_LABELS } from "@/engine/method";
import type { StageProgress } from "@/engine/pacing";
import { delayed } from "@/lib/motion";

/** Trail units: 16 to the rem, so the path stays beside its labels at any text size. */
const ROW = 40;
const WIDTH = 20;
const START = ROW / 2;
/** The last stage has no station after it, so its leg runs on a little past the last label. */
const LAST_LEG = 32;
/** The walker's first step takes it clear of the station it leaves, and it waits this far short of the next. */
const CLEAR = 12;
const END = START + (STAGES.length - 1) * ROW + LAST_LEG;
const HEIGHT = END + 8;

/** The path winds to one side between two stations and to the other between the next two. */
const xAt = (y: number) => WIDTH / 2 + 2.8 * Math.sin(((y - START) / ROW) * Math.PI);

const TRAIL = `M${Array.from({ length: END - START + 1 }, (_, i) => `${xAt(START + i).toFixed(2)} ${START + i}`).join("L")}`;

/**
 * How far down the trail the session is. The last step to the next station is
 * left for the hand-off itself, so arriving there means the stage has changed.
 */
function walkedTo(index: number, { done, budget }: StageProgress): number {
  const station = START + index * ROW;
  if (done === 0) return station;
  const furthest = index === STAGES.length - 1 ? LAST_LEG : ROW - CLEAR;
  return station + CLEAR + ((furthest - CLEAR) * (done - 1)) / Math.max(budget - 1, 1);
}

/**
 * @precondition `stages` has every stage in order, `current` indexes it, and
 *   every budget is positive.
 * @postcondition the current stage is marked `aria-current="step"` and is the
 *   only one with a count; finished ones say so to screen readers.
 */
export function StageMap({ current, stages }: { current: number; stages: readonly StageProgress[] }) {
  const y = walkedTo(current, stages[current]!);
  return (
    <nav aria-label="Stages" className="relative">
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="absolute top-0 left-0 overflow-visible"
        style={{ width: `${WIDTH / 16}rem`, height: `${HEIGHT / 16}rem` }}
      >
        <path className="trail-ahead" d={TRAIL} pathLength={1} />
        <path className="trail-walked" d={TRAIL} pathLength={1} style={{ strokeDashoffset: 1 - (y - START) / (END - START) }} />
        {stages.map(({ stage }, i) => (
          <circle
            key={stage}
            className="trail-station"
            data-passed={i <= current || undefined}
            cx={WIDTH / 2}
            cy={START + i * ROW}
            r="4"
          />
        ))}
        <circle className="trail-walker" r="6" style={{ transform: `translate(${xAt(y)}px, ${y}px)` } as CSSProperties} />
      </svg>
      <ol style={{ paddingBottom: `${(HEIGHT - STAGES.length * ROW) / 16}rem` }}>
        {stages.map(({ stage, done, budget }, i) => (
          <li
            key={stage}
            aria-current={i === current ? "step" : undefined}
            className="trail-row flex h-10 items-center justify-between gap-3 pl-9 font-display text-[1.0625rem]"
            data-state={i === current ? "current" : i < current ? "done" : "ahead"}
            style={delayed(250 + i * 60)}
          >
            <span>
              {STAGE_LABELS[stage]}
              {i < current && <span className="sr-only"> (done)</span>}
            </span>
            {i === current && (
              <span className="enter-item text-base font-normal tabular-nums">
                <span className="sr-only">question </span>
                {Math.min(done + 1, budget)} of {budget}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
