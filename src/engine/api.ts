/** Wire contract between the browser app and the server routes. */
import { z } from "zod";
import { STAGES } from "./method";
import { SessionSchema } from "./session";

export const PROVIDER_IDS = ["anthropic", "openai", "gemini", "claude-code", "antigravity", "scripted"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** Request header carrying the user's API key. Never logged, never stored server-side. */
export const KEY_HEADER = "x-provider-key";

/** Providers signed in through the unmodified official CLI in a per-user sandbox. */
export const SIGNIN_PROVIDERS = ["claude-code", "antigravity"] as const;
export type SigninProvider = (typeof SIGNIN_PROVIDERS)[number];

export type ProviderInfo = {
  id: ProviderId;
  /** The provider's name alone, fit for use inside a sentence. */
  label: string;
  auth: "api-key" | "sign-in" | "none";
  /** false: listed but switched off by the operator; `note` says why. */
  enabled: boolean;
  note?: string;
};

/** A login the site leaves out, and the provider statement that says so. */
export type UnavailableLogin = { label: string; reason: string; sourceUrl: string };

/** GET /api/providers */
export type ProvidersResponse = { providers: ProviderInfo[]; unavailable: UnavailableLogin[] };

/** GET /api/models?provider=ID  (API key in KEY_HEADER, or sign-in cookie) */
export type ModelsResponse = { models: { id: string; label: string }[] };

/** What the user wants from this turn. */
export const TurnRequestSchema = z.discriminatedUnion("type", [
  /** Judge the last answer and ask the next question. Requires no pending question. */
  z.object({ type: z.literal("next") }),
  /** "Try another angle": drop the pending question (recorded as skipped) and change direction. */
  z.object({ type: z.literal("pivot"), reason: z.string().trim().max(500).optional() }),
  /** Run a method the user picked from the toolkit, replacing any pending question. */
  z.object({ type: z.literal("method"), methodId: z.string().min(1).max(100) }),
  /** Move to another stage and ask its first question. */
  z.object({ type: z.literal("stage"), stage: z.enum(STAGES) }),
]);
export type TurnRequest = z.infer<typeof TurnRequestSchema>;

/** POST /api/turn */
export const TurnBodySchema = z.object({
  session: SessionSchema,
  provider: z.enum(PROVIDER_IDS),
  model: z.string().min(1).max(200),
  request: TurnRequestSchema,
});
export type TurnBody = z.infer<typeof TurnBodySchema>;
export type TurnResponse = { session: z.infer<typeof SessionSchema> };

/** Every non-2xx response. `message` is safe to show and never contains a key or token. */
export type ApiError = {
  error: { code: "bad-request" | "unauthorized" | "rate-limited" | "provider" | "model-output" | "disabled"; message: string };
};

/**
 * Sign-in (provider is a SigninProvider):
 *   POST   /api/signin/:provider          start the official CLI login   → 204
 *   GET    /api/signin/:provider/stream   SSE: `data: {"chunk":string}` … `data: {"done":true,"signedIn":boolean}`
 *   POST   /api/signin/:provider/input    {"data": string} keystrokes    → 204
 *   GET    /api/signin/:provider          → SigninStatus
 *   DELETE /api/signin/:provider          sign out and delete the sandbox → 204
 */
export type SigninStatus = { signedIn: boolean };

/**
 * One SSE event on `GET /api/signin/:provider/stream`: terminal output as
 * `{ chunk }` frames, then exactly one terminating
 * `{ done: true, signedIn }` frame.
 */
export type SigninEvent = { chunk: string } | { authorizeUrl: string } | { done: true; signedIn: boolean };
