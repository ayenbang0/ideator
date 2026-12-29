import { appendSandboxCookie } from "@/server/http";
import { signinRoute } from "@/server/route";
import { SIGNIN_CLIS } from "@/server/signin/clis";
import { signinEventStream } from "@/server/signin/event-stream";
import {
  attachSignin,
  getSigninStatus,
  requireExistingSandbox,
} from "@/server/signin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/signin/:provider/stream — SSE of the login terminal:
 * `data: {"chunk":string}` …, `data: {"authorizeUrl":string}` once the CLI
 * prints its sign-in link, finally `data: {"done":true,"signedIn":boolean}`.
 * Attaches only to an already-started terminal and never spawns one;
 * disconnecting does not kill the terminal.
 */
export const GET = signinRoute(async (req, provider, cfg) => {
  const resolved = await requireExistingSandbox(req, provider, cfg);
  const terminal = attachSignin(resolved);
  const stream = signinEventStream(req, terminal, SIGNIN_CLIS[provider].authorizeHosts, () =>
    getSigninStatus(resolved, cfg),
  );
  const headers = new Headers(stream.headers);
  appendSandboxCookie(headers, provider, resolved.id, Math.round(cfg.sandboxTtlMs / 1000));
  return new Response(stream.body, { status: stream.status, headers });
});
