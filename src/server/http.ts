/**
 * HTTP plumbing shared by the API routes: same-origin enforcement for
 * mutating requests, size-capped JSON bodies, and the sandbox cookie.
 * Messages here are safe to show; request data is never echoed back.
 */
import type { ApiError, SigninProvider } from "@/engine/api";
import { HttpError, apiErrorBody } from "@/engine/errors";
import { isLocalHostHeader, isLocalMode } from "./local-host";
import { sandboxCookieName } from "./sandbox";

/** Largest request body any route accepts (8 MiB). Browsers strip photos before /api/turn. */
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

export function jsonResponse(body: object, status = 200, headers?: HeadersInit): Response {
  return Response.json(body, { status, headers });
}

export function errorResponse(error: HttpError, headers?: HeadersInit): Response {
  const body: ApiError = apiErrorBody(error);
  return Response.json(body, { status: error.status, headers });
}

export function noContent(headers?: HeadersInit): Response {
  return new Response(null, { status: 204, headers });
}

/**
 * In local mode (`IDEATOR_LOCAL=1`, set by `start.mjs`), reject any
 * request — any method — whose Host is not this machine. This is the
 * DNS-rebinding guard for API routes; pages get the same rule from
 * `src/proxy.ts`. It complements {@link checkOrigin}: rebinding makes
 * the browser believe the foreign page is same-origin, so Origin alone
 * cannot stop it. A missing Host is rejected (no local address to trust).
 * @throws HttpError unauthorized with status 403, in local mode only.
 */
export function checkLocalHost(req: Request): void {
  if (!isLocalMode()) return;
  if (!isLocalHostHeader(req.headers.get("host"))) {
    throw new HttpError(
      "unauthorized",
      "This copy of Ideator runs only on this computer. Open it at the localhost address start.mjs printed.",
      403,
    );
  }
}

/**
 * Reject a mutating request whose Origin is foreign.
 * A missing Origin (non-browser client) is allowed; a present one must parse
 * and its host must equal the Host header.
 * @throws HttpError unauthorized
 */
export function checkOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (origin === null) return;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError("unauthorized", "Cross-origin request rejected.");
  }
  const host = req.headers.get("host");
  if (host === null || originHost.toLowerCase() !== host.toLowerCase()) {
    throw new HttpError("unauthorized", "Cross-origin request rejected.");
  }
}

/**
 * Read a JSON request body, enforcing the byte cap before and after reading.
 * @throws HttpError bad-request on oversize or invalid JSON (no body echoed).
 */
export async function readJsonBody(req: Request, maxBytes: number = MAX_BODY_BYTES): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError("bad-request", "Request body is too large.");
  }
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new HttpError("bad-request", "Request body is too large.");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError("bad-request", "Request body was not valid JSON.");
  }
}

/** Parse the Cookie header into a name → value map. */
export function parseCookies(req: Request): Map<string, string> {
  const header = req.headers.get("cookie") ?? "";
  const cookies = new Map<string, string>();
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name) cookies.set(name, part.slice(eq + 1).trim());
  }
  return cookies;
}

/**
 * The caller's sandbox id for one provider, from that provider's own cookie.
 * @returns undefined when the browser sent no cookie for this provider.
 */
export function sandboxCookieValue(req: Request, provider: SigninProvider): string | undefined {
  return parseCookies(req).get(sandboxCookieName(provider));
}

function cookieAttributes(maxAgeSeconds: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAgeSeconds}${secure}`;
}

/**
 * Append a Set-Cookie for one provider's sandbox id to a response being
 * built. Used both to issue the cookie and to renew it on later resolutions.
 */
export function appendSandboxCookie(
  headers: Headers,
  provider: SigninProvider,
  id: string,
  maxAgeSeconds: number,
): void {
  headers.append("Set-Cookie", `${sandboxCookieName(provider)}=${id}; ${cookieAttributes(maxAgeSeconds)}`);
}

/**
 * Append an expired cookie for one provider only (sign-out): the other
 * provider's cookie is untouched, so its sandbox stays reachable.
 */
export function appendClearedSandboxCookie(headers: Headers, provider: SigninProvider): void {
  headers.append("Set-Cookie", `${sandboxCookieName(provider)}=; ${cookieAttributes(0)}`);
}
