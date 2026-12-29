/**
 * Page-level guard for local mode (`start.mjs` sets `IDEATOR_LOCAL=1`):
 * reject any page request whose Host is not this machine, so a DNS-
 * rebinding site cannot reach the local app in a victim's browser.
 * API routes enforce the same rule in `src/server/route.ts`; static
 * build output (`_next/static`, `_next/image`) is not proxied.
 * Inert unless local mode is on.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isLocalHostHeader, isLocalMode } from "@/server/local-host";

/** Reject foreign-Host page requests in local mode; pass everything else. */
export function proxy(request: NextRequest) {
  if (isLocalMode() && !isLocalHostHeader(request.headers.get("host"))) {
    return new NextResponse(
      "This copy of Ideator runs only on this computer. Open it at the localhost address start.mjs printed.",
      { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
