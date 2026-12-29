---
name: ideator-deploy
description: Use when building, testing or deploying the Ideator website (aydenyang.com/ideator), its OpenCode relay, or the sign-in terminal.
---

# Ideator: deploy and test

## Ship the website

`wrangler deploy` uploads whatever is in `site/`; it does not build. From the repo root:

```bash
npm run build:site && npx wrangler deploy
curl -sL -o /dev/null -w '%{http_code}\n' https://aydenyang.com/ideator
```

After changing the engine or prompt, also ask a few questions on the live site with a real model
(`opencode-go`, key in `.env.local`): the scripted model hides real-model failures.

## Test the built website locally

```bash
npx wrangler dev --port 8799 --local-upstream localhost:8799 --show-interactive-dev-session=false
```

Without `--local-upstream` the Worker sees the production host and the relay rejects the page's `Origin`.
Port 3000 may be the user's own clone at `~/ideator`: leave it running and use another port.

## OpenCode relay

`src/relay/opencode.ts` is the only server code on the website (`worker/index.ts`), mirrored for local runs by
`src/app/relay/opencode/[...path]/route.ts`. It needs `run_worker_first` in `wrangler.jsonc`.
A personal test key is in `.env.local` as `OPENCODE_API_KEY` (ignored by git).

## Claude Code sign-in

The CLI hides a typed code inside the terminal, so `SigninTerminal.tsx` has a separate visible field. Keep it.
Sign-in providers exist only on a local run, never on the website.
