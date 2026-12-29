/**
 * Sign-in lifecycle: start, status, attach, input, and sign-out for one
 * provider's login terminal in the caller's sandbox.
 *
 * Resolving an existing sandbox touches its mtime (the TTL counts from last
 * use, not from sign-in) and starts the background sweeper; routes renew the
 * provider's cookie whenever they resolve one. Creation happens only on
 * start, after the route-level Origin check. Attaching a stream never
 * spawns a terminal — it attaches to the retained one or fails.
 */
import { SIGNIN_PROVIDERS, type SigninProvider } from "@/engine/api";
import type { ServerConfig } from "../env";
import { HttpError } from "@/engine/errors";
import { sandboxCookieValue } from "../http";
import {
  getLoginTerminal,
  getOrStartLoginTerminal,
  getRetainedLoginTerminal,
  killLoginTerminal,
  type LoginTerminal,
} from "../pty";
import {
  deleteSandbox,
  ensureSandbox,
  newSandboxId,
  parseSandboxId,
  sandboxExists,
  sandboxPaths,
  startSandboxSweeper,
  touchSandbox,
  type SandboxPaths,
} from "../sandbox";
import { SIGNIN_CLIS } from "./clis";

export interface ResolvedSandbox {
  provider: SigninProvider;
  id: string;
  paths: SandboxPaths;
}

/** @throws HttpError 404 when the route param is not a sign-in provider. */
export function parseSigninProvider(param: string): SigninProvider {
  if ((SIGNIN_PROVIDERS as readonly string[]).includes(param)) return param as SigninProvider;
  throw new HttpError("bad-request", "Unknown sign-in provider.", 404);
}

/** @throws HttpError disabled when the operator has not enabled this provider. */
export function assertSigninEnabled(provider: SigninProvider, cfg: ServerConfig): void {
  const cli = SIGNIN_CLIS[provider];
  if (!cli.enabled(cfg)) throw new HttpError("disabled", cli.disabledMessage);
}

/**
 * Resolve the caller's existing sandbox for this provider from its cookie,
 * without creating one, and touch it so its TTL counts from this use.
 * @returns null when there is no valid cookie or no sandbox directory yet.
 */
export async function resolveExistingSandbox(
  req: Request,
  provider: SigninProvider,
  cfg: ServerConfig,
): Promise<ResolvedSandbox | null> {
  const id = parseSandboxId(sandboxCookieValue(req, provider));
  if (id === null) return null;
  const paths = sandboxPaths(cfg.sandboxRoot, provider, id);
  if (!(await sandboxExists(paths))) return null;
  startSandboxSweeper(cfg);
  await touchSandbox(paths);
  return { provider, id, paths };
}

/** @throws HttpError unauthorized when the caller has no sandbox yet. */
export async function requireExistingSandbox(
  req: Request,
  provider: SigninProvider,
  cfg: ServerConfig,
): Promise<ResolvedSandbox> {
  const resolved = await resolveExistingSandbox(req, provider, cfg);
  if (!resolved) throw new HttpError("unauthorized", "Sign in first.");
  return resolved;
}

/**
 * Start (or reattach to) the provider's CLI login in the caller's sandbox,
 * creating the sandbox and issuing this provider's cookie id when needed.
 * @throws HttpError rate-limited when a new sandbox would exceed the cap,
 *         provider when the login command cannot be started.
 */
export async function startSignin(
  req: Request,
  provider: SigninProvider,
  cfg: ServerConfig,
): Promise<ResolvedSandbox> {
  const cli = SIGNIN_CLIS[provider];
  const id = parseSandboxId(sandboxCookieValue(req, provider)) ?? newSandboxId();
  const paths = await ensureSandbox(cfg, provider, id);
  getOrStartLoginTerminal(cli, id, paths, cfg);
  return { provider, id, paths };
}

/** Whether the CLI reports this sandbox signed in. Never credential files. */
export async function getSigninStatus(
  resolved: ResolvedSandbox,
  cfg: ServerConfig,
): Promise<boolean> {
  return SIGNIN_CLIS[resolved.provider].checkSignedIn(resolved.paths, cfg);
}

/**
 * The retained login terminal to attach a stream to — running or exited.
 * Never spawns one: attaching must not start a login the user did not begin.
 * @throws HttpError provider (409) when no terminal was started.
 */
export function attachSignin(resolved: ResolvedSandbox): LoginTerminal {
  const terminal = getRetainedLoginTerminal(resolved.provider, resolved.id);
  if (!terminal) {
    throw new HttpError("provider", "No sign-in terminal is running. Start sign-in first.", 409);
  }
  return terminal;
}

/**
 * Write keystrokes to the running login terminal.
 * @throws HttpError provider (409) when no terminal is running.
 */
export function writeSigninInput(resolved: ResolvedSandbox, data: string): void {
  const terminal = getLoginTerminal(resolved.provider, resolved.id);
  if (!terminal) {
    throw new HttpError("provider", "No sign-in terminal is running. Start sign-in first.", 409);
  }
  terminal.write(data);
}

/**
 * Sign out of one provider: kill its login terminal, run the CLI's own
 * logout, and delete its sandbox. The other provider's sandbox and cookie
 * are untouched. A missing sandbox is not an error.
 */
export async function signOut(
  req: Request,
  provider: SigninProvider,
  cfg: ServerConfig,
): Promise<void> {
  const id = parseSandboxId(sandboxCookieValue(req, provider));
  if (id === null) return;
  killLoginTerminal(provider, id);
  const resolved = await resolveExistingSandbox(req, provider, cfg);
  if (!resolved) return;
  await SIGNIN_CLIS[provider].logout(resolved.paths, cfg);
  await deleteSandbox(resolved.paths);
}
