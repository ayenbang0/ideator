#!/usr/bin/env node
/**
 * One-command local start: `node start.mjs` (Node 22+, Windows/macOS/Linux).
 *
 * Checks the Node version, installs dependencies with `npm ci` when they
 * are missing, builds when the build is missing or older than the sources,
 * then starts the production server bound to 127.0.0.1 only, on a free
 * port (default 3000, scanning upward), with local mode on
 * (`IDEATOR_LOCAL=1`: non-localhost Host headers are rejected). Claude
 * Code / Antigravity sign-in is enabled only when the matching official
 * CLI (`claude` / `agy`) is found on PATH and the operator has not
 * already set the enable flag. Prints the URL and opens the browser
 * unless `--no-open` is given. Flags: `--port <n>`, `--no-open`, `--help`.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const IS_WINDOWS = process.platform === "win32";

/** Print an error and exit. @throws never (exits the process). */
function fail(message, code = 1) {
  console.error(`\n[start.mjs] ${message}\n`);
  process.exit(code);
}

/** Parse argv into { noOpen, port, help }. @throws via fail() on bad flags. */
function parseArgs(argv) {
  const args = { noOpen: false, port: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--no-open") args.noOpen = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else if (arg === "--port" || arg === "-p") {
      const value = argv[++i];
      if (!validPort(value)) fail(`--port needs a number, got: ${value ?? "(nothing)"}`, 2);
      args.port = Number(value);
    } else if (arg.startsWith("--port=")) {
      const value = arg.slice("--port=".length);
      if (!validPort(value)) fail(`--port needs a number, got: ${value}`, 2);
      args.port = Number(value);
    } else {
      fail(`Unknown option: ${arg}\nUsage: node start.mjs [--port <n>] [--no-open]`, 2);
    }
  }
  return args;
}

function validPort(value) {
  if (value === undefined || !/^\d+$/.test(value)) return false;
  const n = Number(value);
  return n >= 1 && n <= 65535;
}

/** Node >= 22 is required (package.json engines); fail with install guidance. */
function checkNodeVersion() {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isInteger(major) || major < 22) {
    fail(
      `Node ${process.versions.node} is too old — Ideator needs Node 22 or newer.\n` +
        `Install it from https://nodejs.org (or with nvm/f volta/winget/brew on your system), then run this again.`,
    );
  }
}

/**
 * How to invoke npm cross-platform. npm is a `.cmd` shim on Windows:
 * Node refuses to spawn those directly, and `shell: true` prints a
 * deprecation warning, so go through `cmd.exe /c` there. Our npm
 * arguments never contain spaces or shell metacharacters.
 */
function npmInvocation(args) {
  return IS_WINDOWS ? ["cmd.exe", ["/c", "npm.cmd", ...args]] : ["npm", args];
}

/** Run npm with inherited stdio; fail loudly on any non-zero exit. */
function runNpm(args, env) {
  const [command, commandArgs] = npmInvocation(args);
  const result = spawnSync(command, commandArgs, { cwd: ROOT, env, stdio: "inherit" });
  if (result.error) fail(`Could not run \`npm ${args.join(" ")}\`: ${result.error.message}`);
  if (result.status !== 0) {
    fail(`\`npm ${args.join(" ")}\` failed (exit ${result.status ?? "signal"}). Fix the error above and run \`node start.mjs\` again.`);
  }
}

/** Newest mtime under src/ plus the build-relevant root config files. */
function newestSourceMtime() {
  let newest = 0;
  const consider = (path) => {
    try {
      newest = Math.max(newest, statSync(path).mtimeMs);
    } catch {
      /* absent file: nothing to consider */
    }
  };
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else consider(path);
    }
  };
  walk(join(ROOT, "src"));
  for (const name of ["next.config.ts", "package.json", "postcss.config.mjs", "tsconfig.json"]) {
    consider(join(ROOT, name));
  }
  return newest;
}

/** True when there is no build, or a source changed after the build. */
function needsBuild() {
  const buildId = join(ROOT, ".next", "BUILD_ID");
  if (!existsSync(buildId)) return true;
  return newestSourceMtime() > statSync(buildId).mtimeMs;
}

/** First port >= preferred that 127.0.0.1 can bind (probe, then reuse). */
function portIsFree(port) {
  return new Promise((resolvePromise) => {
    const probe = createServer();
    probe.once("error", (err) => resolvePromise(err.code === "EADDRINUSE" ? false : Promise.reject(err)));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolvePromise(true)));
  });
}

/**
 * Locate an executable the way a shell would: a path containing a
 * separator is checked directly; otherwise PATH entries are probed,
 * with PATHEXT extensions on Windows.
 */
function findOnPath(name) {
  const extensions = IS_WINDOWS
    ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
    : [""];
  const candidates = [];
  if (name.includes("/") || name.includes("\\")) {
    candidates.push(name, ...extensions.map((ext) => name + ext.toLowerCase()));
  } else {
    for (const dir of (process.env.PATH ?? "").split(IS_WINDOWS ? ";" : ":").filter(Boolean)) {
      const clean = dir.replace(/^"|"$/g, "");
      candidates.push(join(clean, name), ...extensions.map((ext) => join(clean, name + ext.toLowerCase())), ...extensions.map((ext) => join(clean, name + ext)));
    }
  }
  return candidates.some((path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  });
}

/** Best-effort browser open; warn, never fail the start over it. */
function openBrowser(url) {
  const [command, args] = IS_WINDOWS
    ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin"
      ? ["open", [url]]
      : ["xdg-open", [url]];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.on("error", () => console.error(`[start.mjs] Could not open a browser automatically — open ${url} yourself.`));
    child.unref();
  } catch {
    console.error(`[start.mjs] Could not open a browser automatically — open ${url} yourself.`);
  }
}

/** Poll the URL until the server answers; fail if the child dies first. */
async function waitUntilReady(url, child) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) fail("The server exited during startup — see the error above.");
    try {
      await fetch(url, { signal: AbortSignal.timeout(2000) });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  fail(`The server did not answer at ${url} within 60 seconds. Check the output above.`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Usage: node start.mjs [--port <n>] [--no-open]\nStarts Ideator locally on 127.0.0.1 (default port 3000, first free port from there).");
    return;
  }
  checkNodeVersion();

  // The local app build/server must never inherit site-build variables.
  const baseEnv = { ...process.env };
  delete baseEnv.NEXT_PUBLIC_SITE;
  delete baseEnv.NEXT_PUBLIC_BASE_PATH;

  if (!existsSync(join(ROOT, "node_modules", "next"))) {
    console.log("[start.mjs] Dependencies not found — installing with npm ci (first run only)…");
    if (existsSync(join(ROOT, "package-lock.json"))) runNpm(["ci"], baseEnv);
    else runNpm(["install"], baseEnv);
    console.log("[start.mjs] Dependencies installed.");
  }

  if (needsBuild()) {
    console.log("[start.mjs] Building Ideator (first run, or sources changed) — this can take a minute…");
    runNpm(["run", "build"], { ...baseEnv, NODE_ENV: "production" });
    console.log("[start.mjs] Build done.");
  }

  const serverEnv = { ...baseEnv, IDEATOR_LOCAL: "1", HOSTNAME: "127.0.0.1" };
  const claudeBin = baseEnv.IDEATOR_CLAUDE_BIN?.trim() ? baseEnv.IDEATOR_CLAUDE_BIN : "claude";
  const agyBin = baseEnv.IDEATOR_AGY_BIN?.trim() ? baseEnv.IDEATOR_AGY_BIN : "agy";

  if (serverEnv.IDEATOR_ENABLE_CLAUDE_CODE === undefined && findOnPath(claudeBin)) {
    serverEnv.IDEATOR_ENABLE_CLAUDE_CODE = "1";
    console.log(
      "[start.mjs] Claude Code sign-in enabled: the official `claude` CLI was found on this computer.\n" +
        "  It runs locally, unmodified, under YOUR Claude account. By using it you — the owner of this\n" +
        "  machine, running your own CLI locally — accept Anthropic's Commercial Terms of Service.",
    );
  } else if (serverEnv.IDEATOR_ENABLE_CLAUDE_CODE === "1" && !findOnPath(claudeBin)) {
    console.log(`[start.mjs] Warning: IDEATOR_ENABLE_CLAUDE_CODE=1 but \`${claudeBin}\` was not found on PATH — Claude Code sign-in will fail until it is installed.`);
  }
  if (serverEnv.IDEATOR_ENABLE_ANTIGRAVITY === undefined && findOnPath(agyBin)) {
    serverEnv.IDEATOR_ENABLE_ANTIGRAVITY = "1";
    console.log(
      "[start.mjs] Antigravity sign-in enabled: the official `agy` CLI was found on this computer.\n" +
        "  It runs locally, unmodified, under YOUR Google account and Google's terms for that CLI.",
    );
  } else if (serverEnv.IDEATOR_ENABLE_ANTIGRAVITY === "1" && !findOnPath(agyBin)) {
    console.log(`[start.mjs] Warning: IDEATOR_ENABLE_ANTIGRAVITY=1 but \`${agyBin}\` was not found on PATH — Antigravity sign-in will fail until it is installed.`);
  }

  const preferred = args.port ?? (validPort(baseEnv.PORT) ? Number(baseEnv.PORT) : 3000);
  let port = preferred;
  while (!(await portIsFree(port))) {
    port += 1;
    if (port > preferred + 100 || port > 65535) fail(`No free port found at or above ${preferred} on 127.0.0.1.`);
  }
  if (port !== preferred) console.log(`[start.mjs] Port ${preferred} is in use — using ${port} instead.`);

  const url = `http://127.0.0.1:${port}`;
  console.log(`\n[start.mjs] Starting Ideator at ${url}`);
  console.log("[start.mjs] It binds to this computer only (127.0.0.1) and rejects requests addressed to any other name.");
  console.log("[start.mjs] Paste your own API key in the page, or sign in with Claude Code / Antigravity if enabled above.");
  console.log("[start.mjs] Press Ctrl+C to stop.\n");

  const [npmCmd, npmArgs] = npmInvocation(["start", "--", "-H", "127.0.0.1", "-p", String(port)]);
  const child = spawn(npmCmd, npmArgs, {
    cwd: ROOT,
    env: { ...serverEnv, PORT: String(port), NODE_ENV: "production" },
    stdio: "inherit",
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (child.exitCode === null) child.kill(signal);
    });
  }
  const exited = new Promise((resolvePromise) => {
    child.once("error", (err) => resolvePromise({ code: 1, error: err }));
    child.once("exit", (code, signal) => resolvePromise({ code, signal }));
  });

  await waitUntilReady(url + "/", child);
  console.log(`\n[start.mjs] Ready: ${url}\n`);
  if (!args.noOpen) openBrowser(url);

  const { code, signal, error } = await exited;
  if (error) fail(`Could not start the server: ${error.message}`);
  process.exit(signal ? 1 : (code ?? 1));
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
