# Clips Mega Tool

A general auto-agentic system with a clips pipeline inside it.

- **Manager brain** breaks any mission into steps for specialist agent teams
  (research, watcher, clipper, poster, coder, tester, reviewer). Every agent
  has an editable role brain; teams share task memory.
- **Clips pipeline:** trend research, clip plans with an approval gate,
  YouTube/Instagram accounts and a posting queue.
- **Code Loop:** code -> sandboxed tests -> fix from real errors -> retest ->
  reviewer verdict, repeated until the acceptance criteria pass.
- **Free models only:** Gemini / Groq / OpenRouter free tiers behind a model
  router with quota tracking and fallback. Add your own free keys in the app's
  Free Stack tab. Keys are stored server-side, never in this repo.
- **Neural brain UI:** dark brain-network dashboard. Central manager node,
  agent nodes, glowing links. Hover a node or link for real data, click a node
  for its tasks/progress/dashboard. Pulses travel only when real info
  transfers between agents.

## BrainEvent stream (latest update)

Every message, memory write, model call and approval emits one typed
`BrainEvent` into the `brain_events` table (monotonic `seq`). Pulses,
tooltips, the activity feed and node dashboards all derive from that single
stream — nothing is timer-driven, and idle means no motion.

- `client/src/brain/types.ts` — BrainEvent / NodeState / LinkState contracts
- `client/src/brain/reducer.ts` — pure, replay-safe event reducer (gap -> resync)
- `client/src/brain/layout.ts` — deterministic radial layout
- `client/src/brain/pulseEngine.ts` — pulse spawn, cap 4 per link, `+N` suppressed badge
- `client/src/brain/brain.test.ts` — tests for all of the above
- `drizzle/0005_brain_events_stream.sql` — the event-stream table

Run the brain tests with: `bun test client/src/brain/brain.test.ts`

## Project layout

```
client/src/App.tsx          main dashboard (missions, clips, queue, Free Stack)
client/src/NeuralBrain.tsx  neural-brain network UI
client/src/brain/           event-stream core (types, reducer, layout, pulses, tests)
server/src/actions.ts       all server actions (agents, missions, code loop, router)
server/src/schema.ts        database schema (Drizzle)
drizzle/                    SQL migrations 0001-0005
docs/DATA-PLAN.md           design notes and decisions
```

## Step 1 — Put it on GitHub

1. Go to github.com and log in.
2. Click the **+** button (top right) -> **New repository**.
3. Name: `clips-mega-tool`. Choose **Public** (or Private). Click **Create repository**.
4. On the new repo page, click **uploading an existing file**.
5. Unzip `clips-mega-tool-github.zip` on your PC, then drag **all the files
   and folders inside it** (not the zip itself) into the upload box.
6. Click **Commit changes**. Done — the code now lives on GitHub.
7. Send Nix the repo link. From then on we work directly on GitHub.

Never put API keys or passwords in the repo. `.env.example` shows the
variable names only; real keys go in Vercel settings or the app's Free Stack tab.

## Step 2 — Deploy on Vercel (free)

Honest note first: this code currently runs as a Muse Space (its server
actions and database are provided by that runtime). Putting it on GitHub is
step one and works today. Running it on Vercel needs a small port: the server
actions become API routes and the database moves to a free hosted database
(e.g. Turso or Neon free tier). Nix will do that port with you once the repo
exists — do not expect the raw upload to deploy as-is.

Once the port is in the repo:

1. Go to vercel.com, log in with GitHub.
2. **Add New -> Project**, pick the `clips-mega-tool` repo, click **Import**.
3. In **Environment Variables**, add your free keys from `.env.example`
   (GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY) — paste values there,
   never in chat or in the repo.
4. Click **Deploy**. Vercel gives you a public link to test.

## Free-tier honesty

Free models have daily limits; the router rotates providers and queues work
when quotas run out. Instagram/YouTube posting follows platform rules and
needs your accounts connected — there is no fake auto-posting. Molded free
models get closer to Claude-level coding through the manager/coder/tester/
reviewer loop, but equality is not guaranteed.
