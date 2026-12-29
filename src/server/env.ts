/**
 * Operator configuration for the server, read from environment variables, and
 * the allow-listed environment handed to sign-in CLI child processes.
 *
 * The child environment is built from an allow-list on purpose: the server's
 * own provider keys, tokens and flags must never reach a CLI sandbox, where
 * the account belongs to a browser user, not to the operator.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SigninProvider } from "@/engine/api";
import type { SandboxPaths } from "./sandbox";

export type ServerEnv = Readonly<Record<string, string | undefined>>;

export interface ServerConfig {
  enableClaudeCode: boolean;
  enableAntigravity: boolean;
  scriptedEnabled: boolean;
  sandboxRoot: string;
  sandboxTtlMs: number;
  maxSandboxes: number;
  /** CLI executables. Operator-configured only; never influenced by a request. */
  claudeBin: string;
  agyBin: string;
}

/** Parse a positive integer, falling back to `fallback` for anything else. */
function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Read the server configuration.
 * @throws never; malformed numbers fall back to the documented defaults.
 */
export function serverConfig(env: ServerEnv = process.env): ServerConfig {
  const ttlHours = positiveInt(env.IDEATOR_SANDBOX_TTL_HOURS, 12);
  return {
    enableClaudeCode: env.IDEATOR_ENABLE_CLAUDE_CODE === "1",
    enableAntigravity: env.IDEATOR_ENABLE_ANTIGRAVITY === "1",
    scriptedEnabled: env.IDEATOR_SCRIPTED_MODEL === "1",
    sandboxRoot: env.IDEATOR_SANDBOX_ROOT?.trim() ? env.IDEATOR_SANDBOX_ROOT : join(tmpdir(), "ideator-sandboxes"),
    sandboxTtlMs: ttlHours * 3_600_000,
    maxSandboxes: positiveInt(env.IDEATOR_MAX_SANDBOXES, 25),
    claudeBin: env.IDEATOR_CLAUDE_BIN?.trim() ? env.IDEATOR_CLAUDE_BIN : "claude",
    agyBin: env.IDEATOR_AGY_BIN?.trim() ? env.IDEATOR_AGY_BIN : "agy",
  };
}

/**
 * The only server variables a CLI child may inherit: executable lookup, locale,
 * temp directory and system root. Everything else — provider keys, tokens,
 * operator flags — stays out by construction.
 */
export const SANDBOX_ENV_ALLOWLIST = [
  "PATH",
  "PATHEXT",
  "ComSpec",
  "SystemRoot",
  "WINDIR",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LANGUAGE",
  "LC_ALL",
  "LC_CTYPE",
  "LC_MESSAGES",
  "TZ",
  "TERM",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
] as const;

/**
 * Build the environment for one CLI child in one user's sandbox.
 * Per-user home/config variables point inside the sandbox; nothing from the
 * server's own HOME or config directories is inherited.
 */
export function buildSandboxEnv(
  provider: SigninProvider,
  paths: SandboxPaths,
  source: ServerEnv = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of SANDBOX_ENV_ALLOWLIST) {
    const value = source[key];
    if (value !== undefined && value !== "") env[key] = value;
  }
  env.TERM = env.TERM ?? "xterm-256color";
  env.HOME = paths.home;
  env.USERPROFILE = paths.home;
  env.XDG_CONFIG_HOME = join(paths.home, ".config");
  env.XDG_CACHE_HOME = join(paths.home, ".cache");
  env.XDG_DATA_HOME = join(paths.home, ".local", "share");
  if (provider === "claude-code") {
    env.CLAUDE_CONFIG_DIR = paths.claudeConfig;
    // Claude Code runs $BROWSER to open its sign-in link. That would open on the
    // server, so name a program that does not exist: the page opens the link in
    // the user's own browser instead.
    env.BROWSER = "ideator-no-server-browser";
  }
  return env;
}
