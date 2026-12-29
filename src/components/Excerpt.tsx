/** Long user text, cut short until asked for. */
"use client";

import { useState } from "react";

/** Characters shown before the rest folds away. */
const LIMIT = 280;

/**
 * `text` in full when it has at most `LIMIT` characters, otherwise its start
 * with a button that shows and hides the rest.
 * @postcondition the cut never splits a surrogate pair.
 */
export function Excerpt({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= LIMIT) return text;
  return (
    <>
      {open ? text : `${text.slice(0, LIMIT).replace(/[\uD800-\uDBFF]$/, "")}… `}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="ml-1 text-sm font-medium text-accent underline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {open ? "Show less" : "Show more"}
      </button>
    </>
  );
}
