/**
 * Shared UI for the brainstorm screens: the control classes and the small
 * building blocks (panel, primary button, string-list editor, radio pills,
 * field label) every screen composes, plus the answer-field props contract
 * and the frame/timer each format component renders inside.
 */
"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Answer, AnswerFormat, FormatKind, OptionResolver } from "@/engine/formats";
import { GlassButton, type GlassButtonProps } from "./liquid-glass/glass-button";

/** The answer value of one format kind. */
export type AnswerValue<K extends FormatKind> = Extract<Answer, { kind: K }>;
/** The format definition of one format kind. */
export type AnswerFormatFor<K extends FormatKind> = Extract<AnswerFormat, { kind: K }>;

/**
 * Props of the answer component for kind `K`: the value, its change handler
 * and the option resolver are all narrowed to that kind, so a component
 * never re-checks (or casts) what `AnswerField` already paired up.
 * @precondition `value.kind === K`.
 */
export type AnswerFieldProps<K extends FormatKind = FormatKind> = {
  /** Stable id prefix so every control gets a unique label/input pair. */
  idPrefix: string;
  stepId: string;
  value: AnswerValue<K>;
  onChange: (answer: AnswerValue<K>) => void;
  resolve: OptionResolver;
};

export const inputClass =
  "w-full min-w-0 rounded-[4px] border border-border bg-surface px-3 py-2 text-base text-fg placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent";

/** Press-down and state-change feedback for anything clickable that is not glass. */
export const pressClass =
  "transition-[scale,color,background-color,border-color] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none";

export const smallButtonClass = `${pressClass} inline-flex min-h-11 items-center justify-center gap-2 rounded-[4px] border border-border bg-transparent px-3 py-1.5 font-display text-sm font-medium text-fg hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-50`;

/**
 * A titled section: a hairline rule and open ground, never a boxed card.
 * @postcondition exactly one `<section>` with the panel classes.
 */
export function Panel({
  label,
  className = "",
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className={`min-w-0 border-t border-border pt-5 ${className}`}>
      {children}
    </section>
  );
}

/** Squares a glass button to match the fields, with the forest focus ring instead of the kit's blue one. */
export const glassCornerClass = "min-h-11 rounded-[4px] font-display focus-visible:!ring-accent";

/**
 * The one accent-filled action button (submit, continue, move stage).
 * @precondition `disabled` is honoured by the underlying button.
 */
export function PrimaryButton({ className = "", children, ...rest }: GlassButtonProps) {
  return (
    <GlassButton material="tinted" {...rest} className={`bg-amber text-fg ${glassCornerClass} ${className}`}>
      {children}
    </GlassButton>
  );
}

/**
 * A `label` with its required marker announced to screen readers and shown
 * as a star visually. @precondition `htmlFor` is the labelled control's id.
 */
export function FieldLabel({
  htmlFor,
  required = false,
  className = "font-display text-sm font-medium text-fg",
  children,
}: {
  htmlFor: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className={className}>
      <span className="[overflow-wrap:anywhere]">{children}</span>
      {required && (
        <>
          {" "}
          <span aria-hidden="true" className="text-danger">
            *
          </span>
          <span className="sr-only">(required)</span>
        </>
      )}
    </label>
  );
}

/**
 * An editable list of strings: one labelled input per item, a remove button
 * per item once there is more than one, and an add link.
 * @postcondition `onChange` always receives the full next list, never an
 * empty one; the component holds no list state of its own.
 */
export function StringList({
  items,
  onChange,
  idFor,
  itemLabel,
  removeAriaLabel,
  addLabel,
  addAriaLabel,
}: {
  items: readonly string[];
  onChange: (items: string[]) => void;
  idFor: (index: number) => string;
  itemLabel: (index: number) => string;
  removeAriaLabel: (index: number) => string;
  addLabel: string;
  addAriaLabel: string;
}) {
  return (
    <>
      {items.map((item, i) => {
        const id = idFor(i);
        return (
          <div key={i} className={`flex min-w-0 items-start gap-2 ${i > 0 ? "enter-item" : ""}`}>
            <label htmlFor={id} className="sr-only">
              {itemLabel(i)}
            </label>
            <input
              id={id}
              type="text"
              value={item}
              onChange={(e) => onChange(items.map((v, j) => (j === i ? e.target.value : v)))}
              className={inputClass}
            />
            {items.length > 1 && (
              <button
                type="button"
                aria-label={removeAriaLabel(i)}
                onClick={() => onChange(items.filter((_, j) => j !== i))}
                className={smallButtonClass}
              >
                Remove
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        aria-label={addAriaLabel}
        onClick={() => onChange([...items, ""])}
        className={`${pressClass} min-h-11 self-start font-display text-sm text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent`}
      >
        {addLabel}
      </button>
    </>
  );
}

/** One pill of a `RadioPills` group. */
export type RadioPillOption = {
  value: string;
  label: ReactNode;
  inputId: string;
  ariaLabel?: string;
};

/**
 * A radiogroup of pill labels over visually-hidden radio inputs.
 * @precondition `name` is unique per group instance (shared by its inputs).
 * @postcondition selecting a pill calls `onSelect` with that pill's value.
 */
export function RadioPills({
  name,
  groupLabel,
  options,
  selected,
  onSelect,
}: {
  name: string;
  groupLabel: string;
  options: readonly RadioPillOption[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={groupLabel}>
      {options.map((option) => {
        const checked = selected === option.value;
        return (
          <label
            key={option.value}
            htmlFor={option.inputId}
            className={`${pressClass} inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[4px] border px-3 font-display text-base [overflow-wrap:anywhere] focus-within:outline-2 focus-within:outline-accent ${
              checked ? "border-accent bg-accent text-accent-fg" : "border-border bg-transparent text-fg"
            }`}
          >
            <input
              id={option.inputId}
              type="radio"
              name={name}
              value={option.value}
              checked={checked}
              onChange={() => onSelect(option.value)}
              className="sr-only focus-visible:outline-2 focus-visible:outline-accent"
              aria-label={option.ariaLabel}
            />
            {option.label}
          </label>
        );
      })}
    </div>
  );
}

/** Visible countdown that never blocks submitting; at zero it just stays at 0:00. */
export function FormatTimer({ seconds }: { seconds: number }) {
  const [startedAt] = useState(() => Date.now());
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const tick = window.setInterval(() => {
      setLeft(Math.max(0, seconds - Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(tick);
  }, [seconds, startedAt]);
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");
  return (
    <p role="timer" aria-label={`Time remaining ${mm}:${ss}`} className="font-display text-sm text-muted tabular-nums">
      Time left: {mm}:{ss}
    </p>
  );
}

/**
 * Wrap a format component so tests can find it by kind and by step.
 * @postcondition `data-testid="format-<kind>"` and `data-step-id` are set.
 */
export function FormatFrame({
  kind,
  stepId,
  children,
}: {
  kind: string;
  stepId: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={`format-${kind}`} data-step-id={stepId} className="min-w-0">
      {children}
    </div>
  );
}
