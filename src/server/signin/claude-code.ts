/**
 * Claude Code as a {@link SigninCli}: the unmodified `claude` binary's
 * subscription sign-in, status, logout, headless `-p` runs, and the
 * CLI alias model list. Runs only inside the caller's sandbox.
 */
import type { ModelsResponse } from "@/engine/api";
import { STATUS_TIMEOUT_MS, runCli, type SigninCli } from "../cli";
import { buildSandboxEnv, type ServerConfig } from "../env";
import { HttpError, errorKind } from "@/engine/errors";
import type { SandboxPaths } from "../sandbox";

/**
 * Claude Code headless (`claude -p`): no tools, no MCP servers, no settings
 * customisations, no slash commands, no saved session. The prompt arrives on
 * stdin, so its length is not bounded by argv limits. Note `--bare` is
 * deliberately absent: it disables OAuth, which is the sign-in we rely on.
 */
export function claudeHeadlessArgs(input: { model: string; system: string }): readonly string[] {
  return [
    "-p",
    "--output-format",
    "text",
    "--no-session-persistence",
    "--safe-mode",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--tools",
    "",
    "--permission-mode",
    "dontAsk",
    "--system-prompt",
    input.system,
    "--model",
    input.model,
  ];
}

/** The CLI aliases Claude Code sells by; the model list for claude-code. */
export const CLAUDE_CODE_MODELS: ModelsResponse["models"] = [
  { id: "opus", label: "Opus (latest)" },
  { id: "sonnet", label: "Sonnet (latest)" },
  { id: "haiku", label: "Haiku (latest)" },
];

/** Ask `claude auth status` whether this sandbox is signed in. Never reads credential files. */
async function claudeCheckSignedIn(paths: SandboxPaths, cfg: ServerConfig): Promise<boolean> {
  const result = await runCli({
    bin: cfg.claudeBin,
    args: ["auth", "status", "--json"],
    env: buildSandboxEnv("claude-code", paths),
    cwd: paths.work,
    timeoutMs: STATUS_TIMEOUT_MS,
    providerLabel: "Claude Code",
  });
  try {
    const parsed = JSON.parse(result.stdout.trim()) as Record<string, unknown>;
    if (typeof parsed.loggedIn === "boolean") return parsed.loggedIn;
  } catch {
    // Fall through to the exit code.
  }
  return result.code === 0;
}

/** Run `claude auth logout`. Best effort: the caller deletes the sandbox anyway. */
async function claudeLogout(paths: SandboxPaths, cfg: ServerConfig): Promise<void> {
  try {
    await runCli({
      bin: cfg.claudeBin,
      args: ["auth", "logout"],
      env: buildSandboxEnv("claude-code", paths),
      cwd: paths.work,
      timeoutMs: STATUS_TIMEOUT_MS,
      providerLabel: "Claude Code",
    });
  } catch (err) {
    console.error(`[ideator] cli logout failed provider=claude-code error=${errorKind(err)}`);
  }
}

/**
 * One `claude -p` turn; resolves with the reply text on stdout.
 * @throws HttpError provider on a non-zero CLI exit.
 */
async function claudeRunHeadless(input: {
  paths: SandboxPaths;
  cfg: ServerConfig;
  model: string;
  system: string;
  user: string;
  signal?: AbortSignal;
}): Promise<string> {
  const result = await runCli({
    bin: input.cfg.claudeBin,
    args: [...claudeHeadlessArgs({ model: input.model, system: input.system })],
    env: buildSandboxEnv("claude-code", input.paths),
    cwd: input.paths.work,
    input: input.user,
    signal: input.signal,
    providerLabel: "Claude Code",
  });
  if (result.code !== 0) {
    console.error(`[ideator] cli failed provider=claude-code code=${result.code}`);
    throw new HttpError("provider", "Claude Code could not complete the request. Try again.");
  }
  return result.stdout;
}

/** The claude-code {@link SigninCli}. */
export const claudeCodeCli: SigninCli = {
  provider: "claude-code",
  label: "Claude Code",
  // claude: subscription sign-in.
  loginArgs: ["auth", "login", "--claudeai"],
  logoutArgs: ["auth", "logout"],
  authorizeHosts: ["claude.com", "claude.ai", "platform.claude.com"],
  disabledMessage: "Claude Code sign-in is disabled on this server.",
  enabled: (cfg) => cfg.enableClaudeCode,
  bin: (cfg) => cfg.claudeBin,
  checkSignedIn: claudeCheckSignedIn,
  logout: claudeLogout,
  runHeadless: claudeRunHeadless,
  // The alias list is fixed; it answers with or without a sandbox.
  listModels: async () => CLAUDE_CODE_MODELS,
};
