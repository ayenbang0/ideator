import type { ProvidersResponse } from "@/engine/api";
import { serverConfig } from "@/server/env";
import { UNAVAILABLE_LOGINS, providerInfos } from "@/server/providers";
import { apiRoute } from "@/server/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/providers — every provider, its enablement, and the logins left out. */
export const GET = apiRoute(async () => {
  const body: ProvidersResponse = {
    providers: providerInfos(serverConfig()),
    unavailable: [...UNAVAILABLE_LOGINS],
  };
  return Response.json(body);
});
