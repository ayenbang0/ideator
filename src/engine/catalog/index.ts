/**
 * Every method of the book, in book order: the stage files concatenated.
 */
import type { Method } from "../method";
import { ADAPTED } from "./adapted";
import { DIG } from "./dig";
import { FINAL } from "./final";
import { GRID } from "./grid";
import { SIFT_FEEDBACK } from "./sift-feedback";
import { SIFT_SUBTRACT } from "./sift-subtract";
import { SIFT_UNSTUCK } from "./sift-unstuck";
import { SURVEY } from "./survey";

/** All catalog methods in book order (survey, grid, dig, sifting), then the adapted non-book methods, then final. */
export const METHODS: readonly Method[] = [
  ...SURVEY,
  ...GRID,
  ...DIG,
  ...SIFT_SUBTRACT,
  ...SIFT_FEEDBACK,
  ...SIFT_UNSTUCK,
  ...ADAPTED,
  ...FINAL,
];

const byId = new Map(METHODS.map((method) => [method.id, method]));
if (byId.size !== METHODS.length) throw new Error("Catalog method ids must be unique.");

/**
 * The catalog method with `id`.
 * @throws Error when no method has `id`.
 */
export function methodById(id: string): Method {
  const method = byId.get(id);
  if (!method) throw new Error(`Unknown method: ${id}`);
  return method;
}

/**
 * True exactly when a catalog method has `id`; the session schema's gate for
 * stored ids.
 */
export function isMethodId(id: string): boolean {
  return byId.has(id);
}
