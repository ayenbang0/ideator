import { describe, expect, it } from "vitest";
import { antigravityCli } from "./antigravity";
import { findAuthorizeUrl } from "./authorize-url";
import { claudeCodeCli } from "./claude-code";

const CLAUDE_URL = "https://claude.com/cai/oauth/authorize?code=true&state=abc_d-e";
const AGY_URL = "https://accounts.google.com/o/oauth2/auth?client_id=1&state=xyz";

describe("findAuthorizeUrl", () => {
  // If this fails: `claude auth login` output (a terminal hyperlink) yields no link, or one with escape bytes in it.
  it("reads the link out of Claude Code's terminal hyperlink", () => {
    const output = `If the browser didn't open, visit: \x1b[94m\x1b]8;id=1;${CLAUDE_URL}\x1b\\${CLAUDE_URL}\x1b[m\x1b]8;;\x1b\\\r\n`;
    expect(findAuthorizeUrl(output, claudeCodeCli.authorizeHosts)).toBe(CLAUDE_URL);
  });

  // If this fails: `agy login` output, whose link ends at a cursor move instead of a newline, yields no link.
  it("reads the link out of Antigravity's cursor-positioned output", () => {
    const output = `Open this URL in a browser to sign in with Google:\x1b[3;1H  ${AGY_URL}\x1b[9;1HPaste the code`;
    expect(findAuthorizeUrl(output, antigravityCli.authorizeHosts)).toBe(AGY_URL);
  });

  // If this fails: the page opens a truncated link while the rest is still in flight.
  it("ignores a link with nothing after it yet", () => {
    expect(findAuthorizeUrl(`visit: ${CLAUDE_URL}`, claudeCodeCli.authorizeHosts)).toBeNull();
  });

  // If this fails: the page auto-opens a site that is not the provider's sign-in.
  it.each([
    "https://claude.com.evil.example/oauth/authorize",
    "https://evil.example/?next=https://claude.com/",
    "https://claude.com@evil.example/oauth/authorize",
    "http://claude.com/cai/oauth/authorize",
  ])("refuses %s", (url) => {
    expect(findAuthorizeUrl(`visit: ${url}\n`, claudeCodeCli.authorizeHosts)).toBeNull();
  });
});
