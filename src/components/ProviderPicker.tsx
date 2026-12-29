/**
 * Provider + model + credential picking, shared by intake and by the
 * session view: a resumed session (or a wrong key on the first turn) must
 * be able to change provider, model and key without starting over.
 *
 * The model list is stored together with the provider and key it was fetched
 * for, so another provider's (or key's) models are never offered.
 */
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  SIGNIN_PROVIDERS,
  type ProviderId,
  type ProviderInfo,
  type ProvidersResponse,
  type SigninProvider,
  type UnavailableLogin,
} from "@/engine/api";
import { fetchModels, readApiKey, writeApiKey } from "@/lib/http-client";
import { useBrainstormStore } from "@/lib/store";
import { SigninTerminal } from "./SigninTerminal";
import { ModelSelect, type ModelChoices } from "./ModelSelect";
import { FieldLabel, inputClass } from "./ui";

/** What the dropdown adds after a provider's name, so its two sign-in kinds are told apart. */
const AUTH_SUFFIXES: Record<ProviderInfo["auth"], string> = {
  "api-key": " (API key)",
  "sign-in": " (sign-in)",
  none: "",
};

/** The full picker contract between `useProviderPicker` and `ProviderPicker`. */
export type ProviderPickerState = {
  provider: ProviderId | "";
  model: string;
  setModel: (model: string) => void;
  selected: ProvidersResponse["providers"][number] | undefined;
  providers: ProvidersResponse["providers"];
  apiKey: string;
  onKeyChange: (value: string) => void;
  onProviderChange: (next: ProviderId | "") => void;
  choices: ModelChoices;
  onSignedInChange: (ok: boolean) => void;
};

/**
 * All picker state and handlers, bound to the brainstorm store.
 * @precondition `data` is the latest `/api/providers` response, or null
 *   while it has not loaded (the picker then offers no providers).
 * @postcondition `choices` is "ready" only when the selected provider is
 *   enabled, has its credential, and its models were listed with it.
 */
export function useProviderPicker(data: ProvidersResponse | null): ProviderPickerState {
  const provider = useBrainstormStore((s) => s.provider);
  const model = useBrainstormStore((s) => s.model);
  const setProvider = useBrainstormStore((s) => s.setProvider);
  const setModel = useBrainstormStore((s) => s.setModel);
  const signedInProvider = useBrainstormStore((s) => s.signedInProvider);
  const setSignedInProvider = useBrainstormStore((s) => s.setSignedInProvider);

  const [apiKey, setApiKey] = useState(() => (provider ? readApiKey(provider) : ""));
  const [fetched, setFetched] = useState<{ provider: ProviderId; apiKey: string; choices: ModelChoices } | null>(null);

  const providers = data?.providers ?? [];
  const selected = providers.find((p) => p.id === provider);
  const signedIn = signedInProvider !== null && signedInProvider === provider;

  /** What stops a model listing right now, or null when one can be made. */
  const blocked: ModelChoices | null = !selected?.enabled
    ? { status: "no-provider" }
    : selected.auth === "api-key" && apiKey.trim() === ""
      ? { status: "needs-key" }
      : selected.auth === "sign-in" && !signedIn
        ? { status: "needs-sign-in" }
        : null;
  const choices: ModelChoices =
    blocked ?? (fetched?.provider === provider && fetched.apiKey === apiKey ? fetched.choices : { status: "loading" });
  const listable = blocked === null;

  // Fetch the model list when the provider (or key) changes, debounced for keys.
  useEffect(() => {
    if (!provider || !listable) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchModels(provider, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setFetched({ provider, apiKey, choices: { status: "ready", models: res.models } });
          const current = useBrainstormStore.getState().model;
          if (res.models.length > 0 && !res.models.some((m) => m.id === current)) {
            setModel(res.models[0]!.id);
          }
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          const message = err instanceof Error ? err.message : "Could not load models.";
          setFetched({ provider, apiKey, choices: { status: "failed", message } });
        });
    }, selected?.auth === "api-key" ? 700 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [provider, apiKey, listable, selected?.auth, setModel]);

  /** Switch provider: load its saved key and clear the model (the store does). */
  const onProviderChange = (next: ProviderId | "") => {
    setApiKey(next ? readApiKey(next) : "");
    setProvider(next);
  };

  /** Store or clear the current provider's API key (session storage only). */
  const onKeyChange = (value: string) => {
    setApiKey(value);
    if (provider) writeApiKey(provider, value);
  };

  /**
   * Record a sign-in outcome for the provider the terminal belongs to.
   * Stable per provider: the terminal's effects depend on it, so a new
   * identity each render would restart its status check and its stream.
   */
  const onSignedInChange = useCallback(
    (ok: boolean) => {
      const isSignin = (p: ProviderId | ""): p is SigninProvider =>
        (SIGNIN_PROVIDERS as readonly string[]).includes(p);
      setSignedInProvider(ok && isSignin(provider) ? provider : null);
    },
    [provider, setSignedInProvider],
  );

  return {
    provider,
    model,
    setModel,
    selected,
    providers,
    apiKey,
    onKeyChange,
    onProviderChange,
    choices,
    onSignedInChange,
  };
}


/**
 * The provider/model/credential controls, driven by `useProviderPicker`.
 * @precondition `picker` comes from `useProviderPicker` in the same tree.
 */
export function ProviderPicker({
  picker,
  unavailable,
}: {
  picker: ProviderPickerState;
  unavailable?: readonly UnavailableLogin[];
}) {
  const { provider, model, setModel, selected, providers, apiKey, onKeyChange, onProviderChange, choices, onSignedInChange } =
    picker;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <FieldLabel htmlFor="provider">Provider</FieldLabel>
        <select
          id="provider"
          value={provider}
          onChange={(e) => onProviderChange(e.target.value === "" ? "" : (e.target.value as ProviderId))}
          className={inputClass}
        >
          <option value="">Choose a provider…</option>
          {/* The test provider is listed only where a server switches it on. */}
          {providers
            .filter((p) => p.enabled || p.id !== "scripted")
            .map((p) => (
              <option key={p.id} value={p.id} disabled={!p.enabled}>
                {p.label}
                {AUTH_SUFFIXES[p.auth]}
                {p.enabled ? "" : " (unavailable)"}
              </option>
            ))}
        </select>
        {selected?.note && selected.enabled === false && (
          <p className="text-sm text-muted [overflow-wrap:anywhere]">{selected.note}</p>
        )}
      </div>

      {selected?.auth === "api-key" && (
        <div className="enter-item flex min-w-0 flex-col gap-1.5">
          <FieldLabel htmlFor="api-key">API key for {selected.label}</FieldLabel>
          <input
            id="api-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => onKeyChange(e.target.value)}
            aria-describedby="api-key-help"
            className={inputClass}
          />
          <p id="api-key-help" className="text-sm text-muted">
            Sent with each request only, kept in this tab&apos;s session storage, never saved with your brainstorm.
          </p>
        </div>
      )}

      {selected?.auth === "sign-in" && (provider === "claude-code" || provider === "antigravity") && (
        <SigninTerminal key={provider} provider={provider} label={selected.label} onSignedInChange={onSignedInChange} />
      )}

      <ModelSelect choices={choices} model={model} onChange={setModel} />

      {unavailable !== undefined && unavailable.length > 0 && (
        <details className="unfold min-w-0 border-t border-border pt-3">
          <summary className="min-h-11 cursor-pointer py-2 font-display text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent">
            Logins this site leaves out, and why
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {unavailable.map((login) => (
              <li key={login.label} className="min-w-0 text-sm">
                <span className="font-medium">{login.label}:</span>{" "}
                <span className="[overflow-wrap:anywhere]">{login.reason}</span>{" "}
                <a
                  href={login.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent underline [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {login.sourceUrl}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
