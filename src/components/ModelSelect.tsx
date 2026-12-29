/** The model dropdown: the only way a model is chosen. */
"use client";

import { FieldLabel, inputClass } from "./ui";

export type ModelOption = { id: string; label: string };

/** Why the dropdown has, or lacks, models. Exactly one status holds. */
export type ModelChoices =
  | { status: "ready"; models: readonly ModelOption[] }
  | { status: "failed"; message: string }
  | { status: "no-provider" }
  | { status: "needs-key" }
  | { status: "needs-base-url" }
  | { status: "needs-sign-in" }
  | { status: "loading" };

/** What the closed dropdown reads while there is nothing to pick. */
const EMPTY_LABEL: Record<ModelChoices["status"], string> = {
  ready: "No models available",
  failed: "Models could not be loaded",
  "no-provider": "Choose a provider first",
  "needs-key": "Enter your API key to list models",
  "needs-base-url": "Enter the base URL to list models",
  "needs-sign-in": "Sign in to list models",
  loading: "Loading models…",
};

/**
 * A `<select>` of the provider's models; never free text.
 * @precondition with a non-empty ready list, `model` is one of its ids or the
 *   parent is about to set it to one.
 * @postcondition without a model to offer, the select is disabled and its
 *   only option says why; a failure's message is announced below it.
 */
export function ModelSelect({
  choices,
  model,
  onChange,
}: {
  choices: ModelChoices;
  model: string;
  onChange: (model: string) => void;
}) {
  const models = choices.status === "ready" ? choices.models : [];
  const empty = models.length === 0;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <FieldLabel htmlFor="model">Model</FieldLabel>
      <select
        id="model"
        value={empty ? "" : model}
        disabled={empty}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} disabled:cursor-not-allowed disabled:text-muted`}
      >
        {empty ? (
          <option value="">{EMPTY_LABEL[choices.status]}</option>
        ) : (
          models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))
        )}
      </select>
      {choices.status === "failed" && (
        <p role="alert" className="enter-item text-sm text-danger [overflow-wrap:anywhere]">
          {choices.message}
        </p>
      )}
    </div>
  );
}
