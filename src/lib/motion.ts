/** Helpers for the CSS motion classes declared in app/globals.css. */
import type { CSSProperties } from "react";

/**
 * Inline style that delays an element's `enter-*`/`ring-*` animation.
 *
 * @precondition `ms` is a finite, non-negative number of milliseconds.
 * @throws {RangeError} otherwise.
 */
export function delayed(ms: number): CSSProperties {
  if (!Number.isFinite(ms) || ms < 0) throw new RangeError(`Invalid delay: ${ms}`);
  return { "--delay": `${ms}ms` } as CSSProperties;
}
