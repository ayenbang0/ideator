import type { SigninStatus } from "@/engine/api";
import { appendClearedSandboxCookie, appendSandboxCookie, jsonResponse, noContent } from "@/server/http";
import { signinRoute } from "@/server/route";
import {
  getSigninStatus,
  resolveExistingSandbox,
  signOut,
  startSignin,
} from "@/server/signin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/signin/:provider — start the official CLI login in this user's sandbox → 204. */
export const POST = signinRoute(async (req, provider, cfg) => {
  const resolved = await startSignin(req, provider, cfg);
  const headers = new Headers();
  appendSandboxCookie(headers, provider, resolved.id, Math.round(cfg.sandboxTtlMs / 1000));
  return noContent(headers);
});

/**
 * GET /api/signin/:provider → { signedIn } (asked of the CLI, never
 * credential files). Resolving the sandbox touches it and renews the cookie.
 */
export const GET = signinRoute(async (req, provider, cfg) => {
  const resolved = await resolveExistingSandbox(req, provider, cfg);
  if (!resolved) {
    const body: SigninStatus = { signedIn: false };
    return jsonResponse(body);
  }
  const signedIn = await getSigninStatus(resolved, cfg);
  const body: SigninStatus = { signedIn };
  const headers = new Headers();
  appendSandboxCookie(headers, provider, resolved.id, Math.round(cfg.sandboxTtlMs / 1000));
  return jsonResponse(body, 200, headers);
});

/**
 * DELETE /api/signin/:provider — CLI logout, then delete this provider's
 * sandbox → 204, clearing only this provider's cookie. Allowed even when
 * the provider is currently disabled: it only removes the caller's own
 * stored credentials.
 */
export const DELETE = signinRoute(
  async (req, provider, cfg) => {
    await signOut(req, provider, cfg);
    const headers = new Headers();
    appendClearedSandboxCookie(headers, provider);
    return noContent(headers);
  },
  { allowDisabled: true },
);
