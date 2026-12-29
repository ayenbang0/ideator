import { afterEach, describe, expect, it, vi } from "vitest";
import { RELAY_PATHS, relayOpenCode } from "./opencode";

const PATH = "go/openai/v1/chat/completions";

/** A page's POST to the relay; `headers` override the same-origin defaults. */
function pageRequest(headers: Record<string, string> = {}, method = "POST"): Request {
  return new Request("https://site.example/ideator/relay/opencode/" + PATH, {
    method,
    headers: { origin: "https://site.example", "content-type": "application/json", ...headers },
    body: method === "POST" ? '{"model":"m"}' : undefined,
  });
}

function stubUpstream(status = 200) {
  const upstream = vi.fn(
    async () =>
      new Response('{"ok":true}', {
        status,
        headers: { "content-type": "application/json", "set-cookie": "a=1" },
      }),
  );
  vi.stubGlobal("fetch", upstream);
  return upstream;
}

afterEach(() => vi.unstubAllGlobals());

describe("relayOpenCode", () => {
  // If this fails: a site's cookies or other headers leak to OpenCode, or the key does not reach it.
  it("forwards the body and only the listed headers to opencode.ai", async () => {
    const upstream = stubUpstream();

    await relayOpenCode(pageRequest({ authorization: "Bearer k", "x-stainless-os": "w", cookie: "secret=1" }), PATH);

    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://opencode.ai/inference/" + PATH);
    expect(Object.fromEntries(new Headers(init.headers))).toEqual({
      authorization: "Bearer k",
      "content-type": "application/json",
    });
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe('{"model":"m"}');
  });

  // If this fails: an upstream refusal looks like success, or upstream cookies are set on our origin.
  it("returns the upstream status and body without its other headers", async () => {
    stubUpstream(429);

    const response = await relayOpenCode(pageRequest(), PATH);

    expect(response.status).toBe(429);
    expect(await response.text()).toBe('{"ok":true}');
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  // If this fails: an allowed reply path is unreachable.
  it.each(RELAY_PATHS)("passes on %s", async (path) => {
    const upstream = stubUpstream();

    await relayOpenCode(pageRequest(), path);

    expect(upstream).toHaveBeenCalledOnce();
  });

  // If this fails: the relay is an open proxy that other sites, or any path, can use.
  it.each([
    ["another site", pageRequest({ origin: "https://evil.example" }), PATH, 403],
    ["a request naming no origin", pageRequest({ origin: "" }), PATH, 403],
    ["an opaque origin", pageRequest({ origin: "null" }), PATH, 403],
    ["an unlisted path", pageRequest(), "go/openai/v1/models", 404],
    ["a path climbing out", pageRequest(), "go/../../auth", 404],
    ["an empty path", pageRequest(), "", 404],
    ["a GET", pageRequest({}, "GET"), PATH, 405],
  ])("refuses %s without calling upstream", async (_name, request, path, status) => {
    const upstream = stubUpstream();

    const response = await relayOpenCode(request, path);

    expect(response.status).toBe(status);
    expect(upstream).not.toHaveBeenCalled();
  });
});
