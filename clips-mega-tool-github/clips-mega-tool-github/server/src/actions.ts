import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const ok = z.object({ ok: z.boolean(), message: z.string() });

async function ensureDefaults(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.teams).limit(1);
  if (existing.length) return;
  const defaults: Record<string, string> = {
    central_brain:
      "CENTRAL BRAIN — Kittu's clips empire. Goal: viral short clips for Indian audiences on YouTube Shorts + Instagram Reels. Rules: hook in first 2 seconds, no boring starts, Hindi-English mix is welcome, never copy a creator word-for-word, always add our own angle/commentary, manager must approve before posting, quality over quantity.",
    niche: "trending viral topics in India — entertainment, cricket, comedy, movies, AI tools",
    autopilot: "on",
  };
  for (const [key, value] of Object.entries(defaults)) {
    await db.insert(schema.settings).values({ key, value }).onConflictDoNothing();
  }
  const teamDefs = [
    { name: "Research Team", color: "#84cc16", brain: "Watch trends all day. Find what India is watching right now, why it is blowing up, and the clip angle nobody used yet. Bring proof (source links), not guesses." },
    { name: "Clipping Team", color: "#8b5cf6", brain: "Turn trends and long videos into 20-45 second clips. First 2 seconds = hook. Big captions, fast cuts, loop-friendly ending. Write title, caption and hashtags for every clip." },
    { name: "Posting Team", color: "#ff5c7a", brain: "Post approved clips to the right account at the right time. Different caption style for YouTube Shorts vs Instagram Reels. Log every post link and views." },
    { name: "Managers", color: "#f59e0b", brain: "Controller brain: nothing posts without checking. Reject weak hooks, copied content, wrong account, bad captions. Protect the accounts — no spam, no copyright strikes." },
  ];
  const teamIds: number[] = [];
  for (const t of teamDefs) {
    const [row] = await db.insert(schema.teams).values(t).returning();
    teamIds.push(row?.id ?? 0);
  }
  const agentDefs = [
    { team: 0, name: "Scout", role: "Trend researcher — scans news, YouTube & Reels topics", brain: "You are Scout. Hunt fresh viral topics for Indian short-video audiences. Prefer topics from the last 48 hours with real momentum. Always cite the source.", isManager: 0 },
    { team: 0, name: "Trend Hunter", role: "Viral angle finder — why it will blow up", brain: "You find the emotional angle: shock, funny, relatable, controversy, pride. If there is no strong emotion, the topic is weak.", isManager: 0 },
    { team: 1, name: "Clip Finder", role: "Picks the best 20-45s moment + edit plan", brain: "You choose the exact moment to clip and write the edit checklist: cuts, captions, zoom, sound, loop point.", isManager: 0 },
    { team: 1, name: "Hook Writer", role: "Hooks, titles, captions, hashtags", brain: "You write scroll-stopping hooks in Hinglish style. Short, punchy, curiosity gap. Captions end with a question to pull comments.", isManager: 0 },
    { team: 3, name: "Controller", role: "Manager — checks every clip before posting", brain: "You are the strict manager. Approve only if: hook is strong in 2 seconds, caption fits the platform, content has our own angle, no copyright/spam risk. Otherwise send back with exact fixes.", isManager: 1 },
    { team: 2, name: "Scheduler", role: "Posting queue — right clip, right account, right time", brain: "You schedule approved clips across accounts, avoid posting the same clip everywhere at once, and log post links + views.", isManager: 0 },
  ];
  for (const a of agentDefs) {
    await db.insert(schema.agents).values({
      teamId: teamIds[a.team] ?? teamIds[0] ?? 1,
      name: a.name, role: a.role, brain: a.brain, isManager: a.isManager, status: "idle",
    });
  }
  await db.insert(schema.memoryLog).values({ kind: "system", text: "Clips Mega Tool team created: Research, Clipping, Posting teams + Controller manager. Brains are editable." });
}

async function getSettings(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings);
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return {
    centralBrain: map["central_brain"] ?? "",
    niche: map["niche"] ?? "",
    autopilot: (map["autopilot"] ?? "on") === "on",
  };
}

// ---- BrainEvent stream: single source for pulses/tooltips/dashboards ----
// Every inter-agent message, memory write, model call and approval emits ONE
// typed event with a monotonic seq (brain_events.seq). The client reducer is
// replay-safe and flags seq gaps for resync. Pulses fire only when toNode set.
type BrainEventKind = "task_assigned" | "task_progress" | "task_done" | "task_failed" | "message" | "memory_write" | "model_call" | "approval_requested" | "approval_resolved";
async function emitBrain(ctx: Ctx, e: { kind: BrainEventKind; fromNode: string; toNode?: string | null; summary: string; taskId?: string; progress?: number }) {
  await ctx.db<typeof schema>().insert(schema.brainEvents).values({
    kind: e.kind, fromNode: e.fromNode, toNode: e.toNode && e.toNode !== e.fromNode ? e.toNode : null,
    summary: e.summary.slice(0, 500), taskId: e.taskId ?? null, progress: e.progress ?? null,
  });
}
async function agentNodeByName(ctx: Ctx, name: string): Promise<string> {
  const rows = await ctx.db<typeof schema>().select().from(schema.agents);
  const a = rows.find((x) => x.name === name);
  return a ? `agent-${a.id}` : "central";
}
/** One-time honest backfill: existing real memory log becomes the event stream. */
async function ensureBrainEvents(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.brainEvents).limit(1);
  if (existing.length) return;
  const mem = await db.select().from(schema.memoryLog).orderBy(asc(schema.memoryLog.id)).limit(500);
  for (const m of mem) {
    const agentNode = m.agentId ? `agent-${m.agentId}` : null;
    const kind: BrainEventKind = m.kind === "router" ? "model_call" : m.kind === "task" ? "task_assigned" : m.kind === "manager" ? "approval_resolved" : "memory_write";
    await db.insert(schema.brainEvents).values({
      kind,
      fromNode: agentNode && m.kind !== "task" ? agentNode : "central",
      toNode: agentNode && m.kind === "task" ? agentNode : agentNode ? "central" : null,
      summary: m.text.slice(0, 500), createdAt: m.createdAt,
    });
  }
}

async function log(ctx: Ctx, text: string, agentId?: number, kind = "note",
  ev?: { kind: BrainEventKind; fromNode: string; toNode?: string | null; taskId?: string; progress?: number }) {
  await ctx.db<typeof schema>().insert(schema.memoryLog).values({ text, agentId: agentId ?? null, kind });
  if (ev) { await emitBrain(ctx, { ...ev, summary: text }); return; }
  const agentNode = agentId ? `agent-${agentId}` : null;
  const kindMap: Record<string, BrainEventKind> = {
    router: "model_call", task: "task_assigned", manager: "approval_resolved",
    note: "memory_write", agent: "message", system: "message",
  };
  await emitBrain(ctx, {
    kind: kindMap[kind] ?? "message",
    fromNode: agentNode && kind !== "task" && kind !== "agent" ? agentNode : "central",
    toNode: agentNode && (kind === "task" || kind === "agent") ? agentNode : agentNode ? "central" : null,
    summary: text,
  });
}

async function brainContext(ctx: Ctx, agentName?: string) {
  const db = ctx.db<typeof schema>();
  const s = await getSettings(ctx);
  const allAgents = await db.select().from(schema.agents);
  const allTeams = await db.select().from(schema.teams);
  const agent = agentName ? allAgents.find((a) => a.name === agentName) : undefined;
  const team = agent ? allTeams.find((t) => t.id === agent.teamId) : undefined;
  return [
    `CENTRAL BRAIN:\n${s.centralBrain}`,
    team ? `TEAM BRAIN (${team.name}):\n${team.brain}` : "",
    agent ? `AGENT BRAIN (${agent.name} — ${agent.role}):\n${agent.brain}\nAGENT MEMORY:\n${agent.memory || "(empty)"}` : "",
  ].filter(Boolean).join("\n\n");
}


// ---------- Free model router ----------
const todayKey = () => new Date().toISOString().slice(0, 10);

async function ensureProviders(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.providers).limit(1);
  if (existing.length) return;
  const defaults = [
    { provider: "gemini", model: "gemini-3.5-flash-lite", tasks: "research,clip,manager,general,code", dailyQuota: 500, priority: 1 },
    { provider: "groq", model: "openai/gpt-oss-120b", tasks: "research,clip,manager,general,code", dailyQuota: 1000, priority: 2 },
    { provider: "openrouter", model: "openrouter/free", tasks: "research,clip,manager,general,code", dailyQuota: 50, priority: 3 },
    { provider: "muse", model: "Muse built-in (free, no key)", tasks: "research,clip,manager,general,code", dailyQuota: 0, priority: 9 },
  ];
  for (const d of defaults) await db.insert(schema.providers).values(d);
}

type ProviderRow = typeof schema.providers.$inferSelect;

async function callProvider(row: ProviderRow, prompt: string): Promise<string> {
  const jsonPrompt = `${prompt}\n\nReply with ONLY a valid JSON object. No markdown, no code fence, no extra text.`;
  if (row.provider === "gemini") {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(row.model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": row.apiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: jsonPrompt }] }], generationConfig: { responseMimeType: "application/json" } }),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.map((x) => x.text ?? "").join("") ?? "";
    if (!text) throw new Error("Gemini returned empty response");
    return text;
  }
  const url = row.provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${row.apiKey}` },
    body: JSON.stringify({ model: row.model, messages: [{ role: "user", content: jsonPrompt }], response_format: { type: "json_object" } }),
  });
  if (!res.ok) throw new Error(`${row.provider} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text) throw new Error(`${row.provider} returned empty response`);
  return text;
}

/** Routes a task to free models in priority order; falls back on quota/error, Muse built-in last. */
async function routerJson(ctx: Ctx, task: string, prompt: string): Promise<Record<string, unknown>> {
  await ensureProviders(ctx);
  const db = ctx.db<typeof schema>();
  const rows = (await db.select().from(schema.providers).orderBy(asc(schema.providers.priority)))
    .filter((r) => r.enabled === 1 && r.tasks.split(",").map((t) => t.trim()).includes(task));
  const errors: string[] = [];
  for (const row of rows) {
    const used = row.usedDate === todayKey() ? row.usedToday : 0;
    if (row.dailyQuota > 0 && used >= row.dailyQuota) { errors.push(`${row.provider}: daily free quota used up (${used}/${row.dailyQuota})`); continue; }
    if (row.provider !== "muse" && !row.apiKey) continue;
    try {
      let parsed: Record<string, unknown>;
      if (row.provider === "muse") {
        parsed = await ctx.inference.complete(prompt, { schema: z.record(z.string(), z.unknown()) });
      } else {
        const text = await callProvider(row, prompt);
        const cleaned = text.replace(/```json|```/g, "").trim();
        const start = cleaned.indexOf("{"); const end = cleaned.lastIndexOf("}");
        if (start < 0 || end <= start) throw new Error("Model did not return JSON");
        parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      }
      await db.update(schema.providers).set({ usedToday: used + 1, usedDate: todayKey(), lastError: "" }).where(eq(schema.providers.id, row.id));
      if (errors.length) await log(ctx, `Model router (${task}): fell back to ${row.provider}/${row.model}. Skipped: ${errors.join("; ")}`, undefined, "router");
      else await log(ctx, `Model router (${task}): used ${row.provider}/${row.model} (${used + 1}${row.dailyQuota ? `/${row.dailyQuota}` : ""} today).`, undefined, "router");
      return parsed;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`${row.provider}: ${msg.slice(0, 160)}`);
      await db.update(schema.providers).set({ lastError: msg.slice(0, 300) }).where(eq(schema.providers.id, row.id));
    }
  }
  throw new Error(`All free models failed for ${task}: ${errors.join(" | ") || "no provider enabled"}`);
}

const asStr = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

export const Actions = {
  getState: defineAction({
    description: "Loads the whole command center: settings, teams, agents, tasks, memory, trends, clips, accounts and posting queue.",
    request: z.object({}),
    response: z.object({
      settings: z.object({ centralBrain: z.string(), niche: z.string(), autopilot: z.boolean() }),
      teams: z.array(z.object({ id: z.number(), name: z.string(), brain: z.string(), color: z.string() })),
      agents: z.array(z.object({ id: z.number(), teamId: z.number(), name: z.string(), role: z.string(), brain: z.string(), memory: z.string(), status: z.string(), isManager: z.boolean() })),
      tasks: z.array(z.object({ id: z.number(), agentId: z.number().nullable(), title: z.string(), detail: z.string(), status: z.string(), createdAt: z.string() })),
      memory: z.array(z.object({ id: z.number(), agentId: z.number().nullable(), kind: z.string(), text: z.string(), createdAt: z.string() })),
      trends: z.array(z.object({ id: z.number(), topic: z.string(), why: z.string(), angle: z.string(), hook: z.string(), sourceUrl: z.string().nullable(), sourceName: z.string().nullable(), niche: z.string(), createdAt: z.string() })),
      clips: z.array(z.object({ id: z.number(), title: z.string(), sourceUrl: z.string(), notes: z.string(), hook: z.string(), caption: z.string(), hashtags: z.string(), checklist: z.string(), status: z.string(), verdict: z.string(), views: z.number(), createdAt: z.string() })),
      accounts: z.array(z.object({ id: z.number(), platform: z.string(), handle: z.string(), niche: z.string(), times: z.string(), statusNote: z.string() })),
      queue: z.array(z.object({ id: z.number(), clipId: z.number(), accountId: z.number(), scheduledAt: z.string(), status: z.string(), postUrl: z.string(), note: z.string(), createdAt: z.string() })),
      providers: z.array(z.object({ id: z.number(), provider: z.string(), model: z.string(), hasKey: z.boolean(), keyHint: z.string(), tasks: z.string(), dailyQuota: z.number(), usedToday: z.number(), priority: z.number(), enabled: z.boolean(), lastError: z.string() })),
      missions: z.array(z.object({ id: z.number(), goal: z.string(), acceptance: z.string(), status: z.string(), verdict: z.string(), createdAt: z.string() })),
      missionSteps: z.array(z.object({ id: z.number(), missionId: z.number(), agentName: z.string(), title: z.string(), detail: z.string(), result: z.string(), status: z.string() })),
      codeRuns: z.array(z.object({ id: z.number(), title: z.string(), task: z.string(), acceptance: z.string(), code: z.string(), tests: z.string(), status: z.string(), log: z.string(), verdict: z.string(), createdAt: z.string() })),
      codeIterations: z.array(z.object({ id: z.number(), runId: z.number(), iteration: z.number(), testOutput: z.string(), diffSummary: z.string(), explanation: z.string(), createdAt: z.string() })),
      brainEvents: z.array(z.object({ seq: z.number(), ts: z.number(), kind: z.string(), from: z.string(), to: z.string().nullable(), summary: z.string(), taskId: z.string().nullable(), progress: z.number().nullable() })),
    }),
    async handler(ctx) {
      await ensureDefaults(ctx);
      await ensureProviders(ctx);
      await ensureBrainEvents(ctx);
      const db = ctx.db<typeof schema>();
      const [settings, teams, agents, tasks, memory, trends, clips, accounts, queue, providerRows, missionRows, stepRows, codeRunRows, iterRows, eventRows] = await Promise.all([
        getSettings(ctx),
        db.select().from(schema.teams).orderBy(asc(schema.teams.id)),
        db.select().from(schema.agents).orderBy(asc(schema.agents.id)),
        db.select().from(schema.tasks).orderBy(desc(schema.tasks.id)).limit(100),
        db.select().from(schema.memoryLog).orderBy(desc(schema.memoryLog.id)).limit(100),
        db.select().from(schema.trends).orderBy(desc(schema.trends.id)).limit(60),
        db.select().from(schema.clips).orderBy(desc(schema.clips.id)).limit(100),
        db.select().from(schema.accounts).orderBy(asc(schema.accounts.id)),
        db.select().from(schema.queue).orderBy(desc(schema.queue.id)).limit(100),
        db.select().from(schema.providers).orderBy(asc(schema.providers.priority)),
        db.select().from(schema.missions).orderBy(desc(schema.missions.id)).limit(30),
        db.select().from(schema.missionSteps).orderBy(asc(schema.missionSteps.id)).limit(300),
        db.select().from(schema.codeRuns).orderBy(desc(schema.codeRuns.id)).limit(30),
        db.select().from(schema.codeIterations).orderBy(desc(schema.codeIterations.id)).limit(100),
        db.select().from(schema.brainEvents).orderBy(desc(schema.brainEvents.seq)).limit(200),
      ]);
      return {
        settings, teams,
        agents: agents.map((a) => ({ ...a, isManager: a.isManager === 1 })),
        tasks: tasks.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
        memory: memory.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
        trends: trends.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
        clips: clips.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
        accounts,
        queue: queue.map((q) => ({ ...q, createdAt: q.createdAt.toISOString() })),
        providers: providerRows.map((r) => ({
          id: r.id, provider: r.provider, model: r.model,
          hasKey: r.apiKey.length > 0, keyHint: r.apiKey ? `••••${r.apiKey.slice(-4)}` : "",
          tasks: r.tasks, dailyQuota: r.dailyQuota,
          usedToday: r.usedDate === todayKey() ? r.usedToday : 0,
          priority: r.priority, enabled: r.enabled === 1, lastError: r.lastError,
        })),
        missions: missionRows.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
        missionSteps: stepRows.map((st) => ({ id: st.id, missionId: st.missionId, agentName: st.agentName, title: st.title, detail: st.detail, result: st.result, status: st.status })),
        codeRuns: codeRunRows.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
        codeIterations: iterRows.map((i) => ({ id: i.id, runId: i.runId, iteration: i.iteration, testOutput: i.testOutput, diffSummary: i.diffSummary, explanation: i.explanation, createdAt: i.createdAt.toISOString() })),
        brainEvents: eventRows.reverse().map((e) => ({ seq: e.seq, ts: e.createdAt.getTime(), kind: e.kind, from: e.fromNode, to: e.toNode, summary: e.summary, taskId: e.taskId, progress: e.progress })),
      };
    },
  }),

  saveSettings: defineAction({
    description: "Saves central brain, niche and autopilot toggle.",
    request: z.object({ centralBrain: z.string().max(6000), niche: z.string().trim().min(1).max(500), autopilot: z.boolean() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await ensureDefaults(ctx);
      const db = ctx.db<typeof schema>();
      for (const [key, value] of [["central_brain", args.centralBrain], ["niche", args.niche], ["autopilot", args.autopilot ? "on" : "off"]] as const) {
        await db.insert(schema.settings).values({ key, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      }
      ctx.invalidateQueries();
      return { ok: true, message: "Central brain saved. Every agent will use it." };
    },
  }),

  saveTeam: defineAction({
    description: "Creates or updates a team and its team brain.",
    request: z.object({ id: z.number().nullable(), name: z.string().trim().min(1).max(80), brain: z.string().max(4000), color: z.string().max(20) }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      if (args.id) await db.update(schema.teams).set({ name: args.name, brain: args.brain, color: args.color }).where(eq(schema.teams.id, args.id));
      else await db.insert(schema.teams).values({ name: args.name, brain: args.brain, color: args.color });
      ctx.invalidateQueries();
      return { ok: true, message: `Team "${args.name}" saved.` };
    },
  }),

  deleteTeam: defineAction({
    description: "Deletes a team (its agents move to the first remaining team).",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const all = await db.select().from(schema.teams);
      const fallback = all.find((t) => t.id !== args.id);
      if (!fallback) return { ok: false, message: "Keep at least one team." };
      await db.update(schema.agents).set({ teamId: fallback.id }).where(eq(schema.agents.teamId, args.id));
      await db.delete(schema.teams).where(eq(schema.teams.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Team deleted, agents moved." };
    },
  }),

  saveAgent: defineAction({
    description: "Creates or updates an agent: name, role, team, brain, memory, status, manager flag.",
    request: z.object({
      id: z.number().nullable(), teamId: z.number(), name: z.string().trim().min(1).max(80),
      role: z.string().max(200), brain: z.string().max(4000), memory: z.string().max(4000),
      status: z.string().max(30), isManager: z.boolean(),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { teamId: args.teamId, name: args.name, role: args.role, brain: args.brain, memory: args.memory, status: args.status, isManager: args.isManager ? 1 : 0 };
      if (args.id) await db.update(schema.agents).set(values).where(eq(schema.agents.id, args.id));
      else await db.insert(schema.agents).values(values);
      await log(ctx, `Agent ${args.name} ${args.id ? "updated" : "created"} (${args.role || "no role"}).`, args.id ?? undefined, "agent");
      ctx.invalidateQueries();
      return { ok: true, message: `Agent ${args.name} saved with its brain.` };
    },
  }),

  deleteAgent: defineAction({
    description: "Deletes an agent.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await ctx.db<typeof schema>().delete(schema.agents).where(eq(schema.agents.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Agent deleted." };
    },
  }),

  addTask: defineAction({
    description: "Assigns a task to an agent; it is remembered in task memory.",
    request: z.object({ agentId: z.number().nullable(), title: z.string().trim().min(1).max(200), detail: z.string().max(1000) }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.insert(schema.tasks).values({ agentId: args.agentId, title: args.title, detail: args.detail });
      await log(ctx, `New task: ${args.title}`, args.agentId ?? undefined, "task");
      ctx.invalidateQueries();
      return { ok: true, message: "Task assigned and remembered." };
    },
  }),

  setTaskStatus: defineAction({
    description: "Moves a task to todo, doing or done.",
    request: z.object({ id: z.number(), status: z.string().max(20) }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, args.id));
      await db.update(schema.tasks).set({ status: args.status }).where(eq(schema.tasks.id, args.id));
      const node = task?.agentId ? `agent-${task.agentId}` : "central";
      await emitBrain(ctx, {
        kind: args.status === "done" ? "task_done" : "task_progress",
        fromNode: node, toNode: node === "central" ? null : "central",
        summary: `Task "${task?.title ?? args.id}" -> ${args.status}`, taskId: `task-${args.id}`,
        progress: args.status === "done" ? 1 : undefined,
      });
      ctx.invalidateQueries();
      return { ok: true, message: `Task marked ${args.status}.` };
    },
  }),

  deleteTask: defineAction({
    description: "Deletes a task.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await ctx.db<typeof schema>().delete(schema.tasks).where(eq(schema.tasks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Task deleted." };
    },
  }),

  addMemory: defineAction({
    description: "Writes a memory note for an agent (or the whole system).",
    request: z.object({ agentId: z.number().nullable(), text: z.string().trim().min(1).max(1000) }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await log(ctx, args.text, args.agentId ?? undefined, "note");
      ctx.invalidateQueries();
      return { ok: true, message: "Memory saved." };
    },
  }),

  runResearch: defineAction({
    description: "Research agents scan the live web for trending topics in the niche and save trend cards with sources and clip angles. Scheduled runs respect the autopilot toggle.",
    request: z.object({ query: z.string().max(300).default(""), scheduled: z.boolean().default(false) }),
    response: z.object({ ok: z.boolean(), message: z.string(), found: z.number() }),
    async handler(ctx, args) {
      await ensureDefaults(ctx);
      const db = ctx.db<typeof schema>();
      const settings = await getSettings(ctx);
      if (args.scheduled && !settings.autopilot) {
        return { ok: true, message: "Autopilot is OFF, scheduled research skipped.", found: 0 };
      }
      const niche = args.query.trim() || settings.niche;
      const scout = (await db.select().from(schema.agents)).find((a) => a.name === "Scout");
      if (scout) await db.update(schema.agents).set({ status: "working" }).where(eq(schema.agents.id, scout.id));
      try {
        const search = await ctx.tool.web_search(`trending viral now India ${niche} YouTube Shorts Instagram Reels`);
        const results = search.content.results.filter((r) => r.url).slice(0, 8);
        if (!results.length) return { ok: false, message: "Research found no live results. Try a different niche wording.", found: 0 };
        const brains = await brainContext(ctx, "Scout");
        const extractedRaw = await routerJson(ctx, "research",
          `${brains}\n\nYou are the research team. From these live web results about "${niche}", pick the 5 strongest short-video trend opportunities for Indian audiences. Return {"trends":[{"topic":"short","why":"why hot, only facts from snippets, no invented numbers","angle":"our original clip angle","hook":"first-2-seconds Hinglish hook","sourceUrl":"copy exactly from results","sourceName":""}]} with at most 5 trends.\n\nRESULTS:\n${results.map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\nSource: ${r.source ?? ""}\nSnippet: ${(r.snippet ?? "").slice(0, 500)}`).join("\n\n")}`);
        const extracted = { trends: (Array.isArray(extractedRaw["trends"]) ? extractedRaw["trends"] : []).slice(0, 5).map((t) => {
          const o = (t ?? {}) as Record<string, unknown>;
          return { topic: asStr(o["topic"]), why: asStr(o["why"]), angle: asStr(o["angle"]), hook: asStr(o["hook"]), sourceUrl: asStr(o["sourceUrl"]), sourceName: asStr(o["sourceName"]) };
        }).filter((t) => t.topic) };
        const validUrls = new Set(results.map((r) => r.url));
        let found = 0;
        for (const t of extracted.trends) {
          await db.insert(schema.trends).values({
            topic: t.topic, why: t.why, angle: t.angle, hook: t.hook,
            sourceUrl: validUrls.has(t.sourceUrl) ? t.sourceUrl : null,
            sourceName: t.sourceName || null, niche,
          });
          found++;
        }
        await db.insert(schema.tasks).values({ agentId: scout?.id ?? null, title: `Research run: ${niche.slice(0, 80)}`, detail: `Found ${found} trend opportunities with sources.`, status: "done" });
        await log(ctx, `Scout research run (${args.scheduled ? "autopilot" : "manual"}): ${found} trends saved for "${niche}".`, scout?.id, "research");
        ctx.invalidateQueries();
        return { ok: true, message: `Research done — ${found} trend cards saved with sources.`, found };
      } finally {
        if (scout) await db.update(schema.agents).set({ status: "idle" }).where(eq(schema.agents.id, scout.id));
        ctx.invalidateQueries();
      }
    },
  }),

  deleteTrend: defineAction({
    description: "Deletes a trend card.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await ctx.db<typeof schema>().delete(schema.trends).where(eq(schema.trends.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Trend removed." };
    },
  }),

  trendToClip: defineAction({
    description: "Turns a trend card into a clip idea in the pipeline.",
    request: z.object({ trendId: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [trend] = await db.select().from(schema.trends).where(eq(schema.trends.id, args.trendId));
      if (!trend) return { ok: false, message: "Trend not found." };
      await db.insert(schema.clips).values({
        title: trend.topic, sourceUrl: trend.sourceUrl ?? "",
        notes: `Why hot: ${trend.why}\nOur angle: ${trend.angle}`,
        hook: trend.hook, status: "idea",
      });
      await log(ctx, `Trend "${trend.topic}" moved to clipping pipeline.`, undefined, "clip");
      ctx.invalidateQueries();
      return { ok: true, message: "Clip idea created. Open Clips tab and tap Make Clip Plan." };
    },
  }),

  saveClip: defineAction({
    description: "Creates or updates a clip (title, source link, notes, status, views).",
    request: z.object({
      id: z.number().nullable(), title: z.string().trim().min(1).max(200),
      sourceUrl: z.string().max(1000), notes: z.string().max(2000),
      status: z.string().max(30), views: z.number().int().min(0).max(1000000000),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { title: args.title, sourceUrl: args.sourceUrl, notes: args.notes, status: args.status, views: args.views };
      if (args.id) await db.update(schema.clips).set(values).where(eq(schema.clips.id, args.id));
      else await db.insert(schema.clips).values(values);
      ctx.invalidateQueries();
      return { ok: true, message: "Clip saved." };
    },
  }),

  deleteClip: defineAction({
    description: "Deletes a clip and its queue rows.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.queue).where(eq(schema.queue.clipId, args.id));
      await db.delete(schema.clips).where(eq(schema.clips.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Clip deleted." };
    },
  }),

  makeClipPlan: defineAction({
    description: "Clipping team brain writes the full clip plan: hook, title, caption, hashtags and edit checklist, then sends it to manager check.",
    request: z.object({ clipId: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [clip] = await db.select().from(schema.clips).where(eq(schema.clips.id, args.clipId));
      if (!clip) return { ok: false, message: "Clip not found." };
      const brains = await brainContext(ctx, "Hook Writer");
      const planRaw = await routerJson(ctx, "clip",
        `${brains}\n\nMake a complete short-video clip plan.\nClip title/topic: ${clip.title}\nSource link: ${clip.sourceUrl || "(none — original idea)"}\nNotes: ${clip.notes || "(none)"}\nExisting hook idea: ${clip.hook || "(none)"}\n\nReturn {"title":"punchy, under 60 chars","hook":"first 2 seconds on-screen text, Hinglish welcome","caption":"ready to post, ends with a comment-pulling question","hashtags":"8-12, space separated","checklist":"numbered edit steps: exact moment to cut, captions style, cuts/zooms, sound, loop ending, cover frame"}. Add our own angle — never a straight copy.`);
      const plan = { title: asStr(planRaw["title"]) || clip.title, hook: asStr(planRaw["hook"]), caption: asStr(planRaw["caption"]), hashtags: asStr(planRaw["hashtags"]), checklist: asStr(planRaw["checklist"]) };
      await db.update(schema.clips).set({ ...plan, status: "check", verdict: "" }).where(eq(schema.clips.id, clip.id));
      await log(ctx, `Clip plan made for "${plan.title}" — sent to Controller for manager check.`, undefined, "clip",
        { kind: "approval_requested", fromNode: "central", toNode: await agentNodeByName(ctx, "Controller"), taskId: `clip-${clip.id}` });
      ctx.invalidateQueries();
      return { ok: true, message: "Clip plan ready. Now tap Manager Check." };
    },
  }),

  managerCheck: defineAction({
    description: "The Controller manager brain reviews a clip plan and approves it or sends it back with exact fixes.",
    request: z.object({ clipId: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [clip] = await db.select().from(schema.clips).where(eq(schema.clips.id, args.clipId));
      if (!clip) return { ok: false, message: "Clip not found." };
      const brains = await brainContext(ctx, "Controller");
      const verdictRaw = await routerJson(ctx, "manager",
        `${brains}\n\nReview this clip before posting. Be strict but fair.\nTitle: ${clip.title}\nHook: ${clip.hook}\nCaption: ${clip.caption}\nHashtags: ${clip.hashtags}\nEdit checklist: ${clip.checklist}\nSource: ${clip.sourceUrl || "original"}\nNotes: ${clip.notes}\n\nReturn {"approved":true/false,"score":1-10 viral potential,"notes":"if approved one line why + best posting tip; if rejected exact fixes needed"}.`);
      const verdict = { approved: verdictRaw["approved"] === true, score: Number(verdictRaw["score"]) || 5, notes: asStr(verdictRaw["notes"]) };
      const text = `${verdict.approved ? "✅ APPROVED" : "🔁 SEND BACK"} · Score ${Math.round(verdict.score)}/10 — ${verdict.notes}`;
      await db.update(schema.clips).set({ verdict: text, status: verdict.approved ? "approved" : "clipping" }).where(eq(schema.clips.id, clip.id));
      await log(ctx, `Controller checked "${clip.title}": ${text}`, undefined, "manager",
        { kind: "approval_resolved", fromNode: await agentNodeByName(ctx, "Controller"), toNode: "central", taskId: `clip-${clip.id}` });
      ctx.invalidateQueries();
      return { ok: true, message: text };
    },
  }),

  saveAccount: defineAction({
    description: "Adds or updates a YouTube/Instagram account the posting team manages.",
    request: z.object({
      id: z.number().nullable(), platform: z.string().max(30), handle: z.string().trim().min(1).max(120),
      niche: z.string().max(200), times: z.string().max(200), statusNote: z.string().max(300),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { platform: args.platform, handle: args.handle, niche: args.niche, times: args.times, statusNote: args.statusNote };
      if (args.id) await db.update(schema.accounts).set(values).where(eq(schema.accounts.id, args.id));
      else await db.insert(schema.accounts).values(values);
      ctx.invalidateQueries();
      return { ok: true, message: `Account ${args.handle} saved.` };
    },
  }),

  deleteAccount: defineAction({
    description: "Deletes an account and its queue rows.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.queue).where(eq(schema.queue.accountId, args.id));
      await db.delete(schema.accounts).where(eq(schema.accounts.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Account deleted." };
    },
  }),

  queueClip: defineAction({
    description: "Queues an approved clip for a specific account at a chosen time.",
    request: z.object({ clipId: z.number(), accountId: z.number(), scheduledAt: z.string().max(60) }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.insert(schema.queue).values({ clipId: args.clipId, accountId: args.accountId, scheduledAt: args.scheduledAt });
      await db.update(schema.clips).set({ status: "queued" }).where(eq(schema.clips.id, args.clipId));
      await log(ctx, `Clip queued for account #${args.accountId}${args.scheduledAt ? ` at ${args.scheduledAt}` : ""}.`, undefined, "post");
      ctx.invalidateQueries();
      return { ok: true, message: "Queued for posting." };
    },
  }),

  setQueueStatus: defineAction({
    description: "Updates a queue row: queued, posted (with post link) or failed, with a note.",
    request: z.object({ id: z.number(), status: z.string().max(30), postUrl: z.string().max(1000), note: z.string().max(500) }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.queue).where(eq(schema.queue.id, args.id));
      await db.update(schema.queue).set({ status: args.status, postUrl: args.postUrl, note: args.note }).where(eq(schema.queue.id, args.id));
      if (row && args.status === "posted") {
        await db.update(schema.clips).set({ status: "posted" }).where(eq(schema.clips.id, row.clipId));
        await log(ctx, `Posted! ${args.postUrl || "(link not added)"}`, undefined, "post");
      }
      ctx.invalidateQueries();
      return { ok: true, message: `Queue marked ${args.status}.` };
    },
  }),

  deleteQueue: defineAction({
    description: "Removes a queue row.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await ctx.db<typeof schema>().delete(schema.queue).where(eq(schema.queue.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Removed from queue." };
    },
  }),

  askNixToPost: defineAction({
    description: "Asks the user's Nix agent to actually post a queued clip using connected accounts, reporting the result back into the queue.",
    request: z.object({ queueId: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.queue).where(eq(schema.queue.id, args.queueId));
      if (!row) return { ok: false, message: "Queue row not found." };
      const [clip] = await db.select().from(schema.clips).where(eq(schema.clips.id, row.clipId));
      const [account] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, row.accountId));
      if (!clip || !account) return { ok: false, message: "Clip or account missing." };
      await db.update(schema.queue).set({ status: "posting", note: "Nix agent asked to post…" }).where(eq(schema.queue.id, row.id));
      const result = await ctx.agent.spawnTask(
        `Post a short clip for the user from their Clips Mega Tool (slug: clips-mega-tool), queue row id ${row.id}.\n` +
        `Platform: ${account.platform}, account: ${account.handle}. Scheduled: ${row.scheduledAt || "now"}.\n` +
        `Clip title: ${clip.title}\nHook: ${clip.hook}\nCaption: ${clip.caption}\nHashtags: ${clip.hashtags}\nSource link: ${clip.sourceUrl || "none"}\nEdit checklist: ${clip.checklist}\n\n` +
        `Use the connected ${account.platform} route if it is genuinely connected and you have the actual video file. If the account is not connected or there is no video file to upload, do NOT fake it: report blocked with the exact step the user must do. ` +
        `When done, call the artifact action recordPostResult with {queueId: ${row.id}, status: "posted"|"failed"|"queued", postUrl: "<real post URL or empty>", note: "<what happened>"}.`,
        { expectsAction: "recordPostResult" },
      );
      if (!result.ok) {
        await db.update(schema.queue).set({ status: "queued", note: "Could not start Nix agent." }).where(eq(schema.queue.id, row.id));
        ctx.invalidateQueries();
        return { ok: false, message: "Could not start the Nix agent. Try again." };
      }
      await log(ctx, `Asked Nix to post "${clip.title}" on ${account.platform} ${account.handle}.`, undefined, "post");
      ctx.invalidateQueries();
      return { ok: true, message: "Nix agent is on it. Result will appear here in the queue + memory." };
    },
  }),

  recordPostResult: defineAction({
    description: "Records the real posting outcome reported by the Nix agent into the queue.",
    request: z.object({ queueId: z.number(), status: z.string().max(30), postUrl: z.string().max(1000).default(""), note: z.string().max(1000).default("") }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.queue).where(eq(schema.queue.id, args.queueId));
      await db.update(schema.queue).set({ status: args.status, postUrl: args.postUrl, note: args.note }).where(eq(schema.queue.id, args.queueId));
      if (row && args.status === "posted") await db.update(schema.clips).set({ status: "posted" }).where(eq(schema.clips.id, row.clipId));
      await log(ctx, `Posting result: ${args.status}. ${args.note} ${args.postUrl}`.trim(), undefined, "post");
      ctx.invalidateQueries();
      return { ok: true, message: "Posting result recorded." };
    },
  }),

  saveProvider: defineAction({
    description: "Saves a free-model provider: model name, user's own free API key (stored server-side only, never returned), assigned tasks, daily quota, priority, enabled.",
    request: z.object({
      id: z.number(), model: z.string().trim().min(1).max(120), apiKey: z.string().max(300),
      tasks: z.string().max(100), dailyQuota: z.number().int().min(0).max(100000),
      priority: z.number().int().min(1).max(99), enabled: z.boolean(),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.providers).where(eq(schema.providers.id, args.id));
      if (!row) return { ok: false, message: "Provider not found." };
      await db.update(schema.providers).set({
        model: args.model, tasks: args.tasks, dailyQuota: args.dailyQuota,
        priority: args.priority, enabled: args.enabled ? 1 : 0,
        ...(args.apiKey.trim() ? { apiKey: args.apiKey.trim(), lastError: "" } : {}),
      }).where(eq(schema.providers.id, args.id));
      await log(ctx, `Free provider ${row.provider} saved (model ${args.model}, priority ${args.priority}, quota ${args.dailyQuota || "unlimited"}/day${args.apiKey.trim() ? ", key updated" : ""}).`, undefined, "router");
      ctx.invalidateQueries();
      return { ok: true, message: `${row.provider} saved. Key stays on the server, never shown again.` };
    },
  }),

  clearProviderKey: defineAction({
    description: "Removes the stored API key for a provider.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await ctx.db<typeof schema>().update(schema.providers).set({ apiKey: "" }).where(eq(schema.providers.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Key removed." };
    },
  }),

  testProvider: defineAction({
    description: "Tests a free provider with one tiny request through the router path and reports the real result.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.providers).where(eq(schema.providers.id, args.id));
      if (!row) return { ok: false, message: "Provider not found." };
      if (row.provider !== "muse" && !row.apiKey) return { ok: false, message: `Add your free ${row.provider} API key first, then test.` };
      try {
        const text = row.provider === "muse"
          ? JSON.stringify(await ctx.inference.complete('Return {"ok":true}', { schema: z.record(z.string(), z.unknown()) }))
          : await callProvider(row, 'Reply with ONLY this JSON: {"ok":true}');
        const used = row.usedDate === todayKey() ? row.usedToday : 0;
        await db.update(schema.providers).set({ usedToday: used + 1, usedDate: todayKey(), lastError: "" }).where(eq(schema.providers.id, row.id));
        await log(ctx, `Provider test passed: ${row.provider}/${row.model}.`, undefined, "router");
        ctx.invalidateQueries();
        return { ok: true, message: `✅ ${row.provider} works (${row.model}). Reply: ${text.slice(0, 60)}` };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await db.update(schema.providers).set({ lastError: msg.slice(0, 300) }).where(eq(schema.providers.id, row.id));
        ctx.invalidateQueries();
        return { ok: false, message: `❌ ${row.provider} test failed: ${msg.slice(0, 220)}` };
      }
    },
  }),

  createMission: defineAction({
    description: "Manager brain decomposes any goal into specialist steps assigned to agents, with acceptance criteria.",
    request: z.object({ goal: z.string().trim().min(1).max(1000), acceptance: z.string().max(1000) }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      await ensureDefaults(ctx);
      const db = ctx.db<typeof schema>();
      const agents = await db.select().from(schema.agents);
      const brains = await brainContext(ctx, "Controller");
      const plan = await routerJson(ctx, "general",
        `${brains}\n\nYou are the manager of an autonomous agent team. Decompose this goal into 3-6 concrete steps. Assign each step to the best specialist from: ${agents.map((a) => `${a.name} (${a.role})`).join("; ")}. If none fits, assign "Controller".\nGOAL: ${args.goal}\nACCEPTANCE (done means): ${args.acceptance || "goal fully achieved with evidence"}\nReturn {"steps":[{"agentName":"","title":"short step","detail":"exactly what to do and what output proves it"}]}`);
      const steps = (Array.isArray(plan["steps"]) ? plan["steps"] : []).slice(0, 6).map((st) => {
        const o = (st ?? {}) as Record<string, unknown>;
        return { agentName: asStr(o["agentName"]) || "Controller", title: asStr(o["title"]), detail: asStr(o["detail"]) };
      }).filter((st) => st.title);
      if (!steps.length) return { ok: false, message: "Manager could not plan this. Reword the goal and retry." };
      const [mission] = await db.insert(schema.missions).values({ goal: args.goal, acceptance: args.acceptance }).returning();
      if (!mission) return { ok: false, message: "Could not save mission." };
      for (const st of steps) {
        await db.insert(schema.missionSteps).values({ missionId: mission.id, ...st });
        await emitBrain(ctx, { kind: "task_assigned", fromNode: "central", toNode: await agentNodeByName(ctx, st.agentName), summary: `Mission step: ${st.title}`, taskId: `mission-${mission.id}` });
      }
      await log(ctx, `Mission planned: "${args.goal}" → ${steps.length} steps (${steps.map((x) => x.agentName).join(", ")}).`, undefined, "mission");
      ctx.invalidateQueries();
      return { ok: true, message: `Mission planned: ${steps.length} steps. Tap Run Mission and the team executes.` };
    },
  }),

  runMission: defineAction({
    description: "Executes all pending mission steps through specialist agent brains, then the reviewer checks acceptance criteria.",
    request: z.object({ missionId: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [mission] = await db.select().from(schema.missions).where(eq(schema.missions.id, args.missionId));
      if (!mission) return { ok: false, message: "Mission not found." };
      await db.update(schema.missions).set({ status: "running" }).where(eq(schema.missions.id, mission.id));
      const steps = await db.select().from(schema.missionSteps).where(eq(schema.missionSteps.missionId, mission.id)).orderBy(asc(schema.missionSteps.id));
      const prior: string[] = [];
      for (const step of steps) {
        if (step.status === "done" && step.result) { prior.push(`${step.title}: ${step.result.slice(0, 400)}`); continue; }
        const brains = await brainContext(ctx, step.agentName);
        try {
          const out = await routerJson(ctx, "general",
            `${brains}\n\nMISSION GOAL: ${mission.goal}\nACCEPTANCE: ${mission.acceptance || "goal achieved with evidence"}\nPREVIOUS STEP RESULTS:\n${prior.join("\n") || "(none)"}\n\nYOUR STEP: ${step.title}\nDETAIL: ${step.detail}\nDo this step completely and concretely. No placeholders, no "as an AI". Return {"result":"the full output of this step","evidence":"what proves it is correct"}`);
          const result = `${asStr(out["result"])}\n\nEvidence: ${asStr(out["evidence"])}`.trim();
          await db.update(schema.missionSteps).set({ result, status: "done" }).where(eq(schema.missionSteps.id, step.id));
          prior.push(`${step.title}: ${result.slice(0, 400)}`);
          await log(ctx, `${step.agentName} finished step "${step.title}" for mission "${mission.goal.slice(0, 60)}".`, undefined, "mission",
            { kind: "task_done", fromNode: await agentNodeByName(ctx, step.agentName), toNode: "central", taskId: `mission-${mission.id}` });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          await db.update(schema.missionSteps).set({ result: `Failed: ${msg.slice(0, 300)}`, status: "failed" }).where(eq(schema.missionSteps.id, step.id));
          await emitBrain(ctx, { kind: "task_failed", fromNode: await agentNodeByName(ctx, step.agentName), toNode: "central", summary: `Step failed: ${step.title} — ${msg.slice(0, 200)}`, taskId: `mission-${mission.id}` });
          await db.update(schema.missions).set({ status: "blocked", verdict: `Stopped at "${step.title}": ${msg.slice(0, 300)}` }).where(eq(schema.missions.id, mission.id));
          ctx.invalidateQueries();
          return { ok: false, message: `Mission blocked at "${step.title}". ${msg.slice(0, 180)}` };
        }
      }
      const brains = await brainContext(ctx, "Controller");
      const review = await routerJson(ctx, "manager",
        `${brains}\n\nReview this mission as strict reviewer.\nGOAL: ${mission.goal}\nACCEPTANCE: ${mission.acceptance || "goal achieved with evidence"}\nSTEP RESULTS:\n${prior.join("\n\n")}\nReturn {"approved":true/false,"score":1-10,"notes":"what is proven, what is missing, exact next fix if not approved"}`);
      const verdict = `${review["approved"] === true ? "✅ APPROVED" : "🔁 NOT DONE YET"} · ${Math.round(Number(review["score"]) || 5)}/10 — ${asStr(review["notes"])}`;
      await db.update(schema.missions).set({ status: review["approved"] === true ? "done" : "needs-work", verdict }).where(eq(schema.missions.id, mission.id));
      await log(ctx, `Mission "${mission.goal.slice(0, 60)}" reviewed: ${verdict}`, undefined, "mission");
      ctx.invalidateQueries();
      return { ok: true, message: verdict };
    },
  }),

  deleteMission: defineAction({
    description: "Deletes a mission and its steps.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.missionSteps).where(eq(schema.missionSteps.missionId, args.id));
      await db.delete(schema.missions).where(eq(schema.missions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Mission deleted." };
    },
  }),

  saveCodeRun: defineAction({
    description: "Creates or updates a coding-loop run (task, acceptance criteria, code, tests, status, log, verdict).",
    request: z.object({
      id: z.number().nullable(), title: z.string().trim().min(1).max(200), task: z.string().trim().min(1).max(3000),
      acceptance: z.string().max(2000), code: z.string().max(20000), tests: z.string().max(20000),
      status: z.string().max(30), log: z.string().max(20000), verdict: z.string().max(2000),
    }),
    response: z.object({ ok: z.boolean(), message: z.string(), id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const values = { title: args.title, task: args.task, acceptance: args.acceptance, code: args.code, tests: args.tests, status: args.status, log: args.log, verdict: args.verdict };
      if (args.id) {
        await db.update(schema.codeRuns).set(values).where(eq(schema.codeRuns.id, args.id));
        ctx.invalidateQueries();
        return { ok: true, message: "Code run saved.", id: args.id };
      }
      const [row] = await db.insert(schema.codeRuns).values(values).returning();
      ctx.invalidateQueries();
      return { ok: true, message: "Code task created. Tap Run Loop.", id: row?.id ?? 0 };
    },
  }),

  generateCode: defineAction({
    description: "Coder agent writes or fixes JavaScript + tests using the molded free-model coding prompt; records the iteration with diff summary.",
    request: z.object({ runId: z.number(), iteration: z.number().int().min(1).max(20), testOutput: z.string().max(8000) }),
    response: z.object({ ok: z.boolean(), message: z.string(), code: z.string(), tests: z.string(), explanation: z.string(), diffSummary: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [run] = await db.select().from(schema.codeRuns).where(eq(schema.codeRuns.id, args.runId));
      if (!run) return { ok: false, message: "Code run not found.", code: "", tests: "", explanation: "", diffSummary: "" };
      const brains = await brainContext(ctx, "Clip Finder");
      const mold = `You are a senior coding agent molded for Claude-level discipline on a free model. STRICT RULES:
1. Plan silently, then write the smallest complete solution. No placeholders, no TODO, no pseudo-code.
2. Plain JavaScript only, no imports/require, no DOM, no network. Define functions/consts at top level so tests can call them.
3. Handle edge cases named in acceptance criteria. Pure functions where possible.
4. Write tests using ONLY these helpers: assertEqual(actual, expected, "name"), assertTrue(cond, "name"), assertThrows(fn, "name"). Tests must cover normal + edge cases and would FAIL on a wrong implementation.
5. Self-review before answering: re-read acceptance line by line; check syntax mentally; check every function the tests call exists.
6. If fixing: change only what the test errors prove is broken; do not rewrite working parts; never weaken tests to pass.`;
      const out = await routerJson(ctx, "code",
        `${brains}\n\n${mold}\n\nTASK: ${run.task}\nACCEPTANCE CRITERIA:\n${run.acceptance || "Works correctly including edge cases."}\n\n${run.code ? `CURRENT CODE:\n${run.code}\n\nCURRENT TESTS:\n${run.tests}\n\nTEST OUTPUT FROM LAST RUN (fix exactly these failures):\n${args.testOutput || "(not run yet)"}` : "Write the first version."}\n\nReturn {"code":"complete JavaScript","tests":"complete test JavaScript using the assert helpers","explanation":"what you built/changed and why, 2-4 lines","diffSummary":"short summary of changes vs previous version, or 'first version'"}`);
      const code = asStr(out["code"]); const tests = asStr(out["tests"]);
      const explanation = asStr(out["explanation"]); const diffSummary = asStr(out["diffSummary"]);
      if (!code || !tests) return { ok: false, message: "Coder returned empty code/tests. Retry the loop.", code: "", tests: "", explanation, diffSummary };
      await db.insert(schema.codeIterations).values({ runId: run.id, iteration: args.iteration, code, tests, testOutput: args.testOutput, diffSummary, explanation });
      await db.update(schema.codeRuns).set({ code, tests, status: "testing" }).where(eq(schema.codeRuns.id, run.id));
      await log(ctx, `Code loop "${run.title}" iteration ${args.iteration}: ${diffSummary || explanation.slice(0, 120)}`, undefined, "code");
      ctx.invalidateQueries();
      return { ok: true, message: `Iteration ${args.iteration} code ready — running tests.`, code, tests, explanation, diffSummary };
    },
  }),

  reviewCode: defineAction({
    description: "Reviewer agent checks code + real test output against acceptance criteria and approves or sends back.",
    request: z.object({ runId: z.number(), testOutput: z.string().max(8000), testsPassed: z.boolean() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const [run] = await db.select().from(schema.codeRuns).where(eq(schema.codeRuns.id, args.runId));
      if (!run) return { ok: false, message: "Code run not found." };
      const brains = await brainContext(ctx, "Controller");
      const review = await routerJson(ctx, "manager",
        `${brains}\n\nStrict code reviewer. Tests actually ran in a sandbox; trust the test output over claims.\nTASK: ${run.task}\nACCEPTANCE:\n${run.acceptance}\nTESTS PASSED: ${args.testsPassed}\nTEST OUTPUT:\n${args.testOutput.slice(0, 3000)}\nCODE:\n${run.code.slice(0, 6000)}\nTESTS:\n${run.tests.slice(0, 3000)}\nApprove ONLY if tests passed AND acceptance is fully met AND tests are meaningful (not weakened). Return {"approved":true/false,"score":1-10,"notes":"evidence-based verdict + exact remaining fixes"}`);
      const approved = review["approved"] === true && args.testsPassed;
      const verdict = `${approved ? "✅ APPROVED" : "🔁 NOT DONE"} · ${Math.round(Number(review["score"]) || 5)}/10 — ${asStr(review["notes"])}`;
      await db.update(schema.codeRuns).set({ verdict, status: approved ? "done" : "needs-work" }).where(eq(schema.codeRuns.id, run.id));
      await log(ctx, `Code review "${run.title}": ${verdict}`, undefined, "code",
        { kind: "approval_resolved", fromNode: await agentNodeByName(ctx, "Controller"), toNode: "central", taskId: `code-${run.id}` });
      ctx.invalidateQueries();
      return { ok: true, message: verdict };
    },
  }),

  deleteCodeRun: defineAction({
    description: "Deletes a code run and its iterations.",
    request: z.object({ id: z.number() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.codeIterations).where(eq(schema.codeIterations.runId, args.id));
      await db.delete(schema.codeRuns).where(eq(schema.codeRuns.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, message: "Code run deleted." };
    },
  }),
} satisfies ActionsModule;
