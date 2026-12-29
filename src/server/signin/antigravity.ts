/**
 * Antigravity as a {@link SigninCli}: the unmodified `agy` binary's sign-in,
 * status, logout, headless `-p` runs (with every tool action denied first),
 * and `agy models` parsing. Runs only inside the caller's sandbox.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { STATUS_TIMEOUT_MS, runCli, type CliRunResult, type SigninCli } from "../cli";
import { buildSandboxEnv, type ServerConfig } from "../env";
import { HttpError, errorKind } from "@/engine/errors";
import type { SandboxPaths } from "../sandbox";

/** Every action class in Antigravity's permission system. */
export const AGY_DENIED_ACTIONS = [
  "command",
  "unsandboxed",
  "read_file",
  "write_file",
  "read_url",
  "execute_url",
  "download_url",
  "mcp",
] as const;

/**
 * Deny every tool action in this sandbox's Antigravity settings. `agy` has no
 * flag that removes its tools, and deny beats ask and allow
 * (https://antigravity.google/docs/cli/permissions), so this is what keeps a
 * headless run to text in, text out on a shared server.
 * Postcondition: the settings file's `permissions` is exactly the deny list;
 * every other setting is kept.
 * @throws Error when an existing settings file is not a JSON object.
 */
export async function writeAgyDenyRules(paths: SandboxPaths): Promise<void> {
  const dir = join(paths.home, ".gemini", "antigravity-cli");
  const file = join(dir, "settings.json");
  const current = await readFile(file, "utf8").catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return "{}";
    throw err;
  });
  const settings: unknown = JSON.parse(current);
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
    throw new Error("Antigravity settings are not a JSON object.");
  }
  const permissions = { allow: [], ask: [], deny: AGY_DENIED_ACTIONS.map((action) => `${action}(*)`) };
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, JSON.stringify({ ...settings, permissions }), { mode: 0o600 });
}

/**
 * Antigravity headless (`agy -p … --output-format json`): one prompt argv
 * entry, slash commands off, plan mode so the CLI asks rather than acts.
 */
export function agyHeadlessArgs(input: { model: string; prompt: string }): readonly string[] {
  return [
    "-p",
    input.prompt,
    "--output-format",
    "json",
    "--disable-slash-commands",
    "--mode",
    "plan",
    "--model",
    input.model,
  ];
}

const TEXT_KEYS = ["response", "result", "text", "output", "content", "answer", "message"] as const;

/** Find the first reply-shaped string in parsed `agy` JSON, depth-first. */
function findText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findText(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    for (const key of TEXT_KEYS) {
      const field = record[key];
      if (typeof field === "string" && field.trim() !== "") return field;
    }
    for (const field of Object.values(record)) {
      const found = findText(field);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * Extract the reply text from `agy -p --output-format json` stdout.
 * The JSON shape is not part of a stable contract, so look for the usual
 * string fields; fall back to the raw text. Callers must only pass stdout
 * from a zero-exit run: an error document is never a reply.
 * @throws HttpError provider when nothing usable comes back.
 */
export function extractAgyText(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) throw new HttpError("provider", "Antigravity returned no reply. Try again.");
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const found = findText(parsed);
    if (found !== undefined && found.trim() !== "") return found;
  } catch {
    // Not JSON: treat stdout itself as the reply.
  }
  return trimmed;
}

/**
 * The reply from one finished `agy` run.
 * @throws HttpError provider on a non-zero exit — an error document on stdout
 *         is never returned as the reply — or on unusable output.
 */
export function agyReplyFromResult(result: CliRunResult): string {
  if (result.code !== 0) {
    console.error(`[ideator] cli failed provider=antigravity code=${result.code}`);
    throw new HttpError("provider", "Antigravity could not complete the request. Try again.");
  }
  return extractAgyText(result.stdout);
}

/**
 * One Antigravity headless turn, with every tool action denied first.
 * @throws Error when the deny rules cannot be written (nothing is spawned).
 * @throws HttpError provider on a non-zero exit, spawn failure, or timeout.
 *         A non-zero exit's stdout is never parsed as a reply.
 */
async function agyRunHeadless(input: {
  paths: SandboxPaths;
  cfg: ServerConfig;
  model: string;
  prompt: string;
  signal?: AbortSignal;
}): Promise<string> {
  await writeAgyDenyRules(input.paths);
  const result = await runCli({
    bin: input.cfg.agyBin,
    args: agyHeadlessArgs({ model: input.model, prompt: input.prompt }),
    env: buildSandboxEnv("antigravity", input.paths),
    cwd: input.paths.work,
    signal: input.signal,
    providerLabel: "Antigravity",
  });
  return agyReplyFromResult(result);
}

/** Ask `agy login --status` whether this sandbox is signed in. Never reads credential files. */
async function agyCheckSignedIn(paths: SandboxPaths, cfg: ServerConfig): Promise<boolean> {
  const result = await runCli({
    bin: cfg.agyBin,
    args: ["login", "--status"],
    env: buildSandboxEnv("antigravity", paths),
    cwd: paths.work,
    timeoutMs: STATUS_TIMEOUT_MS,
    providerLabel: "Antigravity",
  });
  return result.code === 0;
}

/** Run `agy logout`. Best effort: the caller deletes the sandbox anyway. */
async function agyLogout(paths: SandboxPaths, cfg: ServerConfig): Promise<void> {
  try {
    await runCli({
      bin: cfg.agyBin,
      args: ["logout"],
      env: buildSandboxEnv("antigravity", paths),
      cwd: paths.work,
      timeoutMs: STATUS_TIMEOUT_MS,
      providerLabel: "Antigravity",
    });
  } catch (err) {
    console.error(`[ideator] cli logout failed provider=antigravity error=${errorKind(err)}`);
  }
}

/**
 * Parse `agy models` output into model entries. Lines are kept whole as
 * labels; an id is the text before a ` - ` separator or a wide gap, when present.
 */
export function parseAgyModels(stdout: string): { id: string; label: string }[] {
  const models: { id: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*•]\s+/, "");
    if (!line || /^available models:?$/i.test(line)) continue;
    const separator = line.search(/\s+-\s+|\s{2,}/);
    const id = (separator === -1 ? line : line.slice(0, separator)).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label: line });
    if (models.length >= 200) break;
  }
  return models;
}

/** The antigravity {@link SigninCli}. */
export const antigravityCli: SigninCli = {
  provider: "antigravity",
  label: "Antigravity",
  // agy: --no-browser prints the URL/code flow instead of trying to open a
  // browser on the server.
  loginArgs: ["login", "--no-browser"],
  logoutArgs: ["logout"],
  authorizeHosts: ["accounts.google.com"],
  disabledMessage: "Antigravity sign-in is disabled on this server.",
  enabled: (cfg) => cfg.enableAntigravity,
  bin: (cfg) => cfg.agyBin,
  checkSignedIn: agyCheckSignedIn,
  logout: agyLogout,
  runHeadless: (input) =>
    agyRunHeadless({
      paths: input.paths,
      cfg: input.cfg,
      model: input.model,
      prompt: `${input.system}\n\n${input.user}`,
      signal: input.signal,
    }),
  listModels: async (paths, cfg) => {
    if (paths === null) throw new HttpError("unauthorized", "Sign in first.");
    // `agy models` also answers from the local CLI; it needs the sandbox env.
    const result = await runCli({
      bin: cfg.agyBin,
      args: ["models"],
      env: buildSandboxEnv("antigravity", paths),
      cwd: paths.work,
      timeoutMs: STATUS_TIMEOUT_MS,
      providerLabel: "Antigravity",
    });
    if (result.code !== 0) {
      throw new HttpError("provider", "Antigravity could not list its models. Try again.");
    }
    const models = parseAgyModels(result.stdout);
    if (models.length === 0) {
      throw new HttpError("provider", "Antigravity returned no models. Try again.");
    }
    return models;
  },
};
