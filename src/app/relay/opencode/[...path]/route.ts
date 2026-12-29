/** POST /relay/opencode/* - the local copy's side of {@link relayOpenCode}. */
import { relayOpenCode } from "@/relay/opencode";
import { toHttpError } from "@/engine/errors";
import { checkLocalHost, errorResponse } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  try {
    checkLocalHost(req);
    return await relayOpenCode(req, (await ctx.params).path.join("/"));
  } catch (err) {
    return errorResponse(toHttpError(err));
  }
}
