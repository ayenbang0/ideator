/**
 * The API-key providers, called from the browser: a user's key goes to the
 * provider it belongs to and nowhere else. OpenCode is the one exception in
 * route, not destination: it refuses web pages, so its calls pass through
 * Ideator's relay (`src/relay/opencode.ts`). Each SDK is loaded only when its
 * provider is first used.
 */
import { z } from "zod";
import { API_KEY_PROVIDERS, type ApiKeyProvider, type ModelsResponse, type ProviderId, type ProviderInfo } from "@/engine/api";
import { HttpError, mapListError, mapProviderError, requireReply } from "@/engine/errors";
import type { Model, ModelRequest } from "@/engine/model";
import { withBase } from "./base-path";

type ModelList = ModelsResponse["models"];

/** What a call is made with. `baseUrl` is read by the `custom` provider alone ("" otherwise). */
export type ApiCredential = { apiKey: string; baseUrl: string };

type ApiProvider = {
  label: string;
  /** One raw reply call: credential + model in, reply text out. */
  call: (credential: ApiCredential, modelId: string, request: ModelRequest) => Promise<string>;
  /** The provider's live model list, capped at MAX_MODELS. */
  list: (credential: ApiCredential, signal?: AbortSignal) => Promise<ModelList>;
};

/** OpenRouter alone lists several hundred. */
const MAX_MODELS = 600;
const MAX_REPLY_TOKENS = 8192;
/** Ids of models that cannot hold a text conversation. */
const NOT_CHAT = /embed|whisper|tts|moderation|transcribe|dall-e|rerank/i;

/** A non-2xx answer; only its status is kept, since a body can echo the key. */
class UpstreamError extends Error {
  constructor(readonly status: number) {
    super(`Request failed (${status}).`);
    this.name = "UpstreamError";
  }
}

/**
 * One JSON call with a bearer key.
 * @throws UpstreamError on a non-2xx status.
 */
async function fetchJson(url: string, apiKey: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${apiKey}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) throw new UpstreamError(response.status);
  return response.json();
}

const ListedModel = z.object({ id: z.string(), name: z.string().nullish(), display_name: z.string().nullish() });
/** `GET /models`: most providers wrap the list in `data`, Together does not. */
const ModelListBody = z.union([z.array(ListedModel), z.object({ data: z.array(ListedModel) }).transform((b) => b.data)]);

async function listCompatible(baseUrl: string, apiKey: string, signal?: AbortSignal): Promise<ModelList> {
  const models = ModelListBody.parse(await fetchJson(`${baseUrl}/models`, apiKey, { signal }));
  return models
    .filter((model) => !NOT_CHAT.test(model.id))
    .slice(0, MAX_MODELS)
    .map((model) => ({ id: model.id, label: model.name ?? model.display_name ?? model.id }));
}

const ChatCompletionBody = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })).min(1),
});

/**
 * One OpenAI-style `chat/completions` call. Plain fetch, not the SDK: its
 * extra headers are refused by several providers' browser rules.
 */
async function chatCompletion(
  baseUrl: string,
  apiKey: string,
  modelId: string,
  { system, user, signal }: ModelRequest,
  headers?: HeadersInit,
): Promise<string> {
  const body = await fetchJson(`${baseUrl}/chat/completions`, apiKey, {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify({
      model: modelId,
      max_tokens: MAX_REPLY_TOKENS,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  return ChatCompletionBody.parse(body).choices[0]!.message.content ?? "";
}

type ClientOptions = { baseURL?: string; defaultHeaders?: Record<string, string> };

/** An Anthropic client for this browser tab (the key is the user's own). */
async function anthropic(apiKey: string, options: ClientOptions = {}) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  return new Anthropic({ ...options, apiKey, dangerouslyAllowBrowser: true });
}

/** An OpenAI client for this browser tab (the key is the user's own). */
async function openai(apiKey: string, options: ClientOptions = {}) {
  const { default: OpenAI } = await import("openai");
  return new OpenAI({ ...options, apiKey, dangerouslyAllowBrowser: true });
}

/** A Gemini client for this browser tab (the key is the user's own). */
async function gemini(apiKey: string) {
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({ apiKey });
}

/** One Anthropic-style Messages call. */
async function messagesReply(
  apiKey: string,
  modelId: string,
  { system, user, signal }: ModelRequest,
  options?: ClientOptions,
): Promise<string> {
  const client = await anthropic(apiKey, options);
  const message = await client.messages.create(
    { model: modelId, max_tokens: MAX_REPLY_TOKENS, system, messages: [{ role: "user", content: user }] },
    { signal },
  );
  return message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
}

/** One OpenAI-style Responses call. */
async function responsesReply(
  apiKey: string,
  modelId: string,
  { system, user, signal }: ModelRequest,
  options?: ClientOptions,
): Promise<string> {
  const client = await openai(apiKey, options);
  const response = await client.responses.create(
    { model: modelId, instructions: system, input: user, max_output_tokens: MAX_REPLY_TOKENS },
    { signal },
  );
  return response.output_text ?? "";
}

/** A provider that speaks the OpenAI chat format at a fixed address. */
function compatible(label: string, baseUrl: string): ApiProvider {
  return {
    label,
    call: ({ apiKey }, modelId, request) => chatCompletion(baseUrl, apiKey, modelId, request),
    list: ({ apiKey }, signal) => listCompatible(baseUrl, apiKey, signal),
  };
}

/** The wire formats OpenCode serves that Ideator speaks, in order of preference. */
const OPENCODE_FORMATS = ["chat-completions", "responses", "messages"] as const;
type OpenCodeFormat = (typeof OPENCODE_FORMATS)[number];

const OpenCodeList = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullish(),
      type: z.string().nullish(),
      api: z.record(z.string(), z.unknown()).nullish(),
    }),
  ),
});

/** OpenCode wants one stable id per conversation; a tab holds one. */
const openCodeSession = () => (openCodeSessionId ??= crypto.randomUUID());
let openCodeSessionId: string | undefined;

/**
 * An OpenCode plan. Each model speaks its own wire format, which its list
 * states; lists come straight from opencode.ai, replies through the relay.
 * @throws HttpError bad-request for a model the plan does not list in a format Ideator speaks.
 */
function openCode(label: string, listUrl: string, relayRoot: "go/" | ""): ApiProvider {
  const formats = new Map<string, OpenCodeFormat>();

  const list = async ({ apiKey }: ApiCredential, signal?: AbortSignal): Promise<ModelList> => {
    const { data } = OpenCodeList.parse(await fetchJson(listUrl, apiKey, { signal }));
    const models: ModelList = [];
    for (const model of data) {
      const format = OPENCODE_FORMATS.find((candidate) => model.api?.[candidate] !== undefined);
      if (model.type !== "chat" || format === undefined) continue;
      formats.set(model.id, format);
      models.push({ id: model.id, label: model.name ?? model.id });
    }
    return models.slice(0, MAX_MODELS);
  };

  const call = async (credential: ApiCredential, modelId: string, request: ModelRequest): Promise<string> => {
    // A reload keeps the chosen model but not its format: read the list again.
    if (!formats.has(modelId)) await list(credential, request.signal);
    const format = formats.get(modelId);
    if (format === undefined) throw new HttpError("bad-request", `${label} does not offer that model.`);

    const relay = new URL(withBase(`/relay/opencode/${relayRoot}`), location.origin).href;
    const headers = { "x-opencode-session": openCodeSession() };
    const { apiKey } = credential;
    switch (format) {
      case "chat-completions":
        return chatCompletion(`${relay}openai/v1`, apiKey, modelId, request, headers);
      case "responses":
        return responsesReply(apiKey, modelId, request, { baseURL: `${relay}openai/v1`, defaultHeaders: headers });
      case "messages":
        return messagesReply(apiKey, modelId, request, { baseURL: `${relay}anthropic`, defaultHeaders: headers });
    }
  };

  return { label, call, list };
}

/**
 * The address a `custom` credential names, without a trailing slash.
 * @throws HttpError bad-request unless it is https, or http on this computer.
 */
function customBase(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  const url = URL.canParse(trimmed) ? new URL(trimmed) : null;
  const local = url?.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (!local && url?.protocol !== "https:") {
    throw new HttpError("bad-request", "The base URL must start with https:// (or http://localhost).");
  }
  return trimmed;
}

/** A failed fetch has no status: for a typed-in address the likely cause is its browser rules. */
async function reachable<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (err) {
    if (err instanceof TypeError) {
      throw new HttpError("provider", "Could not reach that base URL. It must allow requests from web pages (CORS).");
    }
    throw err;
  }
}

const API_PROVIDERS: Record<ApiKeyProvider, ApiProvider> = {
  anthropic: {
    label: "Anthropic",
    call: ({ apiKey }, modelId, request) => messagesReply(apiKey, modelId, request),
    list: async ({ apiKey }, signal) => {
      const client = await anthropic(apiKey);
      const models: ModelList = [];
      for await (const model of client.models.list({}, { signal })) {
        models.push({ id: model.id, label: model.display_name || model.id });
        if (models.length >= MAX_MODELS) break;
      }
      return models;
    },
  },
  openai: {
    label: "OpenAI",
    call: ({ apiKey }, modelId, request) => responsesReply(apiKey, modelId, request),
    list: async ({ apiKey }, signal) => {
      const client = await openai(apiKey);
      const page = await client.models.list({ signal });
      return page.data
        .filter((model) => !NOT_CHAT.test(model.id))
        .slice(0, MAX_MODELS)
        .map((model) => ({ id: model.id, label: model.id }));
    },
  },
  gemini: {
    label: "Google Gemini",
    call: async ({ apiKey }, modelId, { system, user, signal }) => {
      const ai = await gemini(apiKey);
      const response = await ai.models.generateContent({
        model: modelId,
        contents: user,
        config: { systemInstruction: system, maxOutputTokens: MAX_REPLY_TOKENS, abortSignal: signal },
      });
      return response.text ?? "";
    },
    // Ids are stripped of the `models/` prefix.
    list: async ({ apiKey }, signal) => {
      const ai = await gemini(apiKey);
      const pager = await ai.models.list({ config: { abortSignal: signal } });
      const models: ModelList = [];
      for await (const model of pager) {
        const id = (model.name ?? "").replace(/^models\//, "");
        if (!id || NOT_CHAT.test(id)) continue;
        models.push({ id, label: model.displayName ?? id });
        if (models.length >= MAX_MODELS) break;
      }
      return models;
    },
  },
  openrouter: compatible("OpenRouter", "https://openrouter.ai/api/v1"),
  "opencode-go": openCode("OpenCode Go", "https://opencode.ai/zen/go/v1/models", "go/"),
  "opencode-zen": openCode("OpenCode Zen", "https://opencode.ai/zen/v1/models", ""),
  groq: compatible("Groq", "https://api.groq.com/openai/v1"),
  deepseek: compatible("DeepSeek", "https://api.deepseek.com"),
  mistral: compatible("Mistral", "https://api.mistral.ai/v1"),
  xai: compatible("xAI", "https://api.x.ai/v1"),
  together: compatible("Together AI", "https://api.together.xyz/v1"),
  fireworks: compatible("Fireworks AI", "https://api.fireworks.ai/inference/v1"),
  cerebras: compatible("Cerebras", "https://api.cerebras.ai/v1"),
  moonshot: compatible("Moonshot AI", "https://api.moonshot.ai/v1"),
  custom: {
    label: "Custom OpenAI-compatible",
    call: ({ apiKey, baseUrl }, modelId, request) =>
      reachable(chatCompletion(customBase(baseUrl), apiKey, modelId, request)),
    list: ({ apiKey, baseUrl }, signal) => reachable(listCompatible(customBase(baseUrl), apiKey, signal)),
  },
};

/** Whether `id` is called from the browser with the user's own key. */
export function isApiKeyProvider(id: ProviderId): id is ApiKeyProvider {
  return (API_KEY_PROVIDERS as readonly string[]).includes(id);
}

/** The API-key providers as picker entries; they need no sign-in server, so are always enabled. */
export function apiProviderInfos(): ProviderInfo[] {
  return API_KEY_PROVIDERS.map((id) => ({ id, label: API_PROVIDERS[id].label, auth: "api-key", enabled: true }));
}

/** @throws HttpError unauthorized when `apiKey` is blank, before anything is sent. */
function requireKey(apiKey: string, label: string): void {
  if (apiKey.trim() === "") throw new HttpError("unauthorized", `An API key is required for ${label}.`);
}

/**
 * The engine's Model bound to one provider, credential and model id.
 * @throws (from the returned Model) HttpError unauthorized on a blank key, or
 *   the provider failure mapped to a message that cannot contain the key.
 */
export function apiModel(provider: ApiKeyProvider, credential: ApiCredential, modelId: string): Model {
  const { label, call } = API_PROVIDERS[provider];
  return async (request) => {
    requireKey(credential.apiKey, label);
    let text: string;
    try {
      text = await call({ ...credential, apiKey: credential.apiKey.trim() }, modelId, request);
    } catch (err) {
      throw mapProviderError(err, label);
    }
    return requireReply(text, label);
  };
}

/**
 * The provider's live model list for this credential.
 * @throws HttpError as {@link apiModel} does.
 */
export async function listApiModels(
  provider: ApiKeyProvider,
  credential: ApiCredential,
  signal?: AbortSignal,
): Promise<ModelList> {
  const { label, list } = API_PROVIDERS[provider];
  requireKey(credential.apiKey, label);
  try {
    return await list({ ...credential, apiKey: credential.apiKey.trim() }, signal);
  } catch (err) {
    throw mapListError(err, label);
  }
}
