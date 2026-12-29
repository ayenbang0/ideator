/**
 * Route plumbing shared by every API route: the local-mode Host check on
 * every request, the same-origin check on non-GET requests, one error
 * mapping for everything a handler throws, and size-capped JSON body
 * parsing against a zod schema. Handlers stay free of try/catch, origin
 * checks, and body plumbing.
 */
import type { z } from "zod";
import type { SigninProvider } from "@/engine/api";
import { HttpError, toTurnError } from "@/engine/errors";
import { serverConfig, type ServerConfig } from "./env";
import { checkLocalHost, checkOrigin, errorResponse, readJsonBody } from "./http";
import {
  assertSigninEnabled,
  parseSigninProvider,
} from "./signin/session";

/** A Next.js route context: just the awaited params. */
export interface RouteContext<P extends Record<string, string> = Record<string, string>> {
  params: Promise<P>;
}

/** A route handler over a request and its route context. */
export type RouteHandler<P extends Record<string, string> = Record<string, string>> = (
  req: Request,
  ctx: RouteContext<P>,
) => Promise<Response>;

/**
 * Wrap a handler with the shared route contract: local-mode Host check,
 * Origin check on non-GET, then the one error mapping. The wrapped
 * handler is a drop-in route export.
 */
export function apiRoute<P extends Record<string, string>>(handler: RouteHandler<P>): RouteHandler<P> {
  return async (req, ctx) => {
    try {
      checkLocalHost(req);
      if (req.method !== "GET") checkOrigin(req);
      return await handler(req, ctx);
    } catch (err) {
      return errorResponse(toTurnError(err));
    }
  };
}

/** A sign-in route handler: provider and config already parsed and checked. */
export type SigninHandler = (
  req: Request,
  provider: SigninProvider,
  cfg: ServerConfig,
) => Promise<Response>;

/**
 * Wrap a sign-in handler: local-mode Host check, Origin check on non-GET,
 * provider param validated as a sign-in provider, operator enablement
 * asserted (unless `allowDisabled`, for sign-out, which must work while
 * disabled), then the one error mapping.
 */
export function signinRoute(
  handler: SigninHandler,
  opts?: { allowDisabled?: boolean },
): RouteHandler<{ provider: string }> {
  return async (req, ctx) => {
    try {
      checkLocalHost(req);
      if (req.method !== "GET") checkOrigin(req);
      const provider = parseSigninProvider((await ctx.params).provider);
      const cfg = serverConfig();
      if (!opts?.allowDisabled) assertSigninEnabled(provider, cfg);
      return await handler(req, provider, cfg);
    } catch (err) {
      return errorResponse(toTurnError(err));
    }
  };
}

/**
 * Read and validate a JSON request body against `schema`.
 * @throws HttpError bad-request on oversize, invalid JSON, or schema failure
 *         (the first failing field path is named; the body is never echoed).
 */
export async function parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await readJsonBody(req));
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join(".");
    throw new HttpError(
      "bad-request",
      path ? `Request body was not valid (${path}).` : "Request body was not valid.",
    );
  }
  return parsed.data;
}
