/** The `text` and `fields` answer components. */
"use client";

import { FieldLabel, inputClass, type AnswerFieldProps, type AnswerFormatFor } from "../ui";

/**
 * The `text` control (single-line or multiline).
 * @precondition `value.kind === "text"` (enforced by `AnswerField`).
 */
export function TextAnswer({ format, value, onChange, idPrefix }: AnswerFieldProps<"text"> & { format: AnswerFormatFor<"text"> }) {
  const id = `${idPrefix}-answer`;
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel htmlFor={id}>Your answer</FieldLabel>
      {format.multiline ? (
        <textarea
          id={id}
          rows={5}
          value={value.text}
          onChange={(e) => onChange({ kind: "text", text: e.target.value })}
          className={inputClass}
        />
      ) : (
        <input
          id={id}
          type="text"
          value={value.text}
          onChange={(e) => onChange({ kind: "text", text: e.target.value })}
          className={inputClass}
        />
      )}
    </div>
  );
}

/**
 * The `fields` control: one labelled textarea per field.
 * @precondition `value.kind === "fields"` (enforced by `AnswerField`).
 */
export function FieldsAnswer({
  format,
  value,
  onChange,
  idPrefix,
}: AnswerFieldProps<"fields"> & { format: AnswerFormatFor<"fields"> }) {
  return (
    <div className="flex flex-col gap-4">
      {format.fields.map((field) => {
        const id = `${idPrefix}-${field.id}`;
        return (
          <div key={field.id} className="flex min-w-0 flex-col gap-1.5">
            <FieldLabel htmlFor={id} required={field.required}>
              {field.label}
            </FieldLabel>
            <textarea
              id={id}
              rows={2}
              required={field.required}
              value={value.values[field.id] ?? ""}
              onChange={(e) => onChange({ kind: "fields", values: { ...value.values, [field.id]: e.target.value } })}
              className={inputClass}
            />
          </div>
        );
      })}
    </div>
  );
}
