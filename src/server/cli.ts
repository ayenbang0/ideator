/**
 * Headless runs of the unmodified sign-in CLIs (`claude`, `agy`) inside one
 * user's sandbox, plus the {@link SigninCli} contract each CLI implements
 * in its own file (`./signin/claude-code`, `./signin/antigravity`).
 *
 * This module owns only the generic spawn machinery: no shell, the sandbox's
 * empty work directory, the allow-listed environment, a hard timeout, and
 * capped output. Argv builders, reply parsing, status and logout commands
 * belong to the per-CLI files.
 *
 * The server never reads CLI credential files. Signed-in state comes from the
 * CLI's own status commands; logout is the CLI's own logout command.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join, sep } from "node:path";
import type { ModelsResponse, SigninProvider } from "@/engine/api";
import type { ServerConfig } from "./env";
import { HttpError, mapProviderError } from "@/engine/errors";
import type { SandboxPaths } from "./sandbox";

export const HEADLESS_TIMEOUT_MS = 180_000;
export const STATUS_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

export interface CliRunResult {
  stdout: string;
  stderr: string;
  code: number;
}

/** What one headless turn needs from its caller. */
export interface CliHeadlessInput {
  paths: SandboxPaths;
  cfg: ServerConfig;
  model: string;
  system: string;
  user: string;
  signal?: AbortSignal;
}

/**
 * Everything the server needs from one official sign-in CLI: its binary,
 * login/logout argv, status check, headless reply, and model list.
 * Implementations live per CLI and never read credential files.
 */
export interface SigninCli {
  readonly provider: SigninProvider;
  /** Human label, safe to show, e.g. "Claude Code". */
  readonly label: string;
  readonly loginArgs: readonly string[];
  readonly logoutArgs: readonly string[];
  /** Exact hosts of the sign-in link the login command prints; no other link is auto-opened. */
  readonly authorizeHosts: readonly string[];
  /** The operator message when this provider is switched off. */
  readonly disabledMessage: string;
  /** Whether the operator has switched this provider on. */
  enabled(cfg: ServerConfig): boolean;
  /** The executable for this CLI under `cfg`. */
  bin(cfg: ServerConfig): string;
  /** Ask the CLI itself whether this sandbox is signed in. */
  checkSignedIn(paths: SandboxPaths, cfg: ServerConfig): Promise<boolean>;
  /** Run the CLI's own logout. Best effort: the caller deletes the sandbox anyway. */
  logout(paths: SandboxPaths, cfg: ServerConfig): Promise<void>;
  /**
   * One headless turn; resolves with the reply text.
   * @throws HttpError provider on a non-zero CLI exit or unusable output.
   */
  runHeadless(input: CliHeadlessInput): Promise<string>;
  /**
   * List this CLI's models. `paths` is null when the caller has no sandbox;
   * CLIs that can answer without one (fixed aliases) ignore it.
   * @throws HttpError unauthorized when a sandbox is required but absent.
   */
  listModels(paths: SandboxPaths | null, cfg: ServerConfig): Promise<ModelsResponse["models"]>;
}

/**
 * Resolve a bare CLI name to an absolute executable path via PATH.
 * Windows CreateProcess (and node-pty's ConPTY) do not reliably find bare
 * names, so both spawn paths resolve first. A name containing a path
 * separator, or one not found, is returned unchanged (spawn then errors).
 */
export function resolveBin(bin: string, pathEnv: string | undefined): string {
  if (bin.includes(sep) || bin.includes("/")) return bin;
  const extensions = (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter(Boolean);
  const candidates = process.platform === "win32" ? extensions.map((ext) => bin + ext.toLowerCase()) : [bin];
  for (const dir of (pathEnv ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const candidate of candidates) {
      const full = join(dir, candidate);
      if (existsSync(full)) return full;
    }
  }
  return bin;
}

export interface RunCliOptions {
  bin: string;
  args: readonly string[];
  env: Record<string, string>;
  cwd: string;
  input?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  providerLabel: string;
}

/**
 * Run a CLI to completion with capped output and a hard timeout.
 * @throws HttpError provider on spawn failure or timeout (message is generic
 *         and built by {@link mapProviderError}, so no secret can surface).
 */
export function runCli(opts: RunCliOptions): Promise<CliRunResult> {
  const timeoutMs = opts.timeoutMs ?? HEADLESS_TIMEOUT_MS;
  // Executor form: Promise.withResolvers is not in this project's lib types.
  return new Promise<CliRunResult>((resolve, reject) => {
    const nodeEnv = opts.env.NODE_ENV;
    const env: NodeJS.ProcessEnv = {
      ...opts.env,
      NODE_ENV: nodeEnv === "production" || nodeEnv === "test" ? nodeEnv : "development",
    };
    const child = spawn(resolveBin(opts.bin, opts.env.PATH), [...opts.args], {
      cwd: opts.cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      signal: opts.signal,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new HttpError("provider", `${opts.providerLabel} timed out. Try again.`));
    }, timeoutMs);
    timer.unref();
    const append = (current: string, chunk: Buffer): string => {
      const room = MAX_OUTPUT_BYTES - Buffer.byteLength(current, "utf8");
      return room <= 0 ? current : current + chunk.toString("utf8").slice(0, room);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = append(stderr, chunk);
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(mapProviderError(err, opts.providerLabel));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, code: code ?? -1 });
    });
    if (opts.input !== undefined) {
      child.stdin.on("error", () => undefined);
      child.stdin.end(opts.input);
    } else {
      child.stdin.end();
    }
  });
}
