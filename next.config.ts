import type { NextConfig } from "next";

/**
 * Two builds from one tree:
 * - App (default): the production server that `start.mjs` runs on the
 *   visitor's own computer at the root path.
 * - Site (`NEXT_PUBLIC_SITE=1`, set by `scripts/build-site.mjs` for
 *   `npm run build:site`): the same build with `basePath: "/ideator"`,
 *   from which the build script stages the app as static files for
 *   aydenyang.com/ideator, where only API-key providers run. It deliberately
 *   does NOT use
 *   `output: "export"`: the API routes are `force-dynamic`, which an
 *   export build rejects outright. `NEXT_PUBLIC_BASE_PATH` (read by
 *   `withBase`) covers files in `public/` the same way `basePath`
 *   covers Next's own assets.
 */
const isSite = process.env.NEXT_PUBLIC_SITE === "1";

/**
 * The build cache is off in both builds: a warm cache shipped a stylesheet
 * from an earlier theme next to the current one, and the old one won.
 * `start.mjs` rebuilds in the same folder after a `git pull`, so it would reach users.
 */
const shared: NextConfig = {
  poweredByHeader: false,
  experimental: { turbopackFileSystemCacheForBuild: false },
};

const config: NextConfig = isSite
  ? { ...shared, basePath: "/ideator", images: { unoptimized: true } }
  : { ...shared, serverExternalPackages: ["node-pty"] };

export default config;
