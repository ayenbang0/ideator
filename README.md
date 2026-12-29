# Ideator

Ideator questions you with the methods of *How Great Ideas Happen* — one
question at a time, through surveying, gridding, digging and sifting —
until **you** reach your own great idea, then exports the idea and the
whole brainstorm as a PDF. The agent asks and clarifies, and may offer short
suggested answers you can take, edit or ignore; it never supplies your idea.

Use it in the browser at **[aydenyang.com/ideator](https://aydenyang.com/ideator)**
with your own API key (see Providers for the list). There is no account:
your browser talks to the provider (OpenCode alone goes through our relay),
and the
brainstorm is saved in that browser only.

To use your **Claude Code** or **Antigravity** sign-in instead of an API
key, run Ideator on your own computer, because it has to run that
provider's command-line tool.

## Run it on your machine

You need [Node.js](https://nodejs.org) 22 or newer and
[git](https://git-scm.com). Then:

```bash
git clone https://github.com/ayenbang0/ideator.git
cd ideator
node start.mjs
```

`start.mjs` checks the Node version, installs dependencies (`npm ci`) and
builds the app on first run (or whenever the sources change — a minute or
so), then starts the production server **bound to 127.0.0.1 only**, on the
first free port from 3000 (`PORT` or `--port` to choose). It prints the
address — e.g. `http://127.0.0.1:3000` — and opens your browser. Press
Ctrl+C to stop.

Options: `node start.mjs --no-open` (don't open a browser),
`node start.mjs --port 4317`.

No configuration is needed to start. Paste your own API key in the page
(see Providers), or just use the sign-in providers that `start.mjs`
switches on because their CLI is installed on your machine.

## Providers

- **API keys** — Anthropic, OpenAI, Google Gemini, OpenRouter, OpenCode Go,
  OpenCode Zen, Groq, DeepSeek, Mistral, xAI, Together AI, Fireworks AI,
  Cerebras, Moonshot AI, or any other OpenAI-compatible address (https, or
  http on your own computer). Paste your own key in the browser; it is kept
  in the tab's session storage. It goes straight from your browser to that
  provider, on the website and on a local copy alike, so no Ideator server
  sees it. **Exception: OpenCode** refuses calls from web pages, so its
  replies pass through a relay (`src/relay/opencode.ts`) that forwards only
  to opencode.ai and stores and logs nothing. Model lists are fetched live
  from the provider.
- **Claude Code sign-in** — enabled by `start.mjs` only when the official
  `claude` CLI is already on your `PATH`. Sign-in runs through Claude
  Code's own flow in a terminal on the page, in a per-user sandbox.
  This uses **your** locally installed, unmodified Claude Code CLI under
  **your** Claude account: because you, the owner of this machine, are
  running your own CLI locally, enabling and using it means you accept
  Anthropic's Commercial Terms of Service for this use. `start.mjs`
  prints this notice when it enables the provider.
- **Antigravity sign-in** — same arrangement with the official `agy` CLI
  when it is on your `PATH`, under your Google account and terms. Unlike
  Claude Code, `agy` keeps its sign-in in your computer's credential store,
  which the sandbox cannot isolate: the page uses the account `agy` is
  already signed in to, and signing in or out here changes it for `agy`
  everywhere on this computer.
- **Scripted** — a deterministic test model, only with
  `IDEATOR_SCRIPTED_MODEL=1`. Tests only; never enable it otherwise.

Deliberately left out (the providers require application or forbid it):
ChatGPT/Codex subscription sign-in for remotely hosted apps, and sign-in
reusing another app's OAuth client. The page lists these with source links.

## Local-only by design

`start.mjs` runs the server in *local mode* (`IDEATOR_LOCAL=1`):

- it binds to `127.0.0.1` only — nothing answers on your network;
- in local mode the server rejects any request whose `Host` is not
  `localhost`, `127.0.0.1` or `[::1]` — for pages and API routes alike.
  That is the DNS-rebinding guard: a web page whose name resolves to
  127.0.0.1 cannot drive your local copy, which the same-origin check
  alone could not stop (rebinding makes the foreign page look
  same-origin). Mutating routes still enforce the `Origin` check too;
- request bodies are size-capped; provider errors are mapped to safe
  messages that never echo keys or headers;
- sign-in sandbox ids are 256 random bits in an
  `HttpOnly; SameSite=Strict; Secure (production)` cookie, directory
  names are their SHA-256 (no path comes from user input), and CLI
  children get an allow-listed environment — the server's own keys and
  tokens never reach them. Headless calls disable tools/MCP/settings/
  slash commands/session persistence, run in an empty directory, and
  time out at 180 s. The login terminal runs only the CLI's login
  command, never a shell. Credentials are written only by the CLI; the
  server never reads them. Sign-out runs the CLI logout and deletes the
  directory.
- sandboxes live under `<os-tmp>/ideator-sandboxes` (override with
  `IDEATOR_SANDBOX_ROOT`) and **contain CLI credentials — protect them.**

## Configuration

All server configuration is environment variables (see `.env.example`).
There are **no provider API keys on the server**: each user pastes their
own key in the browser, and it never reaches the server.

| Variable | Default | Meaning |
|---|---|---|
| `IDEATOR_LOCAL` | `0` (`1` under `start.mjs`) | Reject non-localhost `Host` headers (DNS-rebinding guard). |
| `IDEATOR_ENABLE_CLAUDE_CODE` | unset (`1` under `start.mjs` when `claude` is on PATH) | Enable Claude Code sign-in. Enabling asserts acceptance of Anthropic's Commercial Terms (see Providers). |
| `IDEATOR_ENABLE_ANTIGRAVITY` | unset (`1` under `start.mjs` when `agy` is on PATH) | Enable Antigravity sign-in. |
| `IDEATOR_SCRIPTED_MODEL` | `0` | Enable the deterministic `scripted` test model. Tests only. |
| `IDEATOR_SANDBOX_ROOT` | `<os-tmp>/ideator-sandboxes` | Per-user sign-in sandbox directories. **They contain CLI credentials — protect them.** |
| `IDEATOR_SANDBOX_TTL_HOURS` | `12` | Delete idle sandboxes after this many hours. |
| `IDEATOR_MAX_SANDBOXES` | `25` | Cap on simultaneous sandboxes. |
| `IDEATOR_CLAUDE_BIN` / `IDEATOR_AGY_BIN` | `claude` / `agy` | CLI executables (operator-set). |
| `PORT` | `3000` | Preferred port (`start.mjs` scans upward from it for a free one). |

## Development

```bash
npm install
cp .env.example .env.local   # adjust providers below
npm run dev                  # http://localhost:3000
```

Tests:

```bash
npm test            # vitest (engine + server)
npx vitest run src/server/local-host.test.ts   # local-mode Host guard only
npm run test:e2e    # Playwright
```

## Website (aydenyang.com/ideator)

Maintainer only. `npm run build:site` builds with `NEXT_PUBLIC_SITE=1`
and `NEXT_PUBLIC_BASE_PATH=/ideator`, then stages the app as static files
(prerendered HTML, client assets and `public/`) in `site/ideator/` — no
server routes, so only the API-key providers are offered there.
`wrangler.jsonc` in this repo defines the separate `ideator-site` Worker
(assets from `./site`, plus `worker/index.ts` for the OpenCode relay; keep
its request logging off, since keys pass through) with routes `aydenyang.com/ideator` and
`aydenyang.com/ideator/*` on the `aydenyang.com` zone. A route on the
apex hostname takes precedence over the apex Custom Domain Worker, so
`/ideator` reaches this site while the rest of aydenyang.com keeps
serving its existing site.

Deploy (from this repo root, after `npm run build:site`):

```bash
npx wrangler deploy
```
