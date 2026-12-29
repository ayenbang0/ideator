/**
 * Per-user sign-in sandboxes: one directory per browser, named by a hash of
 * the sandbox cookie. No path component ever comes from user input: the cookie
 * must be exactly 64 hex characters, and the directory is the SHA-256 of
 * `provider:id`, so even a hostile cookie value cannot steer the path.
 *
 * Each sign-in provider has its own cookie (see {@link sandboxCookieName}):
 * signing out of one provider must not clear the other's cookie.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { SIGNIN_PROVIDERS, type SigninProvider } from "@/engine/api";
import type { ServerConfig } from "./env";
import { HttpError, errorKind } from "@/engine/errors";

const ID_PATTERN = /^[0-9a-f]{64}$/;

/** How often the background sweeper removes idle sandboxes. */
export const SANDBOX_SWEEP_INTERVAL_MS = 3_600_000;

export interface SandboxPaths {
  /** `<root>/<provider>/<hash>` — the whole per-user sandbox. */
  dir: string;
  /** Fake home directory; the CLI's own credentials live under it. */
  home: string;
  /** Empty working directory for headless calls and the login terminal. */
  work: string;
  /** CLAUDE_CONFIG_DIR for claude-code; unused (but present) for antigravity. */
  claudeConfig: string;
}

/**
 * The cookie name carrying one provider's sandbox id. One cookie per
 * provider, so clearing one provider's cookie on sign-out leaves the other
 * provider's sandbox reachable.
 */
export function sandboxCookieName(provider: SigninProvider): string {
  return `ideator_sandbox_${provider}`;
}

/** A fresh sandbox id: 256 random bits, hex-encoded. */
export function newSandboxId(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Validate a cookie value as a sandbox id.
 * @returns the normalized (lowercase) id, or null for anything else — callers
 *          treat null as "no sandbox" and issue a fresh id on start.
 */
export function parseSandboxId(value: string | undefined | null): string | null {
  if (value === undefined || value === null) return null;
  const normalized = value.trim().toLowerCase();
  return ID_PATTERN.test(normalized) ? normalized : null;
}

/**
 * Paths for one sandbox. Pure: no I/O.
 * @throws Error when `id` is not a valid sandbox id (fail closed, never
 *         interpolate unvalidated input into a path).
 */
export function sandboxPaths(root: string, provider: SigninProvider, id: string): SandboxPaths {
  if (parseSandboxId(id) !== id) throw new Error("Invalid sandbox id.");
  const hash = createHash("sha256").update(`${provider}:${id}`).digest("hex");
  const dir = join(root, provider, hash);
  return {
    dir,
    home: join(dir, "home"),
    work: join(dir, "work"),
    claudeConfig: join(dir, "claude-config"),
  };
}

/**
 * Every existing sandbox directory across all sign-in providers.
 * The one listing used by both the cap count and the TTL sweep.
 */
export async function listSandboxDirs(cfg: ServerConfig): Promise<string[]> {
  const dirs: string[] = [];
  for (const provider of SIGNIN_PROVIDERS) {
    const providerDir = join(cfg.sandboxRoot, provider);
    let entries: string[];
    try {
      entries = await readdir(providerDir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const dir = join(providerDir, entry);
      try {
        if ((await stat(dir)).isDirectory()) dirs.push(dir);
      } catch {
        // Entry vanished mid-scan; it is not a live sandbox.
      }
    }
  }
  return dirs;
}

/** Count existing sandbox directories across all providers. */
export async function countSandboxes(cfg: ServerConfig): Promise<number> {
  return (await listSandboxDirs(cfg)).length;
}

/** Delete sandboxes idle longer than the TTL. @returns how many were removed. */
export async function sweepSandboxes(cfg: ServerConfig, now: Date = new Date()): Promise<number> {
  const cutoff = now.getTime() - cfg.sandboxTtlMs;
  let removed = 0;
  for (const dir of await listSandboxDirs(cfg)) {
    try {
      const info = await stat(dir);
      if (info.mtimeMs < cutoff) {
        await rm(dir, { recursive: true, force: true });
        removed += 1;
      }
    } catch {
      // Vanished mid-sweep; nothing to do.
    }
  }
  return removed;
}

let sweeperTimer: NodeJS.Timeout | undefined;
/** Sandbox root the running sweeper was started for; a different root restarts it. */
let sweeperRoot: string | undefined;

/**
 * Start (once, per sandbox root) the background TTL sweep on a timer, so idle
 * sandboxes holding CLI credentials are removed even when nobody signs in.
 * The timer is unref'd: it never keeps the process alive.
 * @returns a function that stops the sweeper.
 */
export function startSandboxSweeper(
  cfg: ServerConfig,
  intervalMs: number = SANDBOX_SWEEP_INTERVAL_MS,
): () => void {
  if (sweeperTimer !== undefined && sweeperRoot === cfg.sandboxRoot) {
    return stopSandboxSweeper;
  }
  stopSandboxSweeper();
  sweeperRoot = cfg.sandboxRoot;
  sweeperTimer = setInterval(() => {
    void sweepSandboxes(cfg).catch((err: unknown) => {
      console.error(`[ideator] sandbox sweep failed error=${errorKind(err)}`);
    });
  }, intervalMs);
  sweeperTimer.unref();
  return stopSandboxSweeper;
}

/** Stop the background TTL sweeper, if running. */
export function stopSandboxSweeper(): void {
  if (sweeperTimer !== undefined) clearInterval(sweeperTimer);
  sweeperTimer = undefined;
  sweeperRoot = undefined;
}

/**
 * Renew a sandbox's idle clock by touching its directory mtime, so the TTL
 * counts from last use rather than from sign-in.
 * @throws whatever the filesystem throws (the directory is expected to exist).
 */
export async function touchSandbox(paths: SandboxPaths, now: Date = new Date()): Promise<void> {
  await utimes(paths.dir, now, now);
}

/**
 * Create (if needed) and touch one user's sandbox, enforcing the TTL sweep
 * and the maximum number of sandboxes.
 * @throws HttpError rate-limited when a new sandbox would exceed the cap.
 * @throws Error when `id` is invalid (see {@link sandboxPaths}).
 */
export async function ensureSandbox(
  cfg: ServerConfig,
  provider: SigninProvider,
  id: string,
  now: Date = new Date(),
): Promise<SandboxPaths> {
  const paths = sandboxPaths(cfg.sandboxRoot, provider, id);
  startSandboxSweeper(cfg);
  await sweepSandboxes(cfg, now);
  const exists = await stat(paths.dir)
    .then((info) => info.isDirectory())
    .catch(() => false);
  if (!exists && (await countSandboxes(cfg)) >= cfg.maxSandboxes) {
    throw new HttpError("rate-limited", "Sign-in sandboxes are full. Try again later.");
  }
  for (const dir of [paths.home, paths.work, paths.claudeConfig]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
  }
  await touchSandbox(paths, now);
  return paths;
}

/** True when a sandbox directory already exists for this id (no creation). */
export async function sandboxExists(paths: SandboxPaths): Promise<boolean> {
  return stat(paths.dir)
    .then((info) => info.isDirectory())
    .catch(() => false);
}

/** Delete a sandbox and everything the CLI wrote into it. */
export async function deleteSandbox(paths: SandboxPaths): Promise<void> {
  await rm(paths.dir, { recursive: true, force: true });
}
