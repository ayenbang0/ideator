import { z } from "zod";
import { PROVIDER_IDS, type ModelsResponse } from "@/engine/api";
import { serverConfig } from "@/server/env";
import { appendSandboxCookie } from "@/server/http";
import { connect } from "@/server/providers";
import { apiRoute } from "@/server/route";
import { HttpError } from "@/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/models?provider=ID — live model list (API key header, or sign-in sandbox). */
export const GET = apiRoute(async (req) => {
  const cfg = serverConfig();
  const providerParam = new URL(req.url).searchParams.get("provider");
  const parsed = z.enum(PROVIDER_IDS).safeParse(providerParam ?? "");
  if (!parsed.success) throw new HttpError("bad-request", "A valid provider is required.");
  const connected = await connect(req, parsed.data, cfg);
  const models = await connected.listModels();
  const body: ModelsResponse = { models };
  const headers = new Headers();
  if (connected.sandbox) {
    appendSandboxCookie(headers, connected.sandbox.provider, connected.sandbox.id, Math.round(cfg.sandboxTtlMs / 1000));
  }
  return Response.json(body, { headers });
});
