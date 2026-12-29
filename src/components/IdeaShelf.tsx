/** The idea shelf: the user's own captured quotes, verbatim. */
"use client";

import { useState } from "react";
import { methodById } from "@/engine/catalog/index";
import type { Idea } from "@/engine/session";
import { Excerpt } from "./Excerpt";
import { Panel, smallButtonClass } from "./ui";

/** Quotes shown at once; older ones come back a page at a time. */
const PAGE = 20;

/**
 * The newest captured idea quotes, each naming the method it came from.
 * @precondition `roundMethod` maps every idea's roundId to its method id,
 *   and every such method id is in the catalog.
 */
export function IdeaShelf({ ideas, roundMethod }: { ideas: readonly Idea[]; roundMethod: ReadonlyMap<string, string> }) {
  // Quotes already there on first render stay still; ones captured later light up.
  const [seen] = useState(() => new Set(ideas.map((idea) => idea.id)));
  const [shown, setShown] = useState(PAGE);
  const earlier = Math.max(ideas.length - shown, 0);
  return (
    <Panel label="Idea shelf">
      <h2 className="font-display text-xl font-semibold">Idea shelf</h2>
      <p className="mt-1 text-sm text-muted">Your own words, captured as they came up.</p>
      {ideas.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nothing captured yet. Ideas you state appear here.</p>
      ) : (
        <ul className="mt-3 flex flex-col">
          {earlier > 0 && (
            <li className="pb-3">
              <button type="button" onClick={() => setShown(shown + PAGE)} className={smallButtonClass}>
                Show {Math.min(earlier, PAGE)} earlier of {earlier}
              </button>
            </li>
          )}
          {ideas.slice(earlier).map((idea) => {
            const methodId = roundMethod.get(idea.roundId);
            return (
              <li
                key={idea.id}
                className={`min-w-0 border-t border-border py-3 first:border-t-0 first:pt-0 ${seen.has(idea.id) ? "" : "captured"}`}
              >
                <span className="block [overflow-wrap:anywhere]">
                  “<Excerpt text={idea.quote} />”
                </span>
                {methodId && (
                  <span className="mt-0.5 block text-xs text-muted [overflow-wrap:anywhere]">
                    from {methodById(methodId).title}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
