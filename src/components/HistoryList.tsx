/** The full history: every answered round with its questions, answers, and judgment. */
"use client";

import { useState } from "react";
import { describeAnswer, type AnswerBlock } from "@/engine/describe-answer";
import { Excerpt } from "./Excerpt";
import { methodById } from "@/engine/catalog/index";
import { STAGE_LABELS } from "@/engine/method";
import type { AnsweredRound } from "@/engine/session";
import { Markdown } from "./Markdown";
import { Panel, smallButtonClass } from "./ui";

/**
 * One answer block as plain interface elements.
 * @precondition `block` comes from `describeAnswer` (labels already resolved).
 */
function BlockView({ block }: { block: AnswerBlock }) {
  switch (block.kind) {
    case "text":
      return (
        <p className="max-w-prose text-sm [overflow-wrap:anywhere]">
          {block.label !== null && <span className="font-medium">{block.label}: </span>}
          <Excerpt text={block.text} />
        </p>
      );
    case "items": {
      const list = block.ordered ? (
        <ol className="max-w-prose list-decimal pl-5 text-sm">
          {block.items.map((item, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              {item}
            </li>
          ))}
        </ol>
      ) : (
        <ul className="max-w-prose list-disc pl-5 text-sm">
          {block.items.map((item, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              {item}
            </li>
          ))}
        </ul>
      );
      return (
        <div className="min-w-0">
          {block.label !== null && <p className="text-sm font-medium [overflow-wrap:anywhere]">{block.label}</p>}
          {list}
        </div>
      );
    }
    case "rating":
      return (
        <p className="text-sm [overflow-wrap:anywhere]">
          <span className="font-medium">{block.label}: </span>
          {block.value}
          {block.min !== null && block.max !== null
            ? ` of ${block.min}–${block.max}` +
              (block.minLabel !== null && block.maxLabel !== null
                ? ` (${block.minLabel} ${block.min} to ${block.maxLabel} ${block.max})`
                : "")
            : ""}
        </p>
      );
    case "table": {
      const hasRowLabels = block.rows.some((row) => row.label !== null);
      return (
        <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Answer table">
          {/* A floor per column: below it the region scrolls instead of breaking words letter by letter. */}
          <table
            className="w-full border-collapse text-left text-sm"
            style={{ minWidth: `${(block.columns.length + (hasRowLabels ? 1 : 0)) * 8}rem` }}
          >
            <thead>
              <tr className="border-b border-border">
                {hasRowLabels && <th className="px-2 py-1 font-semibold">Row</th>}
                {block.columns.map((column, i) => (
                  <th key={i} className="px-2 py-1 font-semibold [overflow-wrap:anywhere]">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-b border-border">
                  {hasRowLabels && <td className="px-2 py-1 [overflow-wrap:anywhere]">{row.label ?? "—"}</td>}
                  {row.cells.map((cell, c) => (
                    <td key={c} className="px-2 py-1 [overflow-wrap:anywhere]">
                      {cell.trim() !== "" ? cell : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case "sketch":
      return (
        <p className="max-w-prose text-sm [overflow-wrap:anywhere]">
          {block.caption.trim() !== "" ? (
            <>
              <span className="font-medium">Caption: </span>
              {block.caption}
            </>
          ) : (
            <>
              <span className="font-medium">Shape: </span>
              {block.shape}
            </>
          )}
        </p>
      );
    case "photo":
      return (
        <div className="min-w-0">
          {block.image !== undefined && (
            // eslint-disable-next-line @next/next/no-img-element -- user-provided data URL, not an optimised asset
            <img src={block.image} alt="" className="mb-1 max-h-40 w-auto max-w-full rounded-[4px] object-contain" />
          )}
          <p className="text-sm [overflow-wrap:anywhere]">
            <span className="font-medium">{block.label}: </span>
            {block.caption.trim() !== "" ? block.caption : "(no caption)"}
          </p>
        </div>
      );
  }
}

/** One round's lead, answers, and judgment. */
function RoundBody({ round }: { round: AnsweredRound }) {
  const method = methodById(round.methodId);
  return (
    <div className="pb-1">
      <Markdown source={round.lead} className="mt-1 text-sm text-muted" />
      {round.skipped ? (
        <p className="mt-1 text-sm text-muted italic">Skipped</p>
      ) : (
        <div className="mt-2 flex flex-col gap-2">
          {method.steps.map((step) => {
            const answer = round.answers[step.id];
            if (!answer) return null;
            const blocks = describeAnswer(answer, step.format);
            return (
              <div key={step.id} className="min-w-0">
                <p className="text-sm font-medium [overflow-wrap:anywhere]">{step.prompt}</p>
                {blocks.length > 0 ? (
                  <div className="mt-1 flex flex-col gap-1">
                    {blocks.map((block, i) => (
                      <BlockView key={i} block={block} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">(no answer)</p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {round.assessment && (
        <div className="mt-2 text-sm text-muted">
          <p className="font-medium text-fg">
            {round.assessment.productive === null
              ? "Not judged"
              : round.assessment.productive
                ? "Productive"
                : "Not productive"}
          </p>
          <Markdown source={round.assessment.reason} />
        </div>
      )}
    </div>
  );
}

/** A round as a disclosure; its body is only built while open, so long sessions stay light. */
function RoundEntry({ round, initiallyOpen }: { round: AnsweredRound; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const method = methodById(round.methodId);
  return (
    <details className="unfold min-w-0" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer py-2 focus-visible:outline-2 focus-visible:outline-accent">
        <h3 className="inline font-display text-base font-semibold [overflow-wrap:anywhere]">
          {method.title}
          <span className="ml-2 font-normal text-muted">
            {STAGE_LABELS[round.stage]} · {method.source.pages}
          </span>
        </h3>
      </summary>
      {open && <RoundBody round={round} />}
    </details>
  );
}

/** Rounds shown at once; older ones come back a page at a time. */
const PAGE = 10;

/**
 * Answered rounds, newest first and the newest unfolded: method title and
 * stage, then on unfolding the lead, each step's prompt with its answer drawn
 * from `describeAnswer` blocks, and the assessment.
 * @precondition every round's methodId is in the catalog
 * (the session schema rejects unknown ids on load).
 */
export function HistoryList({ history }: { history: readonly AnsweredRound[] }) {
  // Rounds already there on first render stay still; ones answered later rise in.
  const [seen] = useState(() => new Set(history.map((round) => round.id)));
  const [shown, setShown] = useState(PAGE);
  if (history.length === 0) return null;
  const earlier = Math.max(history.length - shown, 0);
  return (
    <Panel label="History">
      <h2 className="font-display text-xl font-semibold">History</h2>
      <ol className="mt-3 flex flex-col gap-2">
        {history
          .slice(earlier)
          .reverse()
          .map((round, index) => (
            <li
              key={round.id}
              className={`min-w-0 border-t border-border first:border-t-0 ${seen.has(round.id) ? "" : "enter-item"}`}
            >
              <RoundEntry round={round} initiallyOpen={index === 0} />
            </li>
          ))}
      </ol>
      {earlier > 0 && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className={`mt-3 ${smallButtonClass}`}>
          Show {Math.min(earlier, PAGE)} earlier of {earlier}
        </button>
      )}
    </Panel>
  );
}
