/** The `table`, `rank`, and `combine` answer components. */
"use client";

import { useState } from "react";
import { blankRow } from "@/engine/answers";
import { useSlideOnReorder } from "@/lib/use-slide-on-reorder";
import { Excerpt } from "../Excerpt";
import {
  FieldLabel,
  StringList,
  inputClass,
  smallButtonClass,
  type AnswerFieldProps,
  type AnswerFormatFor,
} from "../ui";

/** One random option, using the platform RNG. @throws on an empty list. */
function randomPick(options: readonly string[]): string {
  if (options.length === 0) throw new Error("There is nothing to draw.");
  const index = Math.floor(Math.random() * options.length);
  return options[index] ?? options[0]!;
}

type TableRow = { label: string | null; cells: Record<string, string> };

/** Past this many items, moving one up a step at a time is too slow, so each gets a "Top" button. */
const TOP_BUTTON_FROM = 8;

/** Ranked items shown at once; a rank over every captured idea can hold thousands. */
const RANK_PAGE = 30;

/**
 * The `table` control: one fieldset per row, one control per column by type.
 * @precondition `value.kind === "table"` (enforced by `AnswerField`).
 */
export function TableAnswer({
  format,
  value,
  onChange,
  idPrefix,
}: AnswerFieldProps<"table"> & { format: AnswerFormatFor<"table"> }) {
  const rows = value.rows;
  const setRows = (next: TableRow[]) => onChange({ kind: "table", rows: next });
  const setCell = (rowIndex: number, columnId: string, cell: string) =>
    setRows(rows.map((r, i) => (i === rowIndex ? { ...r, cells: { ...r.cells, [columnId]: cell } } : r)));

  return (
    <div className="flex flex-col gap-5">
      {format.rows.from === "options" && rows.length === 0 && (
        <p className="text-sm text-muted">Rows appear here once you have filled in the step above.</p>
      )}
      {rows.map((row, ri) => (
        <fieldset
          key={`${row.label ?? "open"}-${ri}`}
          className={`flex min-w-0 flex-col gap-3 border-t border-border py-4 first:border-t-0 first:pt-0 ${ri > 0 ? "enter-item" : ""}`}
        >
          <legend className="font-display text-base font-semibold">
            <span className="[overflow-wrap:anywhere]">{row.label ?? `Row ${ri + 1}`}</span>
          </legend>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {format.columns.map((column) => {
              const id = `${idPrefix}-r${ri}-${column.id}`;
              const cellValue = row.cells[column.id] ?? "";
              const label = <FieldLabel htmlFor={id} required={column.required}>{column.label}</FieldLabel>;
              if (column.type === "choice") {
                return (
                  <div key={column.id} className="flex min-w-0 flex-col gap-1">
                    {label}
                    <select
                      id={id}
                      value={cellValue}
                      onChange={(e) => setCell(ri, column.id, e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Choose…</option>
                      {column.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              }
              if (column.type === "scale") {
                return (
                  <div key={column.id} className="flex min-w-0 flex-col gap-1">
                    {label}
                    <input
                      id={id}
                      type="number"
                      min={column.min}
                      max={column.max}
                      step={1}
                      value={cellValue}
                      onChange={(e) => setCell(ri, column.id, e.target.value)}
                      className={inputClass}
                    />
                  </div>
                );
              }
              return (
                <div key={column.id} className="flex min-w-0 flex-col gap-1">
                  {label}
                  {column.multiline ? (
                    <textarea
                      id={id}
                      rows={3}
                      value={cellValue}
                      onChange={(e) => setCell(ri, column.id, e.target.value)}
                      className={inputClass}
                    />
                  ) : (
                    <input
                      id={id}
                      type="text"
                      value={cellValue}
                      onChange={(e) => setCell(ri, column.id, e.target.value)}
                      className={inputClass}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {format.rows.from === "open" && (
            <button
              type="button"
              aria-label={`Remove row ${ri + 1}`}
              onClick={() => setRows(rows.filter((_, i) => i !== ri))}
              className={`${smallButtonClass} self-start`}
            >
              Remove row
            </button>
          )}
        </fieldset>
      ))}
      {format.rows.from === "open" && (
        <button
          type="button"
          onClick={() => setRows([...rows, blankRow(format, null)])}
          className={`${smallButtonClass} self-start`}
        >
          Add row
        </button>
      )}
    </div>
  );
}

/**
 * The `rank` control: the resolved order with up/down move buttons.
 * @precondition `value.kind === "rank"` (enforced by `AnswerField`).
 * @postcondition the order handed to `onChange` is a permutation of `value.order`.
 */
export function RankAnswer({
  format,
  value,
  onChange,
}: AnswerFieldProps<"rank"> & { format: AnswerFormatFor<"rank"> }) {
  const list = useSlideOnReorder<HTMLOListElement>(value.order);
  const [shown, setShown] = useState(() => Math.max(RANK_PAGE, format.top ?? 0));
  const hidden = Math.max(value.order.length - shown, 0);
  const move = (index: number, delta: number) => {
    const next = [...value.order];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const item = next[index]!;
    next.splice(index, 1);
    next.splice(target, 0, item);
    // An item pushed below the fold takes the fold with it, so it never vanishes under the pointer.
    if (target >= shown) setShown(shown + RANK_PAGE);
    onChange({ kind: "rank", order: next });
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">
        Put these in order, most important first.
        {format.top !== undefined ? ` The first ${format.top} positions matter.` : ""}
      </p>
      {value.order.length === 0 && (
        <p className="text-sm text-muted">Items appear here once you have filled in the step above.</p>
      )}
      <ol ref={list} className="relative flex flex-col gap-2">
        {value.order.slice(0, shown).map((item, i) => (
          <li
            key={item}
            data-flip-key={item}
            className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border py-2"
          >
            <span aria-hidden="true" className="w-6 shrink-0 text-center font-display text-base font-semibold text-accent tabular-nums">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
              <Excerpt text={item} />
            </span>
            <span className="ml-auto flex shrink-0 gap-1">
              {value.order.length > TOP_BUTTON_FROM && (
                <button
                  type="button"
                  aria-label={`Move ${item} to the top`}
                  disabled={i === 0}
                  onClick={() => move(i, -i)}
                  className={smallButtonClass}
                >
                  Top
                </button>
              )}
              <button
                type="button"
                aria-label={`Move ${item} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
                className={smallButtonClass}
              >
                ↑ Up
              </button>
              <button
                type="button"
                aria-label={`Move ${item} down`}
                disabled={i === value.order.length - 1}
                onClick={() => move(i, 1)}
                className={smallButtonClass}
              >
                ↓ Down
              </button>
            </span>
          </li>
        ))}
      </ol>
      {hidden > 0 && (
        <button type="button" onClick={() => setShown(shown + RANK_PAGE)} className={`self-start ${smallButtonClass}`}>
          Show {Math.min(hidden, RANK_PAGE)} more of {hidden}
        </button>
      )}
    </div>
  );
}

/**
 * The `combine` control: one drawn card per deck (or a random draw), then
 * the list of what the combination suggests.
 * @precondition `value.kind === "combine"` (enforced by `AnswerField`).
 */
export function CombineAnswer({
  format,
  value,
  onChange,
  idPrefix,
  resolve,
}: AnswerFieldProps<"combine"> & { format: AnswerFormatFor<"combine"> }) {
  const setPicks = (next: Record<string, string>) => onChange({ kind: "combine", picks: next, items: value.items });
  const setItems = (next: string[]) => onChange({ kind: "combine", picks: value.picks, items: next });
  return (
    <div className="flex flex-col gap-5">
      {format.decks.map((deck) => {
        const options = resolve(deck.options);
        const selectId = `${idPrefix}-deck-${deck.id}`;
        const current = value.picks[deck.id] ?? "";
        return (
          <div key={deck.id} className="flex min-w-0 flex-col gap-2">
            <FieldLabel htmlFor={selectId}>{deck.label}</FieldLabel>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <select
                id={selectId}
                value={current}
                onChange={(e) => setPicks({ ...value.picks, [deck.id]: e.target.value })}
                className={`${inputClass} w-auto max-w-full flex-1 sm:flex-none`}
              >
                <option value="">Draw a card…</option>
                {options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label={`Draw a random card for ${deck.label}`}
                disabled={options.length === 0}
                onClick={() => setPicks({ ...value.picks, [deck.id]: randomPick(options) })}
                className={smallButtonClass}
              >
                Draw random card
              </button>
            </div>
            {current !== "" && (
              <p key={current} className="draw-card text-sm text-muted">
                Drawn: <span className="[overflow-wrap:anywhere] font-medium text-fg">{current}</span>
              </p>
            )}
          </div>
        );
      })}
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="font-display text-sm font-medium">What this combination suggests (at least {format.min})</legend>
        <StringList
          items={value.items}
          onChange={setItems}
          idFor={(i) => `${idPrefix}-item-${i}`}
          itemLabel={(i) => `Combination idea ${i + 1}`}
          removeAriaLabel={(i) => `Remove combination idea ${i + 1}`}
          addLabel="Add idea"
          addAriaLabel="Add combination idea"
        />
      </fieldset>
    </div>
  );
}
