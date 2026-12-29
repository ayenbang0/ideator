import { afterEach, describe, expect, it, vi } from "vitest";
import { API_KEY_PROVIDERS } from "@/engine/api";
import { createSession } from "@/engine/transitions";
import { apiModel, listApiModels } from "./api-providers";
import { API_KEY_STORAGE, fetchProviders, takeTurn } from "./http-client";

const request = { system: "s", user: "u", input: {} as never };

/** sessionStorage holding `key` for Anthropic only. */
function stubStorage(key: string): void {
  vi.stubGlobal("sessionStorage", {
    getItem: (name: string) => (name === `${API_KEY_STORAGE}:anthropic` ? key : null),
    setItem: () => undefined,
    removeItem: () => undefined,
  });
}

/** A fetch that records every call and answers 401, as a provider does for a bad key. */
function stubRejectingFetch() {
  const calls: { url: string; headers: Headers }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      return new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "no" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("blank API key", () => {
  // If this fails: a request goes to a provider with no key instead of saying one is needed.
  it.each(API_KEY_PROVIDERS)("refuses %s before anything is sent", async (provider) => {
    const calls = stubRejectingFetch();
    await expect(apiModel(provider, { apiKey: "  ", baseUrl: "" }, "m")(request)).rejects.toMatchObject({
      code: "unauthorized",
    });
    await expect(listApiModels(provider, { apiKey: "", baseUrl: "" })).rejects.toMatchObject({ code: "unauthorized" });
    expect(calls).toEqual([]);
  });
});

/** A fetch that records every call and answers with what `reply` returns for its URL. */
function stubFetch(reply: (url: string) => unknown) {
  const calls: { url: string; headers: Headers; body: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      calls.push({ url, headers: new Headers(init?.headers), body: String(init?.body ?? "") });
      return Response.json(reply(url));
    }),
  );
  return calls;
}

const chatReply = { choices: [{ message: { content: "ok" } }] };

describe("a fixed OpenAI-compatible provider", () => {
  // If this fails: a key goes to the wrong host, or the reply or bearer header is lost.
  it("calls its own chat/completions with the trimmed key", async () => {
    const calls = stubFetch(() => chatReply);

    await expect(apiModel("openrouter", { apiKey: " sk-or-1 ", baseUrl: "" }, "a/b")(request)).resolves.toBe("ok");

    expect(calls.map((c) => c.url)).toEqual(["https://openrouter.ai/api/v1/chat/completions"]);
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer sk-or-1");
    expect(JSON.parse(calls[0]!.body).model).toBe("a/b");
  });

  // If this fails: embedding and speech models are offered for brainstorming, or a bare-array list breaks.
  it("lists chat models from either list shape", async () => {
    stubFetch(() => [{ id: "chat-1", display_name: "Chat One" }, { id: "text-embedding-3" }, { id: "whisper-1" }]);

    await expect(listApiModels("together", { apiKey: "k", baseUrl: "" })).resolves.toEqual([
      { id: "chat-1", label: "Chat One" },
    ]);
  });
});

describe("a failed model list", () => {
  // If this fails: a bad key (400 at Gemini and xAI) or a wrong address is blamed on the model name.
  it.each([
    [400, "unauthorized", /API key/],
    [404, "bad-request", /base URL/],
  ])("explains a %i as %s", async (status, code, message) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));

    const failure = listApiModels("xai", { apiKey: "k", baseUrl: "" });

    await expect(failure).rejects.toMatchObject({ code });
    await expect(failure).rejects.toThrow(message);
  });
});

describe("the custom provider", () => {
  // If this fails: the key is sent in clear text, or to something that is not a web address.
  it.each(["http://example.com/v1", "ftp://example.com", "example.com/v1", "http://localhost.evil.com/v1"])(
    "refuses %s before anything is sent",
    async (baseUrl) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const calls = stubFetch(() => chatReply);

      await expect(apiModel("custom", { apiKey: "k", baseUrl }, "m")(request)).rejects.toMatchObject({
        code: "bad-request",
      });
      expect(calls).toEqual([]);
    },
  );

  // If this fails: a typed address with a trailing slash or a local server cannot be used.
  it.each([
    ["https://llm.example.com/v1/", "https://llm.example.com/v1/chat/completions"],
    ["http://localhost:11434/v1", "http://localhost:11434/v1/chat/completions"],
    ["http://127.0.0.1:1234/v1", "http://127.0.0.1:1234/v1/chat/completions"],
  ])("calls %s", async (baseUrl, url) => {
    const calls = stubFetch(() => chatReply);

    await apiModel("custom", { apiKey: "k", baseUrl }, "m")(request);

    expect(calls.map((c) => c.url)).toEqual([url]);
  });

  // If this fails: an address that blocks web pages reports a vague failure the user cannot act on.
  it("says the address must allow web pages when the request cannot be made", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));

    await expect(listApiModels("custom", { apiKey: "k", baseUrl: "https://x.example/v1" })).rejects.toThrow(/CORS/);
  });
});

describe("an OpenCode plan", () => {
  const listed = {
    data: [
      { id: "chat-m", type: "chat", api: { "chat-completions": {} } },
      { id: "resp-m", type: "chat", api: { responses: {} } },
      { id: "msg-m", type: "chat", api: { messages: {} } },
      { id: "other-m", type: "chat", api: { systemone: {} } },
      { id: "decide-m", type: "decision", api: { "chat-completions": {} } },
    ],
  };
  const replies: Record<string, unknown> = {
    "chat/completions": chatReply,
    responses: {
      object: "response",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "ok" }] }],
    },
    messages: { type: "message", role: "assistant", content: [{ type: "text", text: "ok" }] },
  };
  const answer = (url: string) =>
    url.endsWith("/models") ? listed : Object.entries(replies).find(([end]) => url.endsWith(end))![1];
  const credential = { apiKey: "oc-key", baseUrl: "" };

  // If this fails: models Ideator cannot talk to are offered.
  it("lists only chat models whose wire format it speaks", async () => {
    stubFetch(answer);

    const models = await listApiModels("opencode-go", credential);

    expect(models.map((m) => m.id)).toEqual(["chat-m", "resp-m", "msg-m"]);
  });

  // If this fails: a model is called in the wrong format, or past the relay (which a browser cannot do).
  it.each([
    ["chat-m", "go/openai/v1/chat/completions"],
    ["resp-m", "go/openai/v1/responses"],
    ["msg-m", "go/anthropic/v1/messages"],
  ])("sends %s through the relay as %s", async (model, path) => {
    vi.stubGlobal("location", { origin: "https://site.example" });
    const calls = stubFetch(answer);

    await expect(apiModel("opencode-go", credential, model)(request)).resolves.toBe("ok");

    const reply = calls.at(-1)!;
    expect(reply.url).toBe(`https://site.example/relay/opencode/${path}`);
    expect(reply.headers.get("x-opencode-session")).toBeTruthy();
    expect(reply.headers.get("authorization")).toBe("Bearer oc-key");
  });

  // If this fails: a stale model choice is sent blind instead of being named as unavailable.
  it("refuses a model the plan does not list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    stubFetch(answer);

    await expect(apiModel("opencode-zen", credential, "gone")(request)).rejects.toMatchObject({ code: "bad-request" });
  });
});

describe("takeTurn with an API key", () => {
  // If this fails: a user's key is sent to an Ideator server (or the web build needs one).
  it("calls only the provider itself and reports a rejected key without echoing it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    stubStorage("sk-ant-secret-value");
    const calls = stubRejectingFetch();
    const session = createSession("Product idea for Aerospace", { now: new Date(), id: "s1" });

    const failure = takeTurn({ session, provider: "anthropic", model: "claude-x", request: { type: "next" } });

    await expect(failure).rejects.toMatchObject({ code: "unauthorized" });
    await expect(failure).rejects.not.toThrow(/sk-ant-secret-value/);
    expect(calls.map((c) => new URL(c.url).origin)).toEqual(["https://api.anthropic.com"]);
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer sk-ant-secret-value");
  });
});

describe("fetchProviders on the web build", () => {
  // If this fails: the website calls a server it does not have, or offers a sign-in it cannot run.
  it("offers the API-key providers only, without a request, and says why sign-in is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE", "1");
    vi.resetModules();
    const web = await import("./http-client");
    const calls = stubRejectingFetch();

    const { providers, unavailable } = await web.fetchProviders();

    expect(providers.map((p) => [p.id, p.enabled])).toEqual(API_KEY_PROVIDERS.map((id) => [id, true]));
    expect(unavailable.map((u) => u.label)).toContain("Claude Code and Antigravity sign-in");
    expect(calls).toEqual([]);
  });

  // If this fails: a local copy stops offering its sign-in providers.
  it("adds the server's providers on a local copy", async () => {
    const server = { id: "claude-code", label: "Claude Code", auth: "sign-in", enabled: true };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ providers: [server] })));

    const { providers } = await fetchProviders();

    expect(providers.map((p) => p.id)).toEqual([...API_KEY_PROVIDERS, "claude-code"]);
  });
});
