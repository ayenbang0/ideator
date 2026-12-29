/**
 * Everything the app asks of a model provider: through the local server for
 * CLI sign-ins and the test model, from the browser for API keys.
 * A key lives in sessionStorage and is sent only to its own provider.
 */
import {
  type ApiError,
  type ModelsResponse,
  type ProviderId,
  type ProvidersResponse,
  type ServerProvidersResponse,
  type SigninProvider,
  type SigninStatus,
  type TurnBody,
  type TurnRequest,
  type TurnResponse,
  type UnavailableLogin,
} from "@/engine/api";
import { toTurnError } from "@/engine/errors";
import type { Answer } from "@/engine/formats";
import type { Session } from "@/engine/session";
import { runTurn } from "@/engine/turn";
import { apiModel, apiProviderInfos, isApiKeyProvider, listApiModels, type ApiCredential } from "./api-providers";

/** The public web build: there is no server behind the page. */
const IS_STATIC_SITE = process.env.NEXT_PUBLIC_SITE === "1";

/** Logins deliberately left out everywhere, with the provider statement saying so. */
const UNAVAILABLE_LOGINS: readonly UnavailableLogin[] = [
  {
    label: "ChatGPT / Codex subscription sign-in",
    reason:
      "OpenAI offers plan usage to open-source and locally hosted apps; remotely hosted apps must apply.",
    sourceUrl: "https://developers.openai.com/siwc/token-sharing-open-source",
  },
  {
    label: "Sign-in reusing another app's OAuth client",
    reason:
      "Anthropic does not permit third parties to offer Claude.ai login or route requests through plan credentials; Antigravity forbids using its tokens in third-party software.",
    sourceUrl: "https://code.claude.com/docs/en/legal-and-compliance",
  },
];

/** What only the public web build leaves out: there is nowhere to run a CLI. */
const CLI_SIGNIN_NEEDS_A_COMPUTER: UnavailableLogin = {
  label: "Claude Code and Antigravity sign-in",
  reason:
    "They run the provider's official command-line tool, which this web page cannot do. Run Ideator on your computer to use them.",
  sourceUrl: "https://github.com/ayenbang0/ideator#readme",
};

/** sessionStorage key for the user's API key. Session-scoped by design. */
export const API_KEY_STORAGE = "ideator-api-key";
/** sessionStorage key for the `custom` provider's address. */
export const BASE_URL_STORAGE = "ideator-base-url";

/** Read the API key for `provider` from sessionStorage (never persisted beyond the tab session). */
export function readApiKey(provider: ProviderId): string {
  return sessionStorage.getItem(`${API_KEY_STORAGE}:${provider}`) ?? "";
}

/** Store or clear the API key for `provider` in sessionStorage only. */
export function writeApiKey(provider: ProviderId, key: string): void {
  const storageKey = `${API_KEY_STORAGE}:${provider}`;
  if (key.trim() === "") sessionStorage.removeItem(storageKey);
  else sessionStorage.setItem(storageKey, key);
}

/** Read the `custom` provider's address from sessionStorage ("" when unset). */
export function readBaseUrl(): string {
  return sessionStorage.getItem(BASE_URL_STORAGE) ?? "";
}

/** Store or clear the `custom` provider's address in sessionStorage only. */
export function writeBaseUrl(baseUrl: string): void {
  if (baseUrl.trim() === "") sessionStorage.removeItem(BASE_URL_STORAGE);
  else sessionStorage.setItem(BASE_URL_STORAGE, baseUrl);
}

/** What a browser-side call to `provider` is made with. */
function readCredential(provider: ProviderId): ApiCredential {
  return { apiKey: readApiKey(provider), baseUrl: provider === "custom" ? readBaseUrl() : "" };
}

/** Human-readable message from an `ApiError` body or a thrown fetch error. */
export function apiErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return "Something went wrong. Please try again.";
}

/**
 * The error a failed response becomes: the server's safe message when the
 * body is an `ApiError`, otherwise a generic status message. Never throws.
 */
async function parseError(res: Response): Promise<Error> {
  try {
    const body = (await res.json()) as ApiError;
    return new Error(body.error?.message ?? `Request failed (${res.status}).`);
  } catch {
    return new Error(`Request failed (${res.status}).`);
  }
}

/**
 * One JSON HTTP call: fetch, map a non-2xx response to the server's message,
 * and decode the body as `T` (a 204 decodes as `undefined`, for `T = void`).
 * The decode is the wire boundary — the server's response schemas are the
 * contract, and this is where unvalidated JSON enters typed code.
 * @throws Error carrying the server's safe message on any non-2xx response.
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/**
 * The API-key providers, plus the server's own where there is a server.
 * @throws Error when the server's list cannot be fetched.
 */
export async function fetchProviders(signal?: AbortSignal): Promise<ProvidersResponse> {
  if (IS_STATIC_SITE) {
    return { providers: apiProviderInfos(), unavailable: [...UNAVAILABLE_LOGINS, CLI_SIGNIN_NEEDS_A_COMPUTER] };
  }
  const server = await request<ServerProvidersResponse>("/api/providers", { signal });
  return { providers: [...apiProviderInfos(), ...server.providers], unavailable: [...UNAVAILABLE_LOGINS] };
}

/** The provider's models: from the provider for API keys, else from the server. */
export async function fetchModels(provider: ProviderId, signal?: AbortSignal): Promise<ModelsResponse> {
  if (isApiKeyProvider(provider)) {
    return { models: await listApiModels(provider, readCredential(provider), signal) };
  }
  return request<ModelsResponse>(`/api/models?provider=${encodeURIComponent(provider)}`, { signal });
}

/**
 * Remove photo image data from a session before a turn reads it.
 * Captions stay; the images themselves never leave the browser in a turn.
 * @precondition pure: returns a new session, input is not mutated.
 */
export function stripPhotoImages(session: Session): Session {
  const strip = (answer: Answer): Answer => {
    if (answer.kind !== "photos") return answer;
    return { kind: "photos", items: answer.items.map((item) => ({ caption: item.caption })) };
  };
  const stripRound = <T extends { answers: Record<string, Answer> }>(round: T): T => ({
    ...round,
    answers: Object.fromEntries(Object.entries(round.answers).map(([k, v]) => [k, strip(v)])),
  });
  return { ...session, history: session.history.map(stripRound) };
}

/**
 * Put the local session's answers back onto the server's echo, matched by
 * round id. The server echo was produced from the photo-stripped payload, so
 * restoring by round id brings the photo images back without touching
 * anything the server decided (assessments, the new pending round, pivots).
 * Rounds the server added keep the server's answers; rounds only in the
 * local session are gone by definition of the echo.
 * Pure: neither input is mutated.
 */
export function restoreLocalAnswers(server: Session, local: Session): Session {
  const localById = new Map(local.history.map((round) => [round.id, round]));
  return {
    ...server,
    history: server.history.map((round) => {
      const localRound = localById.get(round.id);
      return localRound ? { ...round, answers: localRound.answers } : round;
    }),
  };
}

/** One turn to take: any provider, with the session still holding its photos. */
export type TurnCall = { session: Session; provider: ProviderId; model: string; request: TurnRequest };

/**
 * One engine turn: run here against the provider for API keys, else posted to
 * /api/turn. Photo images are stripped first, then the local answers are
 * restored by round id, so the returned session still holds the photos.
 * @throws Error carrying a message that is safe to show.
 */
export async function takeTurn(call: TurnCall, signal?: AbortSignal): Promise<Session> {
  const session = stripPhotoImages(call.session);
  const { provider, model, request: turn } = call;
  if (isApiKeyProvider(provider)) {
    try {
      const next = await runTurn(session, turn, apiModel(provider, readCredential(provider), model), {
        now: () => new Date(),
        newId: () => crypto.randomUUID(),
        signal,
      });
      return restoreLocalAnswers(next, call.session);
    } catch (err) {
      throw toTurnError(err);
    }
  }
  const body: TurnBody = { session, provider, model, request: turn };
  const data = await request<TurnResponse>("/api/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return restoreLocalAnswers(data.session, call.session);
}

/** POST /api/signin/:provider — start the official CLI login. */
export async function startSignin(provider: SigninProvider): Promise<void> {
  await request<void>(`/api/signin/${encodeURIComponent(provider)}`, { method: "POST" });
}

/** POST /api/signin/:provider/input — keystrokes for the login terminal. */
export async function sendSigninInput(provider: SigninProvider, data: string): Promise<void> {
  await request<void>(`/api/signin/${encodeURIComponent(provider)}/input`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data }),
  });
}

/** GET /api/signin/:provider — whether the CLI reports a signed-in user. */
export async function fetchSigninStatus(
  provider: SigninProvider,
  signal?: AbortSignal,
): Promise<SigninStatus> {
  return request<SigninStatus>(`/api/signin/${encodeURIComponent(provider)}`, { signal });
}

/** DELETE /api/signin/:provider — sign out and delete the sandbox. */
export async function deleteSignin(provider: SigninProvider): Promise<void> {
  await request<void>(`/api/signin/${encodeURIComponent(provider)}`, { method: "DELETE" });
}
