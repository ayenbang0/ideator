import type { ServerProvidersResponse } from "@/engine/api";
import { serverConfig } from "@/server/env";
import { providerInfos } from "@/server/providers";
import { apiRoute } from "@/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/providers - the server's providers and whether each is enabled. */
export const GET = apiRoute(async () => {
  const body: ServerProvidersResponse = { providers: providerInfos(serverConfig()) };
  return Response.json(body);
});
