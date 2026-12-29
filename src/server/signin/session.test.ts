import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { serverConfig } from "../env";
import { LoginTerminalRegistry, terminalKey, type LoginTerminal } from "../pty";
import { ensureSandbox, stopSandboxSweeper } from "../sandbox";
import { signinEventStream } from "./event-stream";
import { attachSignin, type ResolvedSandbox } from "./session";

/** A terminal double with fixed buffer/exited state; records nothing. */
function fakeTerminal(input: {
  provider: ResolvedSandbox["provider"];
  id: string;
  buffer: string;
  isExited: boolean;
}): LoginTerminal {
  return {
    provider: input.provider,
    key: terminalKey(input.provider, input.id),
    buffer: input.buffer,
    exited: Promise.resolve(0),
    isExited: input.isExited,
    write: () => undefined,
    subscribe: () => () => undefined,
    kill: () => undefined,
  };
}

describe("login terminal attachment", () => {
  // If this fails: GET stream spawns a login terminal the user never started
  // (or loses the output of a terminal that already exited).
  it("attaches only to an existing terminal and keeps exited ones until the next start", () => {
    const registry = new LoginTerminalRegistry();
    const id = "a".repeat(64);
    const key = terminalKey("claude-code", id);
    expect(registry.getExisting(key)).toBeUndefined();

    const exited = fakeTerminal({ provider: "claude-code", id, buffer: "done already", isExited: true });
    registry.retain(exited);
    // Retained after exit, but not "running" for input purposes.
    expect(registry.getExisting(key)).toBe(exited);
    expect(registry.getRunning(key)).toBeUndefined();

    // The next start replaces the exited terminal rather than reusing it.
    const fresh = fakeTerminal({ provider: "claude-code", id, buffer: "", isExited: false });
    expect(registry.getOrStart(key, () => fresh)).toBe(fresh);
    expect(registry.getRunning(key)).toBe(fresh);

    registry.kill(key);
    expect(registry.getExisting(key)).toBeUndefined();
  });

  // If this fails: opening the stream for a sandbox with no started terminal
  // spawns the CLI login instead of refusing.
  it("attachSignin refuses when no terminal was started, without spawning one", async () => {
    const root = await mkdtemp(join(tmpdir(), "ideator-attach-"));
    try {
      const cfg = serverConfig({ IDEATOR_SANDBOX_ROOT: root });
      const id = "b".repeat(64);
      const paths = await ensureSandbox(cfg, "claude-code", id);
      const resolved: ResolvedSandbox = { provider: "claude-code", id, paths };
      expect(() => attachSignin(resolved)).toThrow(
        expect.objectContaining({ code: "provider", status: 409 }),
      );
    } finally {
      stopSandboxSweeper();
      await rm(root, { recursive: true, force: true });
    }
  });

  // If this fails: a stream attaching after the CLI exited shows nothing
  // (buffer lost) or never terminates.
  it("an exited terminal's stream replays its buffer then done", async () => {
    const terminal = fakeTerminal({
      provider: "antigravity",
      id: "c".repeat(64),
      buffer: "login prompt",
      isExited: true,
    });
    const req = new Request("http://localhost/api/signin/antigravity/stream");
    const res = signinEventStream(req, terminal, ["accounts.google.com"], async () => true);
    const text = await res.text();
    expect(text).toContain('data: {"chunk":"login prompt"}');
    expect(text).toContain('data: {"done":true,"signedIn":true}');
  });

  // If this fails: the page never learns the sign-in link when the CLI prints it
  // in pieces, or is told it twice and reopens the sign-in page.
  it("announces a running terminal's sign-in link once, when it is complete", async () => {
    let listener: (chunk: string) => void = () => undefined;
    let exit: (code: number) => void = () => undefined;
    const terminal: LoginTerminal = {
      ...fakeTerminal({ provider: "antigravity", id: "d".repeat(64), buffer: "", isExited: false }),
      exited: new Promise((resolve) => {
        exit = resolve;
      }),
      subscribe: (next) => {
        listener = next;
        return () => undefined;
      },
    };
    const req = new Request("http://localhost/api/signin/antigravity/stream");
    const res = signinEventStream(req, terminal, ["accounts.google.com"], async () => true);
    for (const chunk of ["visit https://accounts.goo", "gle.com/o/auth?state=1", "\r\n", "Paste the code\r\n"]) {
      terminal.buffer += chunk;
      listener(chunk);
    }
    exit(0);
    const frames = (await res.text()).split("\n\n").filter((frame) => frame.includes("authorizeUrl"));
    expect(frames).toEqual(['data: {"authorizeUrl":"https://accounts.google.com/o/auth?state=1"}']);
  });
});
