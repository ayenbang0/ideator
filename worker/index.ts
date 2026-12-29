/**
 * aydenyang.com/ideator: static files, plus the OpenCode relay. Runs only for
 * requests that match no static file.
 */
import { relayOpenCode } from "../src/relay/opencode";

const RELAY_PREFIX = "/ideator/relay/opencode/";

type Env = { ASSETS: { fetch: typeof fetch } };

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(RELAY_PREFIX)) return relayOpenCode(request, pathname.slice(RELAY_PREFIX.length));
    return env.ASSETS.fetch(request);
  },
};

export default worker;
