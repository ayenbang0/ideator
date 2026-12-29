/**
 * Dev-only segmented control for the `?data=` worst-case toggle. Shown only when
 * the URL already carries `data`, so the normal dev page stays clean; `demo` is
 * the real stored session. Selecting a segment reloads the page.
 */
"use client";

import { useSyncExternalStore } from "react";

const SEGMENTS = [
  ["demo", "Demo data"],
  ["worst", "Worst case"],
  ["empty", "Empty"],
  ["one", "One"],
  ["huge", "2,000 ideas"],
] as const;

const subscribe = () => () => {};

export function DataToggle() {
  const current = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get("data"),
    () => null,
  );
  if (current === null) return null;
  return (
    <nav
      aria-label="Fixture data"
      style={{ fontFamily: "system-ui" }}
      className="fixed bottom-2 left-1/2 z-50 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 gap-0.5 overflow-x-auto rounded-full bg-neutral-300 p-0.5 text-xs whitespace-nowrap text-neutral-900"
    >
      {SEGMENTS.map(([value, label]) => (
        <a
          key={value}
          href={`?data=${value}`}
          aria-current={current === value ? "page" : undefined}
          className="rounded-full px-2.5 py-1 aria-[current=page]:bg-white"
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
