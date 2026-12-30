/** The session's rail: its tree, the question it is on, and the stage trail. */
"use client";

import { STAGES, STAGE_LABELS, type Stage } from "@/engine/method";
import { isWritten, progress } from "@/engine/pacing";
import type { Session } from "@/engine/session";
import { delayed } from "@/lib/motion";
import { ringsInput } from "@/lib/rings";
import { GrowthRings } from "./GrowthRings";
import { StageMap } from "./StageMap";

const HINTS: Record<Stage, string> = {
  survey: "Find fertile ground and the right problem.",
  grid: "Set the guiding question and its limits.",
  dig: "Go for volume. No judging yet.",
  sift: "Cut, critique and test with feedback.",
  final: "Write the finished idea in your words.",
};

/**
 * The rail of `session`; `busy` while its next question is being written. On
 * narrow screens it is a strip (small tree, count, stage bars) that leaves the
 * question on the first screen. The session is finished once the write-up is
 * complete and no question is pending or on its way.
 */
export function SessionRail({ session, busy }: { session: Session; busy: boolean }) {
  const { upcoming, stages } = progress(session);
  const asked = session.history.length;
  const current = STAGES.indexOf(session.stage);
  const { done, budget } = stages[current]!;
  const finished = !busy && !session.pending && isWritten(session);
  const hint = finished ? "Your idea is written, in your own words." : HINTS[session.stage];
  // "Ask me one more" goes past the plan, so an unfinished session always has a ring to come.
  const total = Math.max(asked + upcoming.length, finished ? asked : asked + 1);
  return (
    <aside
      aria-label="Progress"
      className="enter-rise order-1 min-w-0 rounded-[4px] bg-canopy p-4 text-canopy-fg lg:sticky lg:top-6 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start lg:p-5 lg:pb-6"
    >
      <div className="flex min-w-0 items-center gap-4 lg:block">
        <GrowthRings
          seed={session.id}
          rounds={ringsInput(session)}
          total={total}
          stage={session.stage}
          leftInStage={upcoming.filter((stage) => stage === session.stage).length}
          growing={busy}
          finished={finished}
        />
        <div className="min-w-0 flex-1 lg:mt-6">
          <p className="flex flex-wrap items-baseline gap-x-2 font-display leading-tight tabular-nums">
            <span className="text-xl font-semibold lg:text-[1.75rem]">
              {finished ? (
                <span className="count-in inline-block">Finished</span>
              ) : (
                <>
                  Question{" "}
                  <span key={asked} className="count-in inline-block">
                    {asked + 1}
                  </span>
                </>
              )}
            </span>{" "}
            <span className="text-canopy-muted lg:text-lg">{finished ? `in ${asked} questions` : `of about ${total}`}</span>
          </p>
          <p key={hint} className="enter-rise mt-1 hidden leading-snug text-canopy-muted lg:block" style={delayed(120)}>
            {hint}
          </p>
          <div className="lg:hidden">
            <p key={session.stage} className="enter-item mt-0.5 leading-tight text-canopy-muted">
              {STAGE_LABELS[session.stage]}, {Math.min(done + 1, budget)} of {budget}
            </p>
            <div aria-hidden="true" className="mt-2.5 flex gap-1">
              {stages.map((stage, i) => (
                <span key={stage.stage} className="h-1 overflow-hidden rounded-full bg-canopy-fg/15" style={{ flex: stage.budget }}>
                  <span
                    className={`strip-fill block h-full ${i === current ? "bg-amber" : "bg-sapwood"}`}
                    style={{ transform: `scaleX(${stage.done / stage.budget})` }}
                  />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 hidden lg:block">
        <StageMap current={current} stages={stages} />
      </div>
    </aside>
  );
}
