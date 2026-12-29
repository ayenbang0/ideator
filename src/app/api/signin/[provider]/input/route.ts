import { z } from "zod";
import { appendSandboxCookie, noContent } from "@/server/http";
import { parseBody, signinRoute } from "@/server/route";
import { requireExistingSandbox, writeSigninInput } from "@/server/signin/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const InputSchema = z.object({ data: z.string().max(4096) });

/** POST /api/signin/:provider/input — keystrokes for the login terminal → 204. */
export const POST = signinRoute(async (req, provider, cfg) => {
  const body = await parseBody(req, InputSchema);
  const resolved = await requireExistingSandbox(req, provider, cfg);
  writeSigninInput(resolved, body.data);
  const headers = new Headers();
  appendSandboxCookie(headers, provider, resolved.id, Math.round(cfg.sandboxTtlMs / 1000));
  return noContent(headers);
});
