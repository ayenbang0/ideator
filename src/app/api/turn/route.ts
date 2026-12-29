import { randomUUID } from "node:crypto";
import { TurnBodySchema, type TurnResponse } from "@/engine/api";
import { runTurn } from "@/engine/turn";
import { serverConfig } from "@/server/env";
import { appendSandboxCookie } from "@/server/http";
import { connect } from "@/server/providers";
import { apiRoute, parseBody } from "@/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/turn — run one engine turn with the requested provider/model.
 * The API key arrives in KEY_HEADER and is used for this request only;
 * sign-in providers run in the caller's sandbox, whose cookie this renews.
 */
export const POST = apiRoute(async (req) => {
  const cfg = serverConfig();
  const body = await parseBody(req, TurnBodySchema);
  const connected = await connect(req, body.provider, cfg, body.model);
  const session = await runTurn(body.session, body.request, connected.complete, {
    now: () => new Date(),
    newId: () => randomUUID(),
    signal: req.signal,
  });
  const headers = new Headers();
  if (connected.sandbox) {
    appendSandboxCookie(headers, connected.sandbox.provider, connected.sandbox.id, Math.round(cfg.sandboxTtlMs / 1000));
  }
  const response: TurnResponse = { session };
  return Response.json(response, { headers });
});
