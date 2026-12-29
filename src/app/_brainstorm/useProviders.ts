"use client";

import { useEffect, useState } from "react";
import type { ProvidersResponse } from "@/engine/api";
import { apiErrorMessage, fetchProviders } from "@/lib/http-client";

/**
 * The server's provider list, fetched on mount and again on each `retry`.
 * @postcondition `providers` stays null until a fetch succeeds; `error` holds
 *   the latest failure's message and is cleared by the next success.
 * @throws never; failures are reported through `error`.
 */
export function useProviders(): {
  providers: ProvidersResponse | null;
  error: string | null;
  retry: () => void;
} {
  const [providers, setProviders] = useState<ProvidersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchProviders().then(
      (data) => {
        if (cancelled) return;
        setProviders(data);
        setError(null);
      },
      (err: unknown) => {
        console.error(err);
        if (!cancelled) setError(apiErrorMessage(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return { providers, error, retry: () => setAttempt((n) => n + 1) };
}
