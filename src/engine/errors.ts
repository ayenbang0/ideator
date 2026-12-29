/**
 * API errors, shared by the server routes and the browser's direct provider
 * calls: one error type, safe messages, and the mapping from failures.
 * A provider error message can contain the request URL or headers (and therefore a key), so responses and logs are
 * built only from the provider label, a numeric status, and a sanitized
 * error kind — never from the error's message.
 */
import type { ApiError } from "./api";
import { ModelOutputError } from "./model";
import { TurnRequestError } from "./turn";

export type ApiErrorCode = ApiError["error"]["code"];

export const HTTP_STATUS: Record<ApiErrorCode, number> = {
  "bad-request": 400,
  unauthorized: 401,
  "rate-limited": 429,
  provider: 502,
  "model-output": 502,
  disabled: 403,
};

/** An error that maps directly onto an {@link ApiError} response. */
export class HttpError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string, status: number = HTTP_STATUS[code]) {
    super(message);
    this.name = "HttpError";
    this.code = code;
    this.status = status;
  }
}

/**
 * A log-safe kind for an unknown thrown value: an error's class name with
 * everything except `[A-Za-z0-9_-]` stripped, capped in length. The message
 * is never used, so a key embedded in it cannot reach a log line.
 */
export function errorKind(err: unknown): string {
  if (!(err instanceof Error)) return "UnknownError";
  const kind = err.name.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return kind === "" ? "UnknownError" : kind;
}

/**
 * Coerce any thrown value to an {@link HttpError} for a route response.
 * Known HttpErrors pass through; anything else becomes a generic provider
 * error (only its kind is logged — messages may embed secrets).
 */
export function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  console.error(`[ideator] unhandled error kind=${errorKind(err)}`);
  return new HttpError("provider", "Something went wrong. Try again.");
}

/** The wire body for an {@link HttpError}. */
export function apiErrorBody(error: HttpError): ApiError {
  return { error: { code: error.code, message: error.message } };
}

/** Numeric HTTP status carried by an SDK error, if any. */
function statusOf(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const record = err as Record<string, unknown>;
  for (const key of ["status", "statusCode"]) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

/**
 * Map any provider/SDK/CLI failure to a safe {@link HttpError}.
 * HttpErrors pass through unchanged (first, before any status inspection).
 * Postcondition: the result message and the log line contain no part of
 * `err`'s message, so they cannot contain a key, token, URL or header.
 */
export function mapProviderError(err: unknown, label: string): HttpError {
  if (err instanceof HttpError) return err;
  const status = statusOf(err);
  // Server log: status and error kind only. Messages can embed credentials.
  console.error(`[ideator] provider=${label} status=${status ?? "?"} error=${errorKind(err)}`);
  if (status === 401 || status === 403) {
    return new HttpError(
      "unauthorized",
      `${label} rejected the credential. Check the API key, or sign in again.`,
    );
  }
  if (status === 429) {
    return new HttpError("rate-limited", `${label} is rate-limiting requests. Wait a moment and try again.`);
  }
  if (status === 400 || status === 404) {
    return new HttpError("bad-request", `${label} rejected the request. The model name may be wrong.`);
  }
  return new HttpError("provider", `${label} could not complete the request. Try again.`);
}

/**
 * {@link mapProviderError} for a model-list request, which sends nothing but
 * the credential: a 400 is a bad key (Gemini and xAI answer so), a 404 a
 * wrong address.
 */
export function mapListError(err: unknown, label: string): HttpError {
  const mapped = mapProviderError(err, label);
  const status = statusOf(err);
  if (status === 400) return new HttpError("unauthorized", `${label} rejected the credential. Check the API key.`);
  if (status === 404) return new HttpError("bad-request", `${label} has no model list there. Check the base URL.`);
  return mapped;
}

/**
 * {@link toHttpError}, plus the engine's turn failures: a request that does
 * not fit the session, and a model reply that could not be used.
 */
export function toTurnError(err: unknown): HttpError {
  if (err instanceof TurnRequestError) {
    return new HttpError("bad-request", "The turn request was not valid for this session.");
  }
  if (err instanceof ModelOutputError) {
    return new HttpError("model-output", "The model reply could not be understood. Try the turn again.");
  }
  return toHttpError(err);
}

/**
 * The reply text, or a provider error when the model said nothing.
 * @throws HttpError provider on empty/whitespace text.
 */
export function requireReply(text: string, label: string): string {
  if (text.trim() === "") throw new HttpError("provider", `${label} returned no reply. Try again.`);
  return text;
}
