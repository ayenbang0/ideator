/**
 * Intake: the provider picker, any providers-load error, and the starting
 * prompt. The picker itself (`ProviderPicker`) is shared with the session
 * view so a resumed session can still change provider/model/key.
 */
"use client";

import { useState } from "react";
import type { ProvidersResponse } from "@/engine/api";
import { delayed } from "@/lib/motion";
import { ProviderPicker, useProviderPicker } from "./ProviderPicker";
import { FieldLabel, PrimaryButton, inputClass, smallButtonClass } from "./ui";

type Props = {
  data: ProvidersResponse | null;
  loadError: string | null;
  busy: boolean;
  onStart: (prompt: string) => void;
  onRetryProviders: () => void;
};

/**
 * The start-a-brainstorm form.
 * @precondition `onStart` is only called with a non-blank prompt and a model
 *   picked from the list its provider and credential returned.
 */
export function Intake({ data, loadError, busy, onStart, onRetryProviders }: Props) {
  const picker = useProviderPicker(data);
  const [prompt, setPrompt] = useState("");

  const canStart =
    prompt.trim().length > 0 &&
    picker.choices.status === "ready" &&
    picker.choices.models.some((m) => m.id === picker.model) &&
    !busy;

  return (
    <section aria-label="Start a brainstorm" className="flex w-full max-w-2xl min-w-0 flex-col gap-6">
      <div className="enter-title min-w-0">
        <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">Start from a rough prompt</h1>
        <p className="mt-3 max-w-prose text-lg text-muted">
          Give a rough prompt — a topic, a problem, a half-formed want. The agent will ask questions from there; you
          supply every idea.
        </p>
      </div>

      {loadError && (
        <div role="alert" className="enter-item flex flex-wrap items-center gap-3 rounded-[4px] border border-danger bg-surface p-3">
          <p className="min-w-0 flex-1 text-danger [overflow-wrap:anywhere]">{loadError}</p>
          <button type="button" onClick={onRetryProviders} className={smallButtonClass}>
            Retry
          </button>
        </div>
      )}

      <div className="enter-rise min-w-0" style={delayed(90)}>
        <ProviderPicker picker={picker} unavailable={data?.unavailable} />
      </div>

      <div className="enter-rise flex min-w-0 flex-col gap-1.5" style={delayed(170)}>
        <FieldLabel htmlFor="start-prompt">What do you want to explore?</FieldLabel>
        <textarea
          id="start-prompt"
          rows={3}
          maxLength={500}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. Product idea for Aerospace"
          className={inputClass}
        />
      </div>

      <div className="enter-rise" style={delayed(240)}>
        <PrimaryButton size="lg" disabled={!canStart} onClick={() => onStart(prompt)}>
          {busy ? "Starting…" : "Start brainstorming"}
        </PrimaryButton>
      </div>
    </section>
  );
}
