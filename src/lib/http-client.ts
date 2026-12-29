/**
 * Browser-side calls to the ideator HTTP routes. The API key is read from
 * sessionStorage at call time, sent as KEY_HEADER, and never stored elsewhere.
 */
import {
  KEY_HEADER,
  type ApiError,
  type ModelsResponse,
  type ProviderId,
  type ProvidersResponse,
  type SigninProvider,
  type SigninStatus,
  type TurnBody,
  type TurnResponse,
} from "@/engine/api";
import type { Answer } from "@/engine/formats";
import type { Session } from "@/engine/session";

/** sessionStorage key for the user's API key. Session-scoped by design. */
export const API_KEY_STORAGE = "ideator-api-key";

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
 * Headers for a call that may carry the user's API key: the key header when
 * this tab session has one for `provider`, nothing otherwise.
 */
function keyHeaders(provider: ProviderId): Record<string, string> {
  const key = readApiKey(provider);
  return key.trim() !== "" ? { [KEY_HEADER]: key } : {};
}

/** GET /api/providers. */
export async function fetchProviders(signal?: AbortSignal): Promise<ProvidersResponse> {
  return request<ProvidersResponse>("/api/providers", { signal });
}

/** GET /api/models?provider=… — API key header for key providers, sign-in cookie otherwise. */
export async function fetchModels(provider: ProviderId, signal?: AbortSignal): Promise<ModelsResponse> {
  return request<ModelsResponse>(`/api/models?provider=${encodeURIComponent(provider)}`, {
    headers: keyHeaders(provider),
    signal,
  });
}

/**
 * Remove photo image data from a session before it is sent to /api/turn.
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

/**
 * POST /api/turn — one engine turn. Photo images are stripped from the
 * payload, then the local answers are restored onto the server's echo by
 * round id before returning, so the returned session still holds the photos.
 */
export async function postTurn(body: TurnBody, signal?: AbortSignal): Promise<Session> {
  const payload: TurnBody = { ...body, session: stripPhotoImages(body.session) };
  const data = await request<TurnResponse>("/api/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...keyHeaders(body.provider) },
    body: JSON.stringify(payload),
    signal,
  });
  return restoreLocalAnswers(data.session, body.session);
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
