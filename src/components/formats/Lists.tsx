/** The `list`, `choice`, and `scale` answer components. */
"use client";

import {
  FieldLabel,
  RadioPills,
  StringList,
  inputClass,
  type AnswerFieldProps,
  type AnswerFormatFor,
} from "../ui";

/**
 * The `list` control: an editable string list per section.
 * @precondition `value.kind === "list"` (enforced by `AnswerField`).
 */
export function ListAnswer({
  format,
  value,
  onChange,
  idPrefix,
}: AnswerFieldProps<"list"> & { format: AnswerFormatFor<"list"> }) {
  const setSection = (sectionId: string, items: string[]) =>
    onChange({ kind: "list", sections: { ...value.sections, [sectionId]: items } });
  return (
    <div className="flex flex-col gap-5">
      {format.sections.map((section) => (
        <fieldset key={section.id} className="flex min-w-0 flex-col gap-2">
          <legend className="font-display text-sm font-medium text-fg">
            <span className="[overflow-wrap:anywhere]">{section.label}</span>{" "}
            <span className="font-normal text-muted">(at least {section.min})</span>
          </legend>
          <StringList
            items={value.sections[section.id] ?? [""]}
            onChange={(items) => setSection(section.id, items)}
            idFor={(i) => `${idPrefix}-${section.id}-${i}`}
            itemLabel={(i) => `${section.label}, item ${i + 1}`}
            removeAriaLabel={(i) => `Remove item ${i + 1} from ${section.label}`}
            addLabel="Add item"
            addAriaLabel={`Add item to ${section.label}`}
          />
        </fieldset>
      ))}
    </div>
  );
}

/**
 * The `choice` control: checkboxes for the resolved options, plus a custom
 * text box when the format allows one.
 * @precondition `value.kind === "choice"` (enforced by `AnswerField`).
 */
export function ChoiceAnswer({
  format,
  value,
  onChange,
  idPrefix,
  resolve,
}: AnswerFieldProps<"choice"> & { format: AnswerFormatFor<"choice"> }) {
  const options = resolve(format.options);
  const custom = value.custom ?? "";
  const toggle = (option: string) =>
    onChange({
      kind: "choice",
      selected: value.selected.includes(option)
        ? value.selected.filter((s) => s !== option)
        : [...value.selected, option],
      custom: custom || undefined,
    });
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="font-display text-sm font-medium text-fg">
        Choose at least {format.min}
        {format.max !== format.min ? ` and at most ${format.max}` : ""}
      </legend>
      {options.map((option, index) => {
        // Indexed, not derived from the text: two non-Latin options would slug to the same id.
        const id = `${idPrefix}-choice-${index}`;
        return (
          <label key={option} htmlFor={id} className="flex min-h-11 min-w-0 items-center gap-3 text-base">
            <input
              id={id}
              type="checkbox"
              checked={value.selected.includes(option)}
              onChange={() => toggle(option)}
              className="size-5 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-accent"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{option}</span>
          </label>
        );
      })}
      {format.allowCustom && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <FieldLabel htmlFor={`${idPrefix}-custom`}>Add your own</FieldLabel>
          <input
            id={`${idPrefix}-custom`}
            type="text"
            value={custom}
            onChange={(e) => onChange({ kind: "choice", selected: value.selected, custom: e.target.value || undefined })}
            className={inputClass}
          />
        </div>
      )}
    </fieldset>
  );
}

/**
 * The `scale` control: one radio-pill group per statement.
 * @precondition `value.kind === "scale"` (enforced by `AnswerField`).
 */
export function ScaleAnswer({
  format,
  value,
  onChange,
  idPrefix,
}: AnswerFieldProps<"scale"> & { format: AnswerFormatFor<"scale"> }) {
  const marks: number[] = [];
  for (let n = format.min; n <= format.max; n++) marks.push(n);
  return (
    <div className="flex flex-col gap-5">
      {format.statements.map((statement) => (
        <fieldset key={statement.id} className="flex min-w-0 flex-col gap-2">
          <legend className="font-display text-sm font-medium text-fg">
            <span className="[overflow-wrap:anywhere]">{statement.label}</span>
          </legend>
          <p className="text-xs text-muted">
            {format.min} = {format.minLabel} · {format.max} = {format.maxLabel}
          </p>
          <RadioPills
            name={`${idPrefix}-${statement.id}`}
            groupLabel={statement.label}
            selected={value.values[statement.id] === undefined ? "" : String(value.values[statement.id])}
            onSelect={(picked) =>
              onChange({ kind: "scale", values: { ...value.values, [statement.id]: Number(picked) } })
            }
            options={marks.map((n) => ({
              value: String(n),
              label: n,
              inputId: `${idPrefix}-${statement.id}-${n}`,
              ariaLabel: `${statement.label}: ${n}`,
            }))}
          />
        </fieldset>
      ))}
    </div>
  );
}
