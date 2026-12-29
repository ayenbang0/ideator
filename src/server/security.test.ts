import { mkdtemp, mkdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSandboxEnv, serverConfig } from "./env";
import { HttpError, mapProviderError } from "@/engine/errors";
import { appendClearedSandboxCookie, sandboxCookieValue } from "./http";
import { AGY_DENIED_ACTIONS, antigravityCli, writeAgyDenyRules } from "./signin/antigravity";
import {
  countSandboxes,
  ensureSandbox,
  newSandboxId,
  parseSandboxId,
  sandboxPaths,
  sweepSandboxes,
} from "./sandbox";

const SECRET = "sk-operator-secret-value-1234567890";

function pathsAt(root: string) {
  return sandboxPaths(root, "claude-code", "a".repeat(64));
}

describe("buildSandboxEnv", () => {
  // If this fails: a CLI child inherited an operator secret (key/token/flag).
  it("never contains operator secrets, only allow-listed variables", () => {
    const paths = pathsAt("/tmp/root");
    const env = buildSandboxEnv("claude-code", paths, {
      PATH: "/usr/bin:/bin",
      LANG: "en_US.UTF-8",
      TERM: "xterm",
      ANTHROPIC_API_KEY: SECRET,
      OPENAI_API_KEY: SECRET,
      GOOGLE_API_KEY: SECRET,
      GEMINI_API_KEY: SECRET,
      IDEATOR_ENABLE_CLAUDE_CODE: "1",
      IDEATOR_SCRIPTED_MODEL: "1",
      SOME_OPAQUE_TOKEN: SECRET,
      HOME: "/home/operator",
      CLAUDE_CONFIG_DIR: "/home/operator/.claude",
    });
    expect(env.PATH).toBe("/usr/bin:/bin");
    expect(env.LANG).toBe("en_US.UTF-8");
    for (const [key, value] of Object.entries(env)) {
      expect(value, key).not.toContain(SECRET);
      expect(key).not.toMatch(/KEY|TOKEN|SECRET|PASSWORD/i);
    }
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.IDEATOR_SCRIPTED_MODEL).toBeUndefined();
  });

  // If this fails: the CLI reads/writes the operator's home instead of the sandbox.
  it("points HOME, USERPROFILE and CLAUDE_CONFIG_DIR inside the sandbox", () => {
    const paths = pathsAt("/tmp/root");
    const env = buildSandboxEnv("claude-code", paths, { HOME: "/home/operator" });
    expect(env.HOME).toBe(paths.home);
    expect(env.USERPROFILE).toBe(paths.home);
    expect(env.CLAUDE_CONFIG_DIR).toBe(paths.claudeConfig);
    expect(env.HOME).not.toContain("operator");
  });

  // If this fails: signing in opens a browser on the server (a second tab on a
  // local install) instead of only in the user's browser.
  it("keeps Claude Code from opening a browser on the server", () => {
    const paths = sandboxPaths("/tmp/root", "claude-code", "c".repeat(64));
    const env = buildSandboxEnv("claude-code", paths, { BROWSER: "firefox" });
    expect(env.BROWSER).toBe("ideator-no-server-browser");
  });

  // If this fails: antigravity inherited the operator's Claude config dir.
  it("does not set CLAUDE_CONFIG_DIR for antigravity", () => {
    const paths = sandboxPaths("/tmp/root", "antigravity", "b".repeat(64));
    const env = buildSandboxEnv("antigravity", paths, {});
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(env.HOME).toBe(paths.home);
  });
});

describe("antigravity tool denial", () => {
  async function agySandbox(settings?: string) {
    const root = await mkdtemp(join(tmpdir(), "ideator-agy-"));
    const paths = sandboxPaths(root, "antigravity", "c".repeat(64));
    const file = join(paths.home, ".gemini", "antigravity-cli", "settings.json");
    if (settings !== undefined) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, settings);
    }
    return { root, paths, file };
  }

  // If this fails: a headless agy run on the server can use a tool (run commands, read files).
  it("denies every action and drops earlier allow rules, keeping other settings", async () => {
    const { root, paths, file } = await agySandbox(
      JSON.stringify({ theme: "dark", permissions: { allow: ["command(*)"] } }),
    );
    try {
      await writeAgyDenyRules(paths);
      const written = JSON.parse(await readFile(file, "utf8"));
      expect(written).toEqual({
        theme: "dark",
        permissions: {
          allow: [],
          ask: [],
          deny: AGY_DENIED_ACTIONS.map((action) => `${action}(*)`),
        },
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // If this fails: agy is spawned although its tools could not be denied.
  it("refuses to run when the settings file cannot be parsed", async () => {
    const { root, paths } = await agySandbox("not json");
    try {
      const cfg = { ...serverConfig({}), agyBin: "ideator-no-such-binary" };
      await expect(
        antigravityCli.runHeadless({ paths, cfg, model: "m", system: "s", user: "p" }),
      ).rejects.toThrow(SyntaxError);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // If this fails: a non-zero agy exit's error document is shown to the user as the reply.
  it("never returns an error document as a reply on a non-zero CLI exit", async () => {
    const { root, paths } = await agySandbox();
    try {
      const cfg = { ...serverConfig({}), agyBin: process.execPath };
      await expect(
        antigravityCli.runHeadless({ paths, cfg, model: "m", system: "s", user: "p" }),
      ).rejects.toMatchObject({ code: "provider" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("sandbox ids and paths", () => {
  // If this fails: cookie content can steer the sandbox path (traversal).
  it("rejects ids that are not exactly 64 hex chars", () => {
    for (const bad of [
      "../../etc/passwd",
      `${"a".repeat(64)}/../../evil`,
      "..%2f..%2fevil",
      "a".repeat(63),
      "a".repeat(65),
      "g".repeat(64),
      "",
      "  ",
    ]) {
      expect(parseSandboxId(bad), bad).toBeNull();
    }
    expect(parseSandboxId("A".repeat(64))).toBe("a".repeat(64));
    expect(parseSandboxId(newSandboxId())).toMatch(/^[0-9a-f]{64}$/);
  });

  // If this fails: an unvalidated id reached a filesystem path.
  it("sandboxPaths throws on invalid ids instead of building a path", () => {
    expect(() => sandboxPaths("/tmp/root", "claude-code", "../../evil")).toThrow();
    expect(() => sandboxPaths("/tmp/root", "claude-code", "short")).toThrow();
  });

  // If this fails: directory layout changed so two users could share a sandbox,
  // or one user's path escapes the sandbox root.
  it("derives a hashed directory inside the root, distinct per id and provider", () => {
    const root = "/tmp/root";
    const one = pathsAt(root);
    const two = sandboxPaths(root, "claude-code", "c".repeat(64));
    const otherProvider = sandboxPaths(root, "antigravity", "a".repeat(64));
    expect(one.dir.startsWith(join(root, "claude-code"))).toBe(true);
    expect(one.dir).not.toBe(two.dir);
    expect(one.dir).not.toBe(otherProvider.dir);
    expect(one.dir.split(/[\\/]/).pop()).toMatch(/^[0-9a-f]{64}$/);
    expect(one.home.startsWith(one.dir)).toBe(true);
    expect(one.work.startsWith(one.dir)).toBe(true);
  });
});

describe("sandbox lifecycle", () => {
  // If this fails: idle sandboxes (with stored CLI credentials) are never deleted.
  it("sweepSandboxes deletes directories older than the TTL and keeps fresh ones", async () => {
    const root = await mkdtemp(join(tmpdir(), "ideator-test-"));
    const cfg = serverConfig({ IDEATOR_SANDBOX_ROOT: root, IDEATOR_SANDBOX_TTL_HOURS: "1" });
    const now = new Date("2026-01-01T12:00:00Z");
    const fresh = await ensureSandbox(cfg, "claude-code", "d".repeat(64), now);
    const stale = await ensureSandbox(cfg, "claude-code", "e".repeat(64), new Date(now.getTime() - 1000));
    const longAgo = new Date(now.getTime() - 2 * 3_600_000);
    await utimes(stale.dir, longAgo, longAgo);
    await mkdir(join(root, "claude-code", "not-a-sandbox"), { recursive: true }).catch(() => undefined);

    const removed = await sweepSandboxes(cfg, now);
    expect(removed).toBe(1);
    await expect(stat(fresh.dir)).resolves.toBeDefined();
    await expect(stat(stale.dir)).rejects.toThrow();
  });

  // If this fails: more sandboxes than the cap can be created (disk/DoS).
  it("ensureSandbox refuses a new sandbox past IDEATOR_MAX_SANDBOXES", async () => {
    const root = await mkdtemp(join(tmpdir(), "ideator-test-"));
    const cfg = serverConfig({ IDEATOR_SANDBOX_ROOT: root, IDEATOR_MAX_SANDBOXES: "1" });
    await ensureSandbox(cfg, "claude-code", "f".repeat(64));
    expect(await countSandboxes(cfg)).toBe(1);
    await expect(ensureSandbox(cfg, "antigravity", "1".repeat(64))).rejects.toMatchObject({
      code: "rate-limited",
    });
    // The existing owner can still use theirs.
    await expect(ensureSandbox(cfg, "claude-code", "f".repeat(64))).resolves.toBeDefined();
  });
});

describe("error redaction", () => {
  // If this fails: a leaked API key reaches the browser in an error response.
  // mapProviderError builds its message from the label and status only, so
  // nothing in the provider's message (key, URL) can surface — no separate
  // redaction plumbing is needed anywhere.
  it("keys are absent from mapped provider error responses", () => {
    const err = Object.assign(new Error(`401 Unauthorized for key ${SECRET} at https://api.example.com/v1`), {
      status: 401,
    });
    const mapped = mapProviderError(err, "Anthropic");
    expect(mapped).toBeInstanceOf(HttpError);
    expect(mapped.code).toBe("unauthorized");
    expect(mapped.message).not.toContain(SECRET);
    expect(JSON.stringify({ error: { code: mapped.code, message: mapped.message } })).not.toContain(SECRET);
    expect(mapped.message).not.toContain("api.example.com");
  });

  // If this fails: a 429 from a provider is reported as a generic failure
  // (user cannot tell "wait and retry" from "broken").
  it("maps 429 to rate-limited and unknown failures to provider, without echoing the message", () => {
    const rate = mapProviderError(Object.assign(new Error(`slow down ${SECRET}`), { status: 429 }), "OpenAI");
    expect(rate.code).toBe("rate-limited");
    expect(rate.message).not.toContain(SECRET);

    const other = mapProviderError(new Error(`boom ${SECRET}`), "Google Gemini");
    expect(other.code).toBe("provider");
    expect(other.message).not.toContain(SECRET);
    expect(other.message).not.toContain("boom");
  });

  // If this fails: an already-safe HttpError is remapped to a generic
  // provider error, losing its code/status (e.g. a CLI timeout or a 409).
  it("passes HttpErrors through unchanged", () => {
    const original = new HttpError("provider", "No sign-in terminal is running. Start sign-in first.", 409);
    expect(mapProviderError(original, "Anthropic")).toBe(original);
  });
});

describe("per-provider sandbox cookies", () => {
  // If this fails: signing out of one provider clears the shared cookie and
  // orphans the other provider's sandbox.
  it("signing out of one provider clears only that provider's cookie", () => {
    const claudeId = "a".repeat(64);
    const agyId = "b".repeat(64);
    const headers = new Headers();
    appendClearedSandboxCookie(headers, "claude-code");
    const cleared = headers.get("set-cookie") ?? "";
    expect(cleared).toContain("ideator_sandbox_claude-code=;");
    expect(cleared).not.toContain("antigravity");
    // The other provider's cookie still resolves from a shared Cookie header.
    const req = new Request("http://localhost/api/signin/antigravity", {
      headers: { cookie: `ideator_sandbox_claude-code=${claudeId}; ideator_sandbox_antigravity=${agyId}` },
    });
    expect(sandboxCookieValue(req, "antigravity")).toBe(agyId);
    expect(sandboxCookieValue(req, "claude-code")).toBe(claudeId);
  });
});
