/** The session's rail: its growth rings, how far along it is, and the stage trail. */
"use client";

import { STAGE_LABELS } from "@/engine/method";
import { isWritten, progress } from "@/engine/pacing";
import type { Session } from "@/engine/session";
import { ringsInput } from "@/lib/rings";
import { GrowthRings } from "./GrowthRings";
import { StageMap } from "./StageMap";

/**
 * `busy` grows a forming ring while the next question is being written. The session reads as done
 * once the write-up is complete and no question is pending or on its way.
 */
export function SessionRail({ session, busy }: { session: Session; busy: boolean }) {
  const rings = ringsInput(session);
  const asked = session.history.length;
  const { upcoming, stages } = progress(session);
  const plan = [...session.history.map((round) => round.stage), ...upcoming];
  const currentStage = stages.find((stage) => stage.stage === session.stage);
  const finished = !busy && !session.pending && isWritten(session);
  const headline = finished
    ? `Done in ${asked} questions`
    : `Question ${asked + 1} of about ${Math.max(plan.length, asked + 1)}`;
  const subline =
    currentStage && currentStage.done > 0
      ? `${STAGE_LABELS[session.stage]} · ${currentStage.done} of ${currentStage.budget} answered`
      : STAGE_LABELS[session.stage];
  return (
    // A one-line strip on narrow screens, so the question stays on the first screen.
    <aside className="on-canopy enter-rise order-1 min-w-0 rounded-[4px] bg-canopy p-4 text-canopy-fg lg:sticky lg:top-6 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start lg:p-5">
      <div className="flex min-w-0 items-center gap-4 lg:flex-col lg:gap-0">
        <GrowthRings
          rounds={rings}
          size={190}
          growing={busy}
          total={plan.length}
          plannedStages={plan}
          className="size-16 shrink-0 lg:size-auto lg:h-auto lg:max-w-full lg:self-center"
        />
        <div className="min-w-0 flex-1 lg:flex lg:w-full lg:flex-none lg:flex-col lg:items-center lg:self-stretch">
          <p className="font-display text-lg leading-snug text-canopy-fg tabular-nums lg:mt-4 lg:text-center lg:text-[1.35rem]">
            {headline}
          </p>
          <p className="text-sm text-canopy-muted [overflow-wrap:anywhere] lg:mt-1.5 lg:text-center">{subline}</p>
          <div className="mt-2.5 lg:mt-4 lg:w-full" aria-hidden="true">
            <div className="h-px bg-canopy-muted/30">
              <div
                className="rail-progress-fill h-full w-full origin-left bg-amber"
                style={{ transform: `scaleX(${plan.length > 0 ? asked / plan.length : 0})` }}
              />
            </div>
          </div>
        </div>
      </div>
      <div className="mt-5 hidden lg:block">
        <StageMap current={session.stage} stages={stages} />
      </div>
    </aside>
  );
}
