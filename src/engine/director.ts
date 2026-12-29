/**
 * The director: which methods may run next and stage readiness. Pure over the
 * catalog and the session. Productivity judgments live in `productivity.ts`.
 */
import { METHODS, methodById } from "./catalog/index";
import { ALIEN_METHOD_ID, FINAL_METHOD_ID, STAGES, optionSources } from "./method";
import type { Method, Stage } from "./method";
import { resolveOptions } from "./options";
import type { AnsweredRound, Session } from "./session";

/** Unproductive answers in a row (since the last pivot) that force a pivot. */
export const PIVOT_AFTER = 3;

const PRODUCTIVE_NEEDED: Record<Exclude<Stage, "final">, number> = {
  survey: 4,
  grid: 3,
  dig: 4,
  sift: 3,
};

/**
 * The last history round, or null while nothing has been answered.
 * @postcondition the result is the final element of `session.history`, if any.
 */
function lastRound(session: Session): AnsweredRound | null {
  return session.history[session.history.length - 1] ?? null;
}

/**
 * Methods the user has actually answered (not merely skipped) at least once.
 * @postcondition an id is present exactly when a non-skipped round used it.
 */
function answeredMethodIds(session: Session): Set<string> {
  return new Set(session.history.filter((r) => !r.skipped).map((r) => r.methodId));
}

/**
 * May `method` run next in `session`? Every external option source must resolve
 * to enough items, it must not be the method of the last round, and a
 * non-repeatable method already answered once is not offered again. `step`
 * sources inside the method are always fine.
 */
export function isEligible(method: Method, session: Session): boolean {
  const last = lastRound(session);
  if (last !== null && last.methodId === method.id) return false;
  if (!method.repeatable && answeredMethodIds(session).has(method.id)) return false;
  if (session.ideas.length < (method.minIdeas ?? 0)) return false;
  return optionSources(method)
    .filter((req) => req.source.from !== "step")
    .every((req) => resolveOptions(req.source, session, {}).length >= req.needed);
}

/**
 * Catalog position of `methodId`, for ordering ties the caller left unresolved.
 * @precondition `methodId` is in the catalog.
 */
function catalogOrder(methodId: string): number {
  return METHODS.findIndex((m) => m.id === methodId);
}

/** Index of the last non-skipped round of `methodId`, or -1 when never answered. */
function lastUsedAt(session: Session, methodId: string): number {
  return session.history.findLastIndex((r) => r.methodId === methodId && !r.skipped);
}

/**
 * The stage's eligible methods to run next: unanswered gates first (catalog
 * order, at most three), otherwise least-recently-used first, avoiding the
 * last round's first-step kind, at most five.
 *
 * @precondition at least one method of `session.stage` is eligible.
 */
function onwardCandidates(session: Session): Method[] {
  const eligible = METHODS.filter((m) => m.stage === session.stage && isEligible(m, session));
  const answered = answeredMethodIds(session);
  const unrunGates = eligible.filter((m) => m.roles.includes("gate") && !answered.has(m.id));
  if (unrunGates.length > 0) return unrunGates.slice(0, 3);

  const last = lastRound(session);
  const lastKind = last === null ? null : methodById(last.methodId).steps[0].format.kind;
  const sorted = [...eligible].sort((a, b) => {
    const byUsed = lastUsedAt(session, a.id) - lastUsedAt(session, b.id);
    if (byUsed !== 0) return byUsed;
    const aSame = lastKind !== null && a.steps[0].format.kind === lastKind ? 1 : 0;
    const bSame = lastKind !== null && b.steps[0].format.kind === lastKind ? 1 : 0;
    if (aSame !== bSame) return aSame - bSame;
    return catalogOrder(a.id) - catalogOrder(b.id);
  });
  return sorted.slice(0, 5);
}

/**
 * Methods to pivot to: eligible unstuck methods of this or an earlier stage
 * first (another chapter than the last round, not run in the last three
 * rounds), then other eligible methods of the current stage. When none of
 * those qualify, every eligible method of this or an earlier stage.
 *
 * @precondition at least one method of this or an earlier stage is eligible.
 */
function pivotCandidates(session: Session): Method[] {
  const stageOrder = STAGES.indexOf(session.stage);
  const last = lastRound(session);
  const lastChapter = last === null ? null : methodById(last.methodId).source.chapter;
  const recentIds = new Set(session.history.slice(-3).map((r) => r.methodId));
  const usable = METHODS.filter((m) =>
    isEligible(m, session) &&
    (lastChapter === null || m.source.chapter !== lastChapter) &&
    !recentIds.has(m.id)
  );
  const unstuckTier = usable.filter((m) => m.roles.includes("unstuck") && STAGES.indexOf(m.stage) <= stageOrder);
  // The alien-space move is the first unstuck offer whenever it can run: a
  // pivot is exactly when two far-apart captured ideas are worth combining.
  const alien = unstuckTier.find((m) => m.id === ALIEN_METHOD_ID);
  const orderedUnstuck = alien === undefined ? unstuckTier : [alien, ...unstuckTier.filter((m) => m !== alien)];
  const stageTier = usable.filter((m) => m.stage === session.stage && !unstuckTier.includes(m));
  const combined = [...orderedUnstuck, ...stageTier];
  if (combined.length > 0) return combined.slice(0, 5);

  return METHODS.filter((m) => STAGES.indexOf(m.stage) <= stageOrder && isEligible(m, session)).slice(0, 5);
}

/**
 * Assert a candidate list is non-empty and return it as a non-empty tuple.
 *
 * @throws Error when `list` is empty — the catalog/session pairing left the
 *   director with nothing to offer, which must never be papered over.
 */
function requireNonEmpty(list: readonly Method[], what: string): [Method, ...Method[]] {
  const [first, ...rest] = list;
  if (first === undefined) throw new Error(`Director has no ${what} candidates.`);
  return [first, ...rest];
}

/**
 * The methods the director may offer next: `onward` continues the current
 * stage, `pivot` changes chapter (unstuck methods of this or earlier stages
 * first). Both lists are non-empty; neither offers the last round's method.
 * Stage `final` offers only the final-idea method onward, and the Sifting
 * unstuck methods as pivot.
 *
 * @throws Error when no eligible onward or pivot method exists for the session.
 */
export function candidates(session: Session): { onward: [Method, ...Method[]]; pivot: [Method, ...Method[]] } {
  if (session.stage === "final") {
    const siftUnstuck = METHODS.filter(
      (m) => m.stage === "sift" && m.roles.includes("unstuck") && isEligible(m, session),
    );
    const pivot = siftUnstuck.length > 0
      ? siftUnstuck.slice(0, 5)
      : METHODS.filter((m) => STAGES.indexOf(m.stage) <= STAGES.indexOf("final") && isEligible(m, session)).slice(0, 5);
    return { onward: [methodById(FINAL_METHOD_ID)], pivot: requireNonEmpty(pivot, "pivot") };
  }
  return {
    onward: requireNonEmpty(onwardCandidates(session), "onward"),
    pivot: requireNonEmpty(pivotCandidates(session), "pivot"),
  };
}

/**
 * May the user move on from the current stage? All of the stage's gates must
 * be answered (not skipped) and the stage must have enough productive rounds
 * (survey 4, grid 3, dig 4, sift 3). Never true for `final`.
 */
export function stageReady(session: Session): boolean {
  if (session.stage === "final") return false;
  const answered = answeredMethodIds(session);
  const gatesAnswered = METHODS
    .filter((m) => m.stage === session.stage && m.roles.includes("gate"))
    .every((m) => answered.has(m.id));
  if (!gatesAnswered) return false;
  const productive = session.history.filter(
    (r) => r.stage === session.stage && r.assessment?.productive === true,
  ).length;
  return productive >= PRODUCTIVE_NEEDED[session.stage];
}
