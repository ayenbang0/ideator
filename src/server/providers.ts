/**
 * Providers: the one registry of who the server can call, and `connect` —
 * the single entry both the turn and models routes use to get a working
 * provider for one request.
 *
 * The registry is a union by auth kind, so connecting branches on the kind
 * once, never on individual provider ids:
 * - `api-key`: the user's key (per request, never stored or logged) drives
 *   the official SDK; each entry carries its own call/list closures.
 * - `sign-in`: the entry carries its {@link SigninCli}; calls run headlessly
 *   inside the caller's sandbox.
 * - `none`: a built-in model (the scripted test model), gated like the rest.
 *
 * The API key arrives in KEY_HEADER, is used for this request only, and is
 * never stored or logged.
 */
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import {
  KEY_HEADER,
  PROVIDER_IDS,
  type ModelsResponse,
  type ProviderId,
  type ProviderInfo,
  type SigninProvider,
  type UnavailableLogin,
} from "@/engine/api";
import { scriptedModel } from "@/engine/scripted";
import type { Model, ModelRequest } from "@/engine/model";
import type { SigninCli } from "./cli";
import type { ServerConfig } from "./env";
import { HttpError, mapProviderError } from "./errors";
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

/** One raw reply call for an API-key provider: key + model in, reply text out. */
type ApiKeyCall = (
  apiKey: string,
  modelId: string,
  request: { system: string; user: string; signal?: AbortSignal },
) => Promise<string>;

/** One model listing for an API-key provider. */
type ApiKeyList = (apiKey: string) => Promise<ModelList>;

/**
 * One provider the server can call, discriminated by how it authenticates.
 * `enabled`/`disabledMessage`/`disabledNote` are that provider's own
 * operator gate; no caller branches on provider ids any more.
 */
export type Provider =
  | {
      auth: "api-key";
      label: string;
      enabled: (cfg: ServerConfig) => boolean;
      disabledMessage: string;
      disabledNote: string;
      call: ApiKeyCall;
      list: ApiKeyList;
    }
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

const MAX_MODELS = 200;

/** Every provider the server knows, by id. */
export const PROVIDERS: Record<ProviderId, Provider> = {
  anthropic: {
    auth: "api-key",
    label: "Anthropic",
    enabled: () => true,
    disabledMessage: "Anthropic is disabled on this server.",
    disabledNote: "",
    // One Anthropic messages call; text blocks joined into the reply.
    call: async (apiKey, modelId, { system, user, signal }) => {
      const client = new Anthropic({ apiKey });
      const message = await client.messages.create(
        {
          model: modelId,
          max_tokens: 4096,
          system,
          messages: [{ role: "user", content: user }],
        },
        { signal },
      );
      return message.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("");
    },
    // Live Anthropic model list, capped at MAX_MODELS.
    list: async (apiKey) => {
      const client = new Anthropic({ apiKey });
      const models: ModelList = [];
      for await (const model of client.models.list()) {
        models.push({ id: model.id, label: model.display_name || model.id });
        if (models.length >= MAX_MODELS) break;
      }
      return models;
    },
  },
  openai: {
    auth: "api-key",
    label: "OpenAI",
    enabled: () => true,
    disabledMessage: "OpenAI is disabled on this server.",
    disabledNote: "",
    // One OpenAI responses call; output_text is the reply.
    call: async (apiKey, modelId, { system, user, signal }) => {
      const client = new OpenAI({ apiKey });
      const response = await client.responses.create(
        { model: modelId, instructions: system, input: user, max_output_tokens: 4096 },
        { signal },
      );
      return response.output_text ?? "";
    },
    // Live OpenAI model list, capped at MAX_MODELS.
    list: async (apiKey) => {
      const client = new OpenAI({ apiKey });
      const page = await client.models.list();
      return page.data.slice(0, MAX_MODELS).map((model) => ({ id: model.id, label: model.id }));
    },
  },
  gemini: {
    auth: "api-key",
    label: "Google Gemini",
    enabled: () => true,
    disabledMessage: "Google Gemini is disabled on this server.",
    disabledNote: "",
    // One Gemini generateContent call; the request abort signal is forwarded.
    call: async (apiKey, modelId, { system, user, signal }) => {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: modelId,
        contents: user,
        config: { systemInstruction: system, maxOutputTokens: 4096, abortSignal: signal },
      });
      return response.text ?? "";
    },
    // Live Gemini model list (ids stripped of the `models/` prefix), capped.
    list: async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      const pager = await ai.models.list({});
      const models: ModelList = [];
      for await (const model of pager) {
        const id = (model.name ?? "").replace(/^models\//, "");
        if (!id) continue;
        models.push({ id, label: model.displayName ?? id });
        if (models.length >= MAX_MODELS) break;
      }
      return models;
    },
  },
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

/** Logins the site deliberately leaves out, with the provider statement saying so. */
export const UNAVAILABLE_LOGINS: readonly UnavailableLogin[] = [
  {
    label: "ChatGPT / Codex subscription sign-in",
    reason:
      "OpenAI offers plan usage to open-source and locally hosted apps; remotely hosted apps must apply.",
    sourceUrl: "https://developers.openai.com/siwc/token-sharing-open-source",
  },
  {
    label: "Sign-in reusing another app's OAuth client",
    reason:
      "Anthropic does not permit third parties to offer Claude.ai login or route requests through plan credentials; Antigravity forbids using its tokens in third-party software.",
    sourceUrl: "https://code.claude.com/docs/en/legal-and-compliance",
  },
];

/**
 * Provider list for GET /api/providers: every provider in wire order, with
 * its plain name, auth kind and operator enablement.
 */
export function providerInfos(cfg: ServerConfig): ProviderInfo[] {
  return PROVIDER_IDS.map((id): ProviderInfo => {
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
export function assertProviderEnabled(provider: ProviderId, cfg: ServerConfig): void {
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
 * The reply text, or a provider error when the model said nothing.
 * @throws HttpError provider on empty/whitespace text.
 */
function requireText(text: string, label: string): string {
  if (text.trim() === "") {
    throw new HttpError("provider", `${label} returned no reply. Try again.`);
  }
  return text;
}

/**
 * Connect one request to one provider: resolve its credentials (API key
 * header, or the caller's sign-in sandbox for this provider — touching it so
 * its TTL counts from this use) and bind a model id when one is given.
 * @param modelId required to actually call `complete`; the models route
 *        connects without one and only lists. When given it must be a safe
 *        token (see {@link assertSafeModelId}), checked here for every kind.
 * @throws HttpError disabled / unauthorized (missing key, no sandbox, or the
 *         CLI reports not signed in when a turn is attempted) / bad-request
 *         (unsafe model id), provider-mapped SDK and CLI failures.
 */
export async function connect(
  req: Request,
  id: ProviderId,
  cfg: ServerConfig,
  modelId?: string,
): Promise<ConnectedProvider> {
  assertProviderEnabled(id, cfg);
  if (modelId !== undefined) assertSafeModelId(modelId);
  const provider = PROVIDERS[id];

  switch (provider.auth) {
    case "api-key": {
      const apiKey = req.headers.get(KEY_HEADER)?.trim() || undefined;
      if (!apiKey) {
        throw new HttpError("unauthorized", `An API key is required for ${provider.label}.`);
      }
      const label = provider.label;
      const complete: Model = async (request: ModelRequest) => {
        if (modelId === undefined) throw new HttpError("bad-request", "A model is required.");
        let text: string;
        try {
          text = await provider.call(apiKey, modelId, request);
        } catch (err) {
          throw mapProviderError(err, label);
        }
        return requireText(text, label);
      };
      const listModels = async (): Promise<ModelList> => {
        try {
          return await provider.list(apiKey);
        } catch (err) {
          throw mapProviderError(err, label);
        }
      };
      return { complete, listModels, sandbox: null };
    }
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
        return requireText(text, label);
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
