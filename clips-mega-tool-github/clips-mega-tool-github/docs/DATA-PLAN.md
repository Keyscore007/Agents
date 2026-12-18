# Data Plan

## Context provenance
- Original: clips mega tool, research/watch reels, clip, auto-post YouTube+Instagram, agents/roles/brains/managers/task memory, free, reference reel https://www.instagram.com/reel/DgztzocP66s/?knvt=ZzBkeXRudndnZXVv
- Free-only: Gemini + other free model APIs, user keys in settings, GitHub+Vercel free hosting, free DB, model router by task, quota/fallback, honest limits.
- Expansion (exact): general auto-agentic system for any task; autonomous code->test->improve loop until required result, Claude-level coding using free models molded via prompts; clips pipeline is one workflow inside it.

## Architecture
- Manager brain decomposes any mission into steps assigned to specialist agents (role brains + central/team brains + shared memory); steps execute via free-model router; reviewer verdict gate.
- Code loop: coder agent (strict molded prompt: small chunks, plan, self-review checklist) writes JS + tests; tests run for real in a sandboxed iframe harness (assert helpers, timeout); failures feed exact errors back for fix iterations (bounded max, user-chosen); diff summary per iteration, test logs, reviewer agent approves only if tests pass + acceptance met. UI states honestly: scaffolding gets free models closer to Claude-level, cannot guarantee it.
- Router tasks: research/clip/manager/general/code. Providers Gemini (~500/day Flash-Lite free), Groq (~1,000/day), OpenRouter free (50/day), Muse built-in fallback. Sources checked Dec 2026: https://apifreellm.com/en/providers/google https://www.aimastery.page/guides/free-llm-apis-free-tier-limits https://humanrank.ai/best/free-llm-apis/
- Keys server-side only, masked in UI, never hardcoded/exported.
- Clips workflow retained: live web research (ctx.tool.web_search verified), clip plans, manager check, posting queue + Ask Nix + copy pack; Instagram not connected yet (parent conversation) so no fake auto-post claims.
- Autopilot research cron every 6h respecting toggle; export JSON + GitHub/Vercel free path in Free Stack tab.
- Neural UI edit: dark brain-network hero (central brain + team/agent nodes, glowing links); hover/tap tooltip + click dashboard from real state (tasks, mission steps, memory log, providers/quota); pulses replay latest real memory-log transfers + mission step hand-offs + live busy state; state polls every 4s for real-time updates. No new external source.
- BrainEvent upgrade (Claude partner plan relayed by Kittu): brain_events table (monotonic seq) is single source for pulses/tooltips/feed/dashboards; every message/memory/model-call/approval emits one event (existing memory log backfilled once); client reducer replay-safe + gap->resync refetch; pulse cap 4/link with +N suppressed badge; deterministic radial layout (client/src/brain/*, bun tests); hover tooltip from in-memory state with as-of + seq; click drawer URL sync ?node=; link hover shows last edge messages; tab-hidden drops pulses; reduced-motion = link highlight; idle = no motion; demo simulator carries persistent SIMULATED badge and never saves. In-app "How to open" help added.
