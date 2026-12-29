/**
 * Login terminals: one node-pty process per signing-in user, running only the
 * CLI's own login command — never a shell. Output is buffered (bounded) so a
 * stream can replay it, and fanned out to subscribers.
 *
 * An exited terminal stays in the registry — buffer included — until the next
 * start for that user replaces it, so a stream attaching after the CLI has
 * already finished still replays what the CLI printed. Attaching never
 * starts a terminal; only an explicit start does.
 */
import type { IPty } from "node-pty";
import * as pty from "node-pty";
import type { SigninProvider } from "@/engine/api";
import type { SigninCli } from "./cli";
import { resolveBin } from "./cli";
import { buildSandboxEnv, type ServerConfig } from "./env";
import { HttpError, errorKind } from "@/engine/errors";
import type { SandboxPaths } from "./sandbox";

/** A login terminal may live at most this long before it is killed. */
export const LOGIN_LIFETIME_MS = 10 * 60_000;
const MAX_BUFFER_CHARS = 200_000;

export interface LoginTerminal {
  provider: SigninProvider;
  key: string;
  /** Everything the terminal printed, oldest first, bounded. */
  buffer: string;
  exited: Promise<number>;
  readonly isExited: boolean;
  write(data: string): void;
  subscribe(listener: (chunk: string) => void): () => void;
  kill(): void;
}

class TerminalImpl implements LoginTerminal {
  readonly provider: SigninProvider;
  readonly key: string;
  buffer = "";
  readonly exited: Promise<number>;
  #pty: IPty;
  #resolveExit!: (code: number) => void;
  #listeners = new Set<(chunk: string) => void>();
  #done = false;
  #timer: NodeJS.Timeout;

  constructor(provider: SigninProvider, key: string, proc: IPty) {
    this.provider = provider;
    this.key = key;
    this.#pty = proc;
    // Executor form: Promise.withResolvers is not in this project's lib types.
    this.exited = new Promise<number>((resolve) => {
      this.#resolveExit = resolve;
    });
    proc.onData((chunk) => {
      this.buffer = (this.buffer + chunk).slice(-MAX_BUFFER_CHARS);
      for (const listener of this.#listeners) listener(chunk);
    });
    proc.onExit(({ exitCode }) => {
      this.#done = true;
      clearTimeout(this.#timer);
      this.#resolveExit(exitCode);
    });
    this.#timer = setTimeout(() => this.kill(), LOGIN_LIFETIME_MS);
    this.#timer.unref();
  }

  get isExited(): boolean {
    return this.#done;
  }

  write(data: string): void {
    if (this.#done) return;
    this.#pty.write(data);
  }

  subscribe(listener: (chunk: string) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  kill(): void {
    if (this.#done) return;
    try {
      this.#pty.kill();
    } catch {
      // Already gone; onExit settles the state.
    }
  }
}

/**
 * Registry key: provider + opaque sandbox id. Never a filesystem path.
 * Pure: no I/O.
 */
export function terminalKey(provider: SigninProvider, sandboxId: string): string {
  return `${provider}:${sandboxId}`;
}

/**
 * The login terminals, one per (provider, sandbox). Exited terminals are
 * retained until the next start replaces them or sign-out removes them.
 */
export class LoginTerminalRegistry {
  #terminals = new Map<string, LoginTerminal>();

  /**
   * The running terminal for `key`, starting one via `start` only when none
   * is running. An exited terminal is replaced by the new start.
   * @throws whatever `start` throws (spawn failure).
   */
  getOrStart(key: string, start: () => LoginTerminal): LoginTerminal {
    const existing = this.#terminals.get(key);
    if (existing && !existing.isExited) return existing;
    const terminal = start();
    this.#terminals.set(key, terminal);
    return terminal;
  }

  /**
   * The terminal for `key` whether running or exited, if one was ever
   * started and not yet replaced or removed. Never starts anything.
   */
  getExisting(key: string): LoginTerminal | undefined {
    return this.#terminals.get(key);
  }

  /** The running terminal for `key`, if any. Never starts anything. */
  getRunning(key: string): LoginTerminal | undefined {
    const terminal = this.#terminals.get(key);
    return terminal && !terminal.isExited ? terminal : undefined;
  }

  /** Retain `terminal` under its own key (used when a start creates one). */
  retain(terminal: LoginTerminal): void {
    this.#terminals.set(terminal.key, terminal);
  }

  /** Kill and forget the terminal for `key` (sign-out, cleanup). */
  kill(key: string): void {
    const terminal = this.#terminals.get(key);
    if (!terminal) return;
    this.#terminals.delete(key);
    terminal.kill();
  }
}

const registry: LoginTerminalRegistry = (() => {
  const global = globalThis as typeof globalThis & { __ideatorLoginTerminals?: LoginTerminalRegistry };
  global.__ideatorLoginTerminals ??= new LoginTerminalRegistry();
  return global.__ideatorLoginTerminals;
})();

/** The process-wide login terminal registry. */
export const loginTerminals: LoginTerminalRegistry = registry;

/**
 * Get the running login terminal for this user, starting the CLI login command
 * in a pty when none is running (an exited retained terminal is replaced).
 * @throws HttpError provider when the CLI cannot be started.
 */
export function getOrStartLoginTerminal(
  cli: SigninCli,
  sandboxId: string,
  paths: SandboxPaths,
  cfg: ServerConfig,
): LoginTerminal {
  return registry.getOrStart(terminalKey(cli.provider, sandboxId), () => {
    let proc: IPty;
    try {
      const childEnv = buildSandboxEnv(cli.provider, paths);
      proc = pty.spawn(resolveBin(cli.bin(cfg), childEnv.PATH), [...cli.loginArgs], {
        name: "xterm-256color",
        cols: 100,
        rows: 30,
        cwd: paths.work,
        env: childEnv,
      });
    } catch (err) {
      console.error(`[ideator] login terminal spawn failed provider=${cli.provider} error=${errorKind(err)}`);
      throw new HttpError("provider", "The sign-in command could not be started on this server.");
    }
    return new TerminalImpl(cli.provider, terminalKey(cli.provider, sandboxId), proc);
  });
}

/**
 * The retained login terminal for this user — running or exited — if one was
 * started. Never starts one: attaching to a stream must not spawn a login.
 */
export function getRetainedLoginTerminal(
  provider: SigninProvider,
  sandboxId: string,
): LoginTerminal | undefined {
  return registry.getExisting(terminalKey(provider, sandboxId));
}

/** The running login terminal for this user, if any. Never starts one. */
export function getLoginTerminal(provider: SigninProvider, sandboxId: string): LoginTerminal | undefined {
  return registry.getRunning(terminalKey(provider, sandboxId));
}

/** Kill and forget a user's login terminal (sign-out, cleanup). */
export function killLoginTerminal(provider: SigninProvider, sandboxId: string): void {
  registry.kill(terminalKey(provider, sandboxId));
}
