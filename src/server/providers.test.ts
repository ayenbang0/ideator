import { describe, expect, it } from "vitest";
import { serverConfig } from "./env";
import { HttpError } from "./errors";
import { assertProviderEnabled, assertSafeModelId, connect, providerInfos } from "./providers";
import { agyHeadlessArgs, agyReplyFromResult, extractAgyText, parseAgyModels } from "./signin/antigravity";
import { CLAUDE_CODE_MODELS, claudeHeadlessArgs } from "./signin/claude-code";
import { SIGNIN_CLIS } from "./signin/clis";
import { assertSigninEnabled } from "./signin/session";

/** A bare request for `connect`: no API key header, no sign-in cookie. */
function bareRequest(): Request {
  return new Request("http://localhost/api/test");
}

describe("provider enablement", () => {
  // If this fails: a sign-in provider runs without the operator opting in.
  it("refuses disabled sign-in providers (claude-code, antigravity)", () => {
    const cfg = serverConfig({});
    expect(() => assertProviderEnabled("claude-code", cfg)).toThrow(HttpError);
    expect(() => assertProviderEnabled("antigravity", cfg)).toThrow(
      expect.objectContaining({ code: "disabled" }),
    );
    expect(() => assertSigninEnabled("claude-code", cfg)).toThrow(
      expect.objectContaining({ code: "disabled" }),
    );
    const on = serverConfig({ IDEATOR_ENABLE_CLAUDE_CODE: "1", IDEATOR_ENABLE_ANTIGRAVITY: "1" });
    expect(() => assertProviderEnabled("claude-code", on)).not.toThrow();
    expect(() => assertProviderEnabled("antigravity", on)).not.toThrow();
  });

  // If this fails: the scripted test model is reachable in production.
  it("gates the scripted model on IDEATOR_SCRIPTED_MODEL=1", async () => {
    const off = serverConfig({});
    expect(off.scriptedEnabled).toBe(false);
    expect(() => assertProviderEnabled("scripted", off)).toThrow(
      expect.objectContaining({ code: "disabled" }),
    );
    const on = serverConfig({ IDEATOR_SCRIPTED_MODEL: "1" });
    expect(() => assertProviderEnabled("scripted", on)).not.toThrow();
    const connected = await connect(bareRequest(), "scripted", on);
    await expect(connected.listModels()).resolves.toEqual([
      { id: "scripted", label: "Scripted (test replies)" },
    ]);
    const info = providerInfos(off).find((p) => p.id === "scripted");
    expect(info?.enabled).toBe(false);
  });

  // If this fails: /api/providers misreports enablement to the browser.
  it("providerInfos marks sign-in/scripted disabled by default, API-key providers enabled", () => {
    const infos = providerInfos(serverConfig({}));
    const byId = new Map(infos.map((p) => [p.id, p]));
    expect(byId.get("anthropic")?.enabled).toBe(true);
    expect(byId.get("openai")?.enabled).toBe(true);
    expect(byId.get("gemini")?.enabled).toBe(true);
    expect(byId.get("claude-code")?.enabled).toBe(false);
    expect(byId.get("claude-code")?.note).toBeTruthy();
    expect(byId.get("antigravity")?.enabled).toBe(false);
    const on = providerInfos(serverConfig({ IDEATOR_ENABLE_CLAUDE_CODE: "1" }));
    expect(on.find((p) => p.id === "claude-code")?.enabled).toBe(true);
  });

  // If this fails: claude-code model list is not the CLI aliases.
  it("claude-code lists the opus/sonnet/haiku aliases", async () => {
    const on = serverConfig({ IDEATOR_ENABLE_CLAUDE_CODE: "1" });
    const connected = await connect(bareRequest(), "claude-code", on);
    await expect(connected.listModels()).resolves.toEqual(CLAUDE_CODE_MODELS);
    expect(CLAUDE_CODE_MODELS.map((m) => m.id)).toEqual(["opus", "sonnet", "haiku"]);
  });

  // If this fails: an API-key provider call proceeds (and cannot succeed) with no key,
  // or the missing-key error leaks something about the request.
  it("API-key providers refuse a missing key with unauthorized", async () => {
    await expect(connect(bareRequest(), "anthropic", serverConfig({}), "claude-sonnet-4-5")).rejects.toMatchObject({
      code: "unauthorized",
    });
  });

  // If this fails: a crafted model id smuggles a flag into a CLI argv.
  it("rejects model ids that could be CLI flags or contain whitespace", () => {
    for (const bad of ["--help", "-p", "sonnet --evil", "a;b", " opus", ""]) {
      expect(() => assertSafeModelId(bad), bad).toThrow(expect.objectContaining({ code: "bad-request" }));
    }
    expect(() => assertSafeModelId("claude-sonnet-4-5")).not.toThrow();
    expect(() => assertSafeModelId("models/gemini-2.5-flash")).not.toThrow();
  });
});

describe("CLI argv builders", () => {
  // If this fails: the login terminal runs something other than the CLI login command.
  it("login commands are exactly the official sign-in commands", () => {
    expect(SIGNIN_CLIS["claude-code"].loginArgs).toEqual(["auth", "login", "--claudeai"]);
    expect(SIGNIN_CLIS.antigravity.loginArgs).toEqual(["login", "--no-browser"]);
  });

  // If this fails: headless claude can use tools/MCP/settings or persists sessions.
  it("claude headless disables tools, MCP, slash commands and session persistence", () => {
    const args = claudeHeadlessArgs({ model: "sonnet", system: "SYS" });
    expect(args[0]).toBe("-p");
    expect(args).toContain("--no-session-persistence");
    expect(args).toContain("--safe-mode");
    expect(args).toContain("--strict-mcp-config");
    expect(args).toContain("--disable-slash-commands");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args).not.toContain("--bare");
    expect(args[args.indexOf("--system-prompt") + 1]).toBe("SYS");
    expect(args[args.indexOf("--model") + 1]).toBe("sonnet");
  });

  // If this fails: headless agy is not asked for JSON or can run slash commands.
  it("agy headless uses -p with JSON output and slash commands disabled", () => {
    const args = agyHeadlessArgs({ model: "m1", prompt: "PROMPT" });
    expect(args[0]).toBe("-p");
    expect(args[1]).toBe("PROMPT");
    expect(args).toContain("--output-format");
    expect(args[args.indexOf("--output-format") + 1]).toBe("json");
    expect(args).toContain("--disable-slash-commands");
  });

  // If this fails: agy JSON replies are misread (empty model reply shown as error,
  // or an error document shown as the reply).
  it("extractAgyText finds reply text in JSON and falls back to raw text", () => {
    expect(extractAgyText(JSON.stringify({ response: "hello" }))).toBe("hello");
    expect(extractAgyText(JSON.stringify({ result: { text: "deep" } }))).toBe("deep");
    expect(extractAgyText("plain reply")).toBe("plain reply");
    expect(() => extractAgyText("   ")).toThrow(expect.objectContaining({ code: "provider" }));
  });

  // If this fails: a failed agy run's error document is returned as the model's reply.
  it("agyReplyFromResult refuses stdout from a non-zero exit, however reply-shaped", () => {
    const errorDoc = JSON.stringify({ response: "error document, not a reply" });
    expect(() => agyReplyFromResult({ stdout: errorDoc, stderr: "", code: 1 })).toThrow(
      expect.objectContaining({ code: "provider" }),
    );
    expect(agyReplyFromResult({ stdout: errorDoc, stderr: "", code: 0 })).toBe("error document, not a reply");
  });

  // If this fails: `agy models` output with headers/blanks becomes bogus models.
  it("parseAgyModels skips headers and blank lines and dedupes", () => {
    const models = parseAgyModels("Available models:\n\n- gemini-3-pro  - Recommended\n- gemini-3-flash\ngemini-3-pro\n");
    expect(models.map((m) => m.id)).toEqual(["gemini-3-pro", "gemini-3-flash"]);
    expect(models[0]?.label).toContain("Recommended");
  });
});
