#!/usr/bin/env node
/**
 * Static-site build for https://aydenyang.com/ideator/ (`npm run build:site`).
 *
 * Builds with NEXT_PUBLIC_SITE=1 and NEXT_PUBLIC_BASE_PATH=/ideator (set
 * here, in-process, so the command is cross-platform — no inline
 * `VAR=value` shell syntax), then stages `site/ideator/` — the directory
 * `wrangler.jsonc` serves for the `/ideator` route — as static files: the
 * prerendered HTML of `/`, the Next client assets, and `public/`. The page
 * calls API-key providers from the browser. Server routes are never staged
 * (the build uses a normal app build, not `output: "export"`, which the
 * force-dynamic API routes reject); the one the website needs, the OpenCode
 * relay, is served there by `worker/index.ts`.
 * Fails loudly if the staged HTML or CSS references a missing asset.
 * Deploy with `npx wrangler deploy` (see README).
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const isWindows = process.platform === "win32";

/** Run `npm run build` with the site environment; exit with its status on failure. */
function build() {
  const env = {
    ...process.env,
    NEXT_PUBLIC_SITE: "1",
    NEXT_PUBLIC_BASE_PATH: "/ideator",
    NODE_ENV: "production",
  };
  // npm is a `.cmd` shim on Windows; go through `cmd.exe /c` (Node refuses
  // to spawn .cmd directly, and shell:true prints a deprecation warning).
  const [command, args] = isWindows ? ["cmd.exe", ["/c", "npm.cmd", "run", "build"]] : ["npm", ["run", "build"]];
  const result = spawnSync(command, args, { cwd: ROOT, env, stdio: "inherit" });
  if (result.error) throw new Error(`Could not run the build: ${result.error.message}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/**
 * Stage the static app: prerendered HTML, client assets and public files.
 * @throws if that HTML or any asset it or the CSS references is missing.
 */
function stage() {
  const pageHtml = join(ROOT, ".next", "server", "app", "index.html");
  if (!existsSync(pageHtml)) {
    throw new Error(`Prerendered page not found at ${pageHtml} — did the build prerender "/"?`);
  }
  const siteDir = join(ROOT, "site");
  const dest = join(siteDir, "ideator");
  rmSync(siteDir, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  cpSync(pageHtml, join(dest, "index.html"));
  cpSync(join(ROOT, ".next", "static"), join(dest, "_next", "static"), { recursive: true });
  // Favicon, textures, and the fonts the PDF export fetches.
  cpSync(join(ROOT, "public"), dest, { recursive: true });

  // Every /ideator/... URL the HTML and CSS reference must resolve in the
  // staged tree (that is what an /ideator request maps to in ./site).
  const css = join(dest, "_next", "static", "chunks");
  const sources = [
    join(dest, "index.html"),
    ...readdirSync(css).filter((name) => name.endsWith(".css")).map((name) => join(css, name)),
  ];
  const refs = new Set(
    sources.flatMap((source) =>
      [...readFileSync(source, "utf8").matchAll(/\/ideator\/[^\s"'<>()\\]+\.\w+/g)].map((m) => m[0].split(/[?#]/)[0]),
    ),
  );
  const missing = [...refs].filter((ref) => !existsSync(join(siteDir, "." + ref)));
  if (missing.length > 0) {
    throw new Error(`Staged site is missing referenced assets:\n${missing.join("\n")}`);
  }
  if (existsSync(join(dest, "api"))) {
    throw new Error("Staged site unexpectedly contains api/ — server routes must not ship.");
  }
}

try {
  console.log("[build:site] Building the static app for /ideator…");
  build();
  stage();
  console.log("[build:site] Staged site/ideator/ (static app, no server routes).");
  console.log("[build:site] Deploy (maintainer, from this repo root):  npx wrangler deploy");
} catch (err) {
  console.error(`\n[build:site] ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
