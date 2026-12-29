/** Slides reordered list items from their old place to the new one. */
import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Attach the returned ref to a list; when `order` changes, each moved child
 * slides into its new place instead of jumping there (FLIP, transform only).
 * A move made mid-slide continues from where the child is on screen.
 *
 * @precondition the list is positioned, and every direct child is an element
 *   with a `data-flip-key` unique in the list, matching an entry of `order`.
 * @postcondition unmoved and newly added children, and users who ask for
 *   reduced motion, get no animation.
 * @throws {Error} when a child has no `data-flip-key`.
 */
export function useSlideOnReorder<T extends HTMLElement>(order: readonly string[]): RefObject<T | null> {
  const list = useRef<T>(null);
  const previous = useRef<{ order: string; tops: Map<string, number> } | null>(null);
  const signature = JSON.stringify(order);

  // Runs after every commit so the remembered positions are never stale.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const before = previous.current;
    const slide =
      before !== null && before.order !== signature && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tops = new Map<string, number>();
    for (const child of element.children as HTMLCollectionOf<HTMLElement>) {
      const key = child.dataset.flipKey;
      if (key === undefined) throw new Error("useSlideOnReorder: a list child has no data-flip-key.");
      tops.set(key, child.offsetTop);
      const from = slide ? before.tops.get(key) : undefined;
      if (from === undefined || from === child.offsetTop) continue;
      child.animate([{ transform: `translateY(${from - child.offsetTop}px)` }, { transform: "translateY(0)" }], {
        duration: 220,
        easing: "cubic-bezier(0.77, 0, 0.175, 1)",
        // Added to any slide still running, so a second move never jumps.
        composite: "add",
      });
    }
    previous.current = { order: signature, tops };
  });

  return list;
}
