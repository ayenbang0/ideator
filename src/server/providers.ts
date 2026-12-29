/**
 * Server providers: the one registry of who only the server can call, and
 * `connect`, the single entry both the turn and models routes use to get a
 * working provider for one request. API-key providers are not here: the
 * browser calls them directly (`src/lib/api-providers.ts`).
 *
 * The registry is a union by auth kind, so connecting branches on the kind
 * once, never on individual provider ids:
 * - `sign-in`: the entry carries its {@link SigninCli}; calls run headlessly
 *   inside the caller's sandbox.
 * - `none`: a built-in model (the scripted test model), gated like the rest.
 */
import {
  SERVER_PROVIDERS,
  type ModelsResponse,
  type ProviderInfo,
  type ServerProvider,
  type SigninProvider,
} from "@/engine/api";
import { scriptedModel } from "@/engine/scripted";
import type { Model, ModelRequest } from "@/engine/model";
import type { SigninCli } from "./cli";
import type { ServerConfig } from "./env";
import { HttpError, mapProviderError, requireReply } from "@/engine/errors";
import { resolveExistingSandbox } from "./signin/session";
import { SIGNIN_CLIS } from "./signin/clis";

export type ModelList = ModelsResponse["models"];

/** What one request got from `connect`: a callable model and a model lister. */
export interface ConnectedProvider {
  /** The engine's Model bound to this provider and model id. */
  complete: Model;
  /** List this provider's models, live from the provider (or the CLI). */
  listModels: () => Promise<ModelList>;
  /**
   * The caller's resolved sign-in sandbox (provider + id), touched on
   * resolution, so the route can renew that provider's cookie. Null when
   * no sandbox was resolved.
   */
  sandbox: { provider: SigninProvider; id: string } | null;
}

/**
 * One provider the server can call, discriminated by how it authenticates.
 * `enabled`/`disabledMessage`/`disabledNote` are that provider's own
 * operator gate; no caller branches on provider ids any more.
 */
export type Provider =
  | {
      auth: "sign-in";
      label: string;
      enabled: (cfg: ServerConfig) => boolean;
      disabledMessage: string;
      disabledNote: string;
      cli: SigninCli;
    }
  | {
      auth: "none";
      label: string;
      enabled: (cfg: ServerConfig) => boolean;
      disabledMessage: string;
      disabledNote: string;
      model: Model;
      list: () => Promise<ModelList>;
    };

/** Every provider only the server can run, by id. */
export const PROVIDERS: Record<ServerProvider, Provider> = {
  "claude-code": {
    auth: "sign-in",
    label: "Claude Code",
    enabled: (cfg) => SIGNIN_CLIS["claude-code"].enabled(cfg),
    disabledMessage: SIGNIN_CLIS["claude-code"].disabledMessage,
    disabledNote: "Disabled by the operator. Sign-in providers run the official claude CLI per user.",
    cli: SIGNIN_CLIS["claude-code"],
  },
  antigravity: {
    auth: "sign-in",
    label: "Antigravity",
    enabled: (cfg) => SIGNIN_CLIS.antigravity.enabled(cfg),
    disabledMessage: SIGNIN_CLIS.antigravity.disabledMessage,
    disabledNote: "Disabled by the operator. Sign-in providers run the official agy CLI per user.",
    cli: SIGNIN_CLIS.antigravity,
  },
  scripted: {
    auth: "none",
    label: "Scripted (tests)",
    enabled: (cfg) => cfg.scriptedEnabled,
    disabledMessage: "The scripted test model is disabled on this server.",
    disabledNote: "Test model; set IDEATOR_SCRIPTED_MODEL=1 to enable.",
    model: scriptedModel,
    list: async () => [{ id: "scripted", label: "Scripted (test replies)" }],
  },
};

/**
 * Provider list for GET /api/providers: every server provider in wire order,
 * with its plain name, auth kind and operator enablement.
 */
export function providerInfos(cfg: ServerConfig): ProviderInfo[] {
  return SERVER_PROVIDERS.map((id): ProviderInfo => {
    const provider = PROVIDERS[id];
    const enabled = provider.enabled(cfg);
    const info: ProviderInfo = {
      id,
      label: provider.label,
      auth: provider.auth,
      enabled,
    };
    return enabled ? info : { ...info, note: provider.disabledNote };
  });
}

/**
 * Refuse a provider the operator has switched off.
 * @throws HttpError disabled
 */
export function assertProviderEnabled(provider: ServerProvider, cfg: ServerConfig): void {
  const entry = PROVIDERS[provider];
  if (!entry.enabled(cfg)) throw new HttpError("disabled", entry.disabledMessage);
}

/**
 * A model id reaches a CLI as one argv entry, so it must be a plain token:
 * no leading dash (flag injection), no whitespace or shell metacharacters.
 * @throws HttpError bad-request
 */
export function assertSafeModelId(model: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(model)) {
    throw new HttpError("bad-request", "The model name was not valid.");
  }
}

/**
 * Connect one request to one provider: resolve the caller's sign-in sandbox
 * for it (touching it so its TTL counts from this use) and bind a model id
 * when one is given.
 * @param modelId required to actually call `complete`; the models route
 *        connects without one and only lists. When given it must be a safe
 *        token (see {@link assertSafeModelId}), checked here for every kind.
 * @throws HttpError disabled / unauthorized (no sandbox, or the CLI reports
 *         not signed in when a turn is attempted) / bad-request (unsafe model
 *         id), provider-mapped CLI failures.
 */
export async function connect(
  req: Request,
  id: ServerProvider,
  cfg: ServerConfig,
  modelId?: string,
): Promise<ConnectedProvider> {
  assertProviderEnabled(id, cfg);
  if (modelId !== undefined) assertSafeModelId(modelId);
  const provider = PROVIDERS[id];

  switch (provider.auth) {
    case "sign-in": {
      const cli = provider.cli;
      const resolved = await resolveExistingSandbox(req, id as SigninProvider, cfg);
      const label = provider.label;
      const complete: Model = async (request: ModelRequest) => {
        if (modelId === undefined) throw new HttpError("bad-request", "A model is required.");
        if (!resolved) throw new HttpError("unauthorized", `${label} is not signed in. Sign in first.`);
        let signedIn: boolean;
        try {
          signedIn = await cli.checkSignedIn(resolved.paths, cfg);
        } catch (err) {
          throw mapProviderError(err, label);
        }
        if (!signedIn) throw new HttpError("unauthorized", `${label} is not signed in. Sign in first.`);
        let text: string;
        try {
          text = await cli.runHeadless({
            paths: resolved.paths,
            cfg,
            model: modelId,
            system: request.system,
            user: request.user,
            signal: request.signal,
          });
        } catch (err) {
          throw mapProviderError(err, label);
        }
        return requireReply(text, label);
      };
      const listModels = async (): Promise<ModelList> => {
        try {
          return await cli.listModels(resolved?.paths ?? null, cfg);
        } catch (err) {
          throw mapProviderError(err, label);
        }
      };
      return {
        complete,
        listModels,
        sandbox: resolved ? { provider: resolved.provider, id: resolved.id } : null,
      };
    }
    case "none":
      return {
        complete: provider.model,
        listModels: () => provider.list(),
        sandbox: null,
      };
  }
}
