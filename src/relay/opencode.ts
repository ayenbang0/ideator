/**
 * The one relay Ideator needs: OpenCode refuses calls made by web pages, so
 * the page sends them to its own origin and this passes them on to
 * opencode.ai. Shared by the Cloudflare Worker (website) and the Next route
 * (local copy), so it imports nothing platform-specific. It stores and logs
 * nothing.
 */

const UPSTREAM = "https://opencode.ai/inference/";

/** The only upstream paths reachable through the relay. */
export const RELAY_PATHS: readonly string[] = [
  "go/openai/v1/chat/completions",
  "go/openai/v1/responses",
  "go/anthropic/v1/messages",
  "openai/v1/chat/completions",
  "openai/v1/responses",
  "anthropic/v1/messages",
];

/** The only request headers passed upstream; cookies in particular never are. */
const FORWARDED_HEADERS = ["authorization", "content-type", "anthropic-version", "x-opencode-session"];

/** Whether the request was made by a page on the origin it was sent to. */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null || !URL.canParse(origin)) return false;
  return new URL(origin).host === (request.headers.get("host") ?? new URL(request.url).host);
}

/**
 * Pass one POST on to `UPSTREAM + path` and stream the answer back.
 * @postcondition nothing is sent upstream unless the method is POST (else 405),
 *   `path` is in {@link RELAY_PATHS} (else 404) and the request comes from this
 *   origin's own pages (else 403). The answer keeps only status, body and
 *   content type.
 */
export async function relayOpenCode(request: Request, path: string): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!RELAY_PATHS.includes(path)) return new Response(null, { status: 404 });
  if (!isSameOrigin(request)) return new Response(null, { status: 403 });

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const upstream = await fetch(UPSTREAM + path, {
    method: "POST",
    headers,
    body: await request.arrayBuffer(),
    signal: request.signal,
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}
