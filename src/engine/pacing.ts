/**
 * How long a session takes: each stage has a fixed number of questions, then
 * the write-up asks its own, so a whole brainstorm is under 30 minutes at
 * about a minute a question.
 */
import { methodById } from "./catalog/index";
import { FINAL_METHOD_ID, STAGES } from "./method";
import type { Stage } from "./method";
import { currentRun, openQuestions, questionsOfMethod } from "./questions";
import type { Session } from "./session";

/** Questions asked in each stage before the session moves on. */
export const STAGE_BUDGET: Record<Exclude<Stage, "final">, number> = {
  survey: 4,
  grid: 3,
  dig: 4,
  sift: 3,
};

/** Questions in the write-up stage: one per part of the final method. */
export const FINAL_BUDGET = questionsOfMethod(methodById(FINAL_METHOD_ID)).length;

/** True once every write-up question has been answered or skipped. */
export function isWritten(session: Session): boolean {
  return openQuestions(session, methodById(FINAL_METHOD_ID)).length === 0;
}

/** Rounds spent outside the write-up; these fill the stage budgets in order. */
function stageRounds(session: Session): number {
  return session.history.filter((round) => round.methodId !== FINAL_METHOD_ID).length;
}

/**
 * The stage the next question belongs to: the first whose budget is not yet
 * spent, never earlier than the session's current stage.
 */
export function pacedStage(session: Session): Stage {
  let spent = stageRounds(session);
  let stage: Stage = "final";
  for (const candidate of STAGES) {
    if (candidate === "final") break;
    if (spent < STAGE_BUDGET[candidate]) {
      stage = candidate;
      break;
    }
    spent -= STAGE_BUDGET[candidate];
  }
  return STAGES.indexOf(stage) > STAGES.indexOf(session.stage) ? stage : session.stage;
}

export type StageProgress = { stage: Stage; done: number; budget: number };

/**
 * Where the session stands, for the progress display.
 *
 * @postcondition `stages` lists every stage in order with `done <= budget`;
 *   `upcoming` holds the stage of each question still to come, in order, the
 *   pending one included. Stages left early contribute none.
 */
export function progress(session: Session): { upcoming: Stage[]; stages: StageProgress[] } {
  let spent = stageRounds(session);
  const finalDone = currentRun(session, FINAL_METHOD_ID).length;
  const current = STAGES.indexOf(session.stage);
  const stages = STAGES.map((stage, index): StageProgress => {
    if (stage === "final") return { stage, done: Math.min(finalDone, FINAL_BUDGET), budget: FINAL_BUDGET };
    const budget = STAGE_BUDGET[stage];
    const done = index < current ? budget : Math.min(spent, budget);
    spent = Math.max(spent - budget, 0);
    return { stage, done, budget };
  });
  const finalOpen = openQuestions(session, methodById(FINAL_METHOD_ID)).length;
  const upcoming = stages.flatMap(({ stage, done, budget }) =>
    Array.from({ length: stage === "final" ? finalOpen : budget - done }, () => stage),
  );
  return { upcoming, stages };
}
