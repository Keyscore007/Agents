# Clips Mega Tool — GitHub + Vercel (100% free)

Auto-agentic system: manager brain, specialist agent teams with editable
brains + shared memory, clips pipeline with manager approval gate, autonomous
code → test → fix loop, neural-brain UI with real info-transfer pulses.
Free models only (Gemini / Groq / OpenRouter free tiers).

This is the **standalone Vercel port**. Zero build step, zero npm
dependencies: static dashboard at `/` + serverless API routes in `api/`.

## Why the first deploy showed "This page doesn't exist"

The old export was the Muse Space source (no root `index.html`, files nested
in a folder), so Vercel had nothing to serve at `/`. This export fixes that:
`index.html` sits at the repo root.

## Exact upload steps (Kittu, do exactly this)

1. Download `clips-mega-tool-github.zip` and **unzip it on your PC**.
2. Open GitHub repo **Keyscore007/Agents**.
3. **Delete** the old `clips-mega-tool-github.zip` file and the nested
   `clips-mega-tool-github/` folder (open each → trash icon → Commit).
4. Open the unzipped folder on PC → **Ctrl+A** (select ALL files inside:
   `index.html`, `app.js`, `styles.css`, `api/`, `vercel.json`,
   `package.json`, `README.md`, `.env.example`, `.gitignore`).
5. GitHub → **Add file → Upload files** → drag the selected files in →
   **Commit changes**. Files must sit at the repo **root** — no folder
   around them. `index.html` visible on the repo home page = correct.
6. Vercel redeploys automatically on commit. In Vercel project settings:
   **Root Directory = empty (./)**, Framework Preset = **Other**.
   `vercel.json` already sets the rest.
7. Open your Vercel URL → dashboard at `/`. Bookmark it. 🎉

## Turn on the AI (free, 2 minutes)

Dashboard, brains, tasks, clips, queue work immediately with no keys.
AI buttons (research, clip plan, manager check, missions, code loop) need
one free key:

1. Get a free Gemini key: https://aistudio.google.com/apikey
   (Create API key, no card).
2. Vercel → your project → **Settings → Environment Variables** →
   add `GEMINI_API_KEY` = your key.
3. **Deployments → ⋯ → Redeploy**.

Optional extra free brains (router falls back automatically):
`GROQ_API_KEY` (https://console.groq.com/keys),
`OPENROUTER_API_KEY` (https://openrouter.ai/keys).
See `.env.example` for every variable. **Never commit keys to GitHub.**

## Storage: browser-only vs shared database

- **Default (no setup):** data saves in your browser's localStorage.
  The dashboard banner says so honestly. Clearing browser data erases it;
  use Export JSON in the Post/Free Stack tab for backups.
- **Shared across devices (free):** create a free Redis at
  https://upstash.com → copy REST URL + token → add
  `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` in Vercel env vars
  (optional `APP_PASSWORD` to protect it) → Redeploy. Banner turns green.

## What works standalone vs what needs keys/accounts

| Feature | Standalone |
|---|---|
| Neural brain UI, hover/click dashboards, pulses | ✅ works, real events |
| Teams, agents, brains, tasks, memory | ✅ works |
| Clips pipeline, queue, accounts, export/import | ✅ works |
| Research / clip plan / manager / missions / code loop | 🔑 needs 1 free AI key |
| Research freshness | ⚠️ AI ideas from model knowledge, labelled "verify" (no live search key in this port; Muse version has live web search) |
| Auto-posting to Instagram/YouTube | ❌ needs platform APIs + your authorization; use Copy Pack + mark Posted (Muse version can Ask Nix to Post) |
| Autopilot every 6h | ⚠️ add Vercel Cron (Hobby limits) or a GitHub Actions schedule hitting your site; toggle is stored but nothing runs while the tab is closed |
| Shared data across devices | 🗄️ free Upstash vars (above) |

## Files

```
index.html      dashboard shell (served at /)
styles.css      dark neural theme
app.js          whole frontend: state, brain UI, workflows, code-loop sandbox
api/ai.js       free-model router (Gemini → Groq → OpenRouter), env keys only
api/state.js    shared state via Upstash Redis REST (optional)
api/health.js   config status for the UI banner (never leaks keys)
vercel.json     Vercel config (no framework, functions, headers)
package.json    build = syntax check only; no dependencies
.env.example    every env var name (no real keys)
```

## Local test (optional)

```bash
npm run build   # syntax-checks all JS
npm run dev     # serves at http://localhost:3000 (API routes need `vercel dev`)
```

For full local API testing install the Vercel CLI and run `vercel dev`
with a `.env.local` copied from `.env.example`.
