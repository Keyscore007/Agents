import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { NeuralBrain } from "./NeuralBrain";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Agent = State["agents"][number];
type Clip = State["clips"][number];
type Tab = "command" | "agents" | "clips" | "code" | "post" | "free";

const STAGES = [
  { key: "idea", label: "Ideas", color: "#9a97b0" },
  { key: "clipping", label: "Clipping", color: "#8b5cf6" },
  { key: "check", label: "Manager Check", color: "#f59e0b" },
  { key: "approved", label: "Approved", color: "#a3e635" },
  { key: "queued", label: "Queued", color: "#38bdf8" },
  { key: "posted", label: "Posted", color: "#ff5c7a" },
];

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function App() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("command");
  const [notice, setNotice] = useState("");
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}), refetchInterval: 4000 });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["state"] });

  const act = useMutation({
    mutationFn: async (fn: () => Promise<{ message: string }>) => fn(),
    onSuccess: (r) => { setNotice(r.message); invalidate(); },
    onError: (e) => setNotice(`⚠️ ${e instanceof Error ? e.message : "Something failed. Try again."}`),
  });
  const run = (fn: () => Promise<{ message: string }>) => act.mutate(fn);
  const busy = act.isPending;

  if (state.isPending) return <Shell><p className="py-16 text-center text-[var(--dim)]">Waking up your agent team…</p></Shell>;
  if (state.error || !state.data) return <Shell><p className="py-16 text-center">Could not load. <button className="underline" onClick={() => state.refetch()}>Retry</button></p></Shell>;
  const d = state.data;
  const counts = STAGES.map((s) => ({ ...s, n: d.clips.filter((c) => c.status === s.key).length }));
  const totalViews = d.clips.reduce((a, c) => a + c.views, 0);

  return (
    <Shell>
      {/* Neural brain network hero — real agents, links and info-transfer pulses */}
      <NeuralBrain d={d} busy={busy} go={setTab} updatedAt={state.dataUpdatedAt} onResync={() => { void state.refetch(); }} />
      <HowToOpen />
      <section aria-label="Pipeline summary">
        <p className="mt-3 text-sm text-[var(--dim)]">Missions · Clips · Code loop · Manager checks. {d.agents.length} agents · {d.teams.length} teams · {d.accounts.length} accounts · {totalViews.toLocaleString("en-IN")} views logged</p>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {counts.map((s) => (
            <button key={s.key} onClick={() => setTab("clips")} aria-label={`${s.label}: ${s.n} clips`}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left">
              <span className="mono text-2xl font-bold" style={{ color: s.color }}>{s.n}</span>
              <span className="block text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">{s.label}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => { setNotice("Scout is scanning live trends… (20-40 sec)"); run(() => api.runResearch({ query: "", scheduled: false })); }}
            className="rounded-full bg-[var(--accent)] px-5 py-3 font-extrabold text-[var(--on-accent)] disabled:opacity-50">
            {busy ? "Agents working…" : "🔎 Run Research Now"}
          </button>
          <button onClick={() => setTab("clips")} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 font-bold">✂️ Clipping Pipeline</button>
          <button onClick={() => setTab("post")} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 font-bold">🚀 Posting Queue ({d.queue.filter((q) => q.status === "queued" || q.status === "posting").length})</button>
        </div>
        {notice && <p role="status" className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">{notice}</p>}
      </section>

      {tab === "command" && <Command d={d} run={run} busy={busy} go={setTab} />}
      {tab === "agents" && <Agents d={d} run={run} busy={busy} />}
      {tab === "clips" && <><Research d={d} run={run} busy={busy} setNotice={setNotice} go={setTab} /><Clips d={d} run={run} busy={busy} setNotice={setNotice} /></>}
      {tab === "code" && <CodeLoop d={d} run={run} busy={busy} setNotice={setNotice} />}
      {tab === "post" && <Post d={d} run={run} busy={busy} setNotice={setNotice} />}
      {tab === "free" && <FreeStack d={d} run={run} busy={busy} setNotice={setNotice} />}

      <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)] pb-safe">
        <div className="mx-auto grid max-w-5xl grid-cols-6">
          {([["command", "⌂", "Command"], ["agents", "🧠", "Agents"], ["clips", "✂️", "Clips"], ["code", "💻", "Code Loop"], ["post", "🚀", "Post"], ["free", "💸", "Free Stack"]] as [Tab, string, string][]).map(([key, icon, label]) => (
            <button key={key} onClick={() => setTab(key)} aria-label={label} aria-current={tab === key}
              className={`py-2 text-center text-[11px] font-bold ${tab === key ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>
              <span className="block text-lg leading-none">{icon}</span>{label}
            </button>
          ))}
        </div>
      </nav>
    </Shell>
  );
}

function HowToOpen() {
  return (
    <details className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <summary className="cursor-pointer text-base font-extrabold" aria-label="How to open this dashboard">📱 How to open this dashboard (Kittu, read this)</summary>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
        <li><b>You are already inside it.</b> This page IS the dashboard — the brain network on top is your agents.</li>
        <li><b>From WhatsApp:</b> tap the Clips Mega Tool card/link Nix sent you. It opens right here. No password, no install.</li>
        <li><b>On PC:</b> open <b>muse.ai</b> in your browser, sign in, and open <b>Clips Mega Tool</b> from your Spaces. Bigger screen = brain looks best.</li>
        <li><b>Use it:</b> tap any agent mind in the brain to open its tasks + dashboard. Bottom buttons switch sections: Command, Agents, Clips, Code Loop, Post, Free Stack.</li>
        <li><b>Bookmark it</b> in Safari/Chrome so you never lose it. If a page looks old, pull to refresh.</li>
      </ol>
    </details>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-5xl px-4 pb-28">{children}</main>
    </div>
  );
}

function Card({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <section className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      {title && <h2 className="mb-3 text-lg font-extrabold">{title}</h2>}
      {children}
    </section>
  );
}

type Run = (fn: () => Promise<{ message: string }>) => void;

function Command({ d, run, busy, go }: { d: State; run: Run; busy: boolean; go: (t: Tab) => void }) {
  const [central, setCentral] = useState<string | null>(null);
  const [niche, setNiche] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAgent, setTaskAgent] = useState("");
  const [memText, setMemText] = useState("");
  const agentName = (id: number | null) => d.agents.find((a) => a.id === id)?.name ?? "System";

  return (
    <>
      <Missions d={d} run={run} busy={busy} />
      <Card title="🤖 Agent team status">
        <div className="grid gap-2 sm:grid-cols-2">
          {d.teams.map((t) => (
            <div key={t.id} className="rounded-xl bg-[var(--surface2)] p-3">
              <p className="font-extrabold" style={{ color: t.color }}>{t.name}</p>
              {d.agents.filter((a) => a.teamId === t.id).map((a) => (
                <p key={a.id} className="mt-1 text-sm">
                  <span className={a.status === "working" ? "text-[var(--accent)]" : "text-[var(--dim)]"}>●</span>{" "}
                  <b>{a.name}</b>{a.isManager ? " 👑" : ""} <span className="text-[var(--dim)]">— {a.role} · {a.status}</span>
                </p>
              ))}
              {d.agents.filter((a) => a.teamId === t.id).length === 0 && <p className="text-sm text-[var(--dim)]">No agents yet.</p>}
            </div>
          ))}
        </div>
        <button onClick={() => go("agents")} className="mt-3 rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">Edit agents &amp; brains →</button>
      </Card>

      <Card title="🧠 Central Brain (controls every agent)">
        <label htmlFor="niche">What should research hunt for? (niche)</label>
        <input {...FIELDS.saveSettings.niche} id="niche" value={niche ?? d.settings.niche} onChange={(e) => setNiche(e.target.value)} />
        <label htmlFor="central" className="mt-3">Central brain rules</label>
        <textarea {...FIELDS.saveSettings.centralBrain} id="central" rows={6} value={central ?? d.settings.centralBrain} onChange={(e) => setCentral(e.target.value)} />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button disabled={busy} className="rounded-full bg-[var(--accent)] px-5 py-2 font-extrabold text-[var(--on-accent)] disabled:opacity-50"
            onClick={() => run(() => api.saveSettings({ centralBrain: central ?? d.settings.centralBrain, niche: niche ?? d.settings.niche, autopilot: d.settings.autopilot }))}>
            Save Brain
          </button>
          <label className="!mb-0 flex items-center gap-2 !text-sm">
            <input type="checkbox" className="!w-auto" checked={d.settings.autopilot} aria-label="Autopilot research every 6 hours"
              onChange={(e) => run(() => api.saveSettings({ centralBrain: central ?? d.settings.centralBrain, niche: niche ?? d.settings.niche, autopilot: e.target.checked }))} />
            Autopilot research (every 6 hours)
          </label>
        </div>
      </Card>

      <Card title="✅ Tasks (agents remember these)">
        <form className="grid gap-2 sm:grid-cols-[1fr_auto_auto]" onSubmit={(e) => { e.preventDefault(); run(() => api.addTask({ agentId: taskAgent ? Number(taskAgent) : null, title: taskTitle.trim(), detail: "" })); setTaskTitle(""); }}>
          <input {...FIELDS.addTask.title} aria-label="New task" placeholder="e.g. Find 5 cricket clip ideas today" required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
          <select aria-label="Assign to agent" value={taskAgent} onChange={(e) => setTaskAgent(e.target.value)} className="sm:w-44">
            <option value="">Any agent</option>
            {d.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <button disabled={busy} className="rounded-full bg-[var(--accent)] px-4 font-extrabold text-[var(--on-accent)]">Assign</button>
        </form>
        <ul className="mt-3 space-y-2">
          {d.tasks.slice(0, 15).map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm">
              <span className="flex-1"><b>{agentName(t.agentId)}</b> · {t.title}{t.detail ? <span className="block text-[var(--dim)]">{t.detail}</span> : null}</span>
              <select aria-label={`Status of ${t.title}`} value={t.status} className="!w-28" onChange={(e) => run(() => api.setTaskStatus({ id: t.id, status: e.target.value }))}>
                <option value="todo">To do</option><option value="doing">Doing</option><option value="done">Done</option>
              </select>
              <button aria-label={`Delete task ${t.title}`} onClick={() => run(() => api.deleteTask({ id: t.id }))} className="px-2 text-[var(--dim)]">✕</button>
            </li>
          ))}
          {d.tasks.length === 0 && <li className="text-sm text-[var(--dim)]">No tasks yet. Assign the first one above.</li>}
        </ul>
      </Card>

      <Card title="💾 Team memory (everything remembered)">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.addMemory({ agentId: null, text: memText.trim() })); setMemText(""); }}>
          <input {...FIELDS.addMemory.text} aria-label="Memory note" placeholder="Teach the team something… e.g. My audience loves cricket + comedy mix" required value={memText} onChange={(e) => setMemText(e.target.value)} />
          <button disabled={busy} className="shrink-0 rounded-full bg-[var(--accent)] px-4 font-extrabold text-[var(--on-accent)]">Remember</button>
        </form>
        <ul className="mt-3 space-y-2 text-sm">
          {d.memory.slice(0, 20).map((m) => (
            <li key={m.id} className="rounded-xl bg-[var(--surface2)] px-3 py-2">
              <span className="mono text-[11px] uppercase text-[var(--accent)]">{m.kind}</span>{" "}
              <b>{agentName(m.agentId)}</b> · {m.text}
              <span className="block text-xs text-[var(--dim)]">{fmt(m.createdAt)}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="🎬 Inspiration — the system you showed me">
        <p className="text-sm text-[var(--dim)]">Central brain + manager checking before posting + research &amp; clipping on autopilot. That is exactly how your team above is built — with your own name on it.</p>
        <div className="relative mx-auto mt-3 h-[480px] max-w-[340px] overflow-hidden rounded-2xl bg-black">
          <iframe title="Reference reel" src="https://www.instagram.com/reel/DgztzocP66s/embed/" loading="lazy" scrolling="no"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full border-0" />
        </div>
        <a href="https://www.instagram.com/reel/DgztzocP66s/" target="_blank" rel="noopener" className="mt-2 inline-block text-sm font-bold text-[var(--accent)] underline">Watch on Instagram ↗</a>
      </Card>
    </>
  );
}

function Agents({ d, run, busy }: { d: State; run: Run; busy: boolean }) {
  const [editing, setEditing] = useState<Agent | "new" | null>(null);
  const [teamEdit, setTeamEdit] = useState<number | "new" | null>(null);
  return (
    <>
      {d.teams.map((t) => (
        <Card key={t.id} title={`${t.name}`}>
          <p className="text-sm text-[var(--dim)]"><b className="text-[var(--text)]">Team brain:</b> {t.brain || "(empty — tap Edit)"}</p>
          <div className="mt-2 flex gap-2">
            <button onClick={() => setTeamEdit(t.id)} className="rounded-full border border-[var(--border)] px-3 py-1 text-sm font-bold">Edit team brain</button>
            <button disabled={busy} onClick={() => run(() => api.deleteTeam({ id: t.id }))} className="rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--coral)]">Delete team</button>
          </div>
          {teamEdit === t.id && <TeamForm d={d} teamId={t.id} run={run} busy={busy} close={() => setTeamEdit(null)} />}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {d.agents.filter((a) => a.teamId === t.id).map((a) => (
              <div key={a.id} className="rounded-xl bg-[var(--surface2)] p-3">
                <p className="font-extrabold">{a.isManager ? "👑 " : "🤖 "}{a.name} <span className="mono text-[11px] uppercase text-[var(--accent)]">{a.status}</span></p>
                <p className="text-sm text-[var(--dim)]">{a.role}</p>
                <p className="mt-1 line-clamp-3 text-sm">{a.brain}</p>
                {a.memory && <p className="mt-1 text-sm text-[var(--dim)]">💾 {a.memory}</p>}
                <div className="mt-2 flex gap-2">
                  <button onClick={() => setEditing(a)} className="rounded-full border border-[var(--border)] px-3 py-1 text-sm font-bold">Edit brain</button>
                  <button disabled={busy} onClick={() => run(() => api.deleteAgent({ id: a.id }))} className="rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--coral)]">Delete</button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ))}
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={() => setEditing("new")} className="rounded-full bg-[var(--accent)] px-5 py-3 font-extrabold text-[var(--on-accent)]">＋ New Agent</button>
        <button onClick={() => setTeamEdit("new")} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 font-bold">＋ New Team</button>
      </div>
      {teamEdit === "new" && <Card title="New team"><TeamForm d={d} teamId={null} run={run} busy={busy} close={() => setTeamEdit(null)} /></Card>}
      {editing && (
        <Card title={editing === "new" ? "New agent" : `Edit ${editing.name}`}>
          <AgentForm d={d} agent={editing === "new" ? null : editing} run={run} busy={busy} close={() => setEditing(null)} />
        </Card>
      )}
    </>
  );
}

function TeamForm({ d, teamId, run, busy, close }: { d: State; teamId: number | null; run: Run; busy: boolean; close: () => void }) {
  const team = d.teams.find((t) => t.id === teamId);
  const [name, setName] = useState(team?.name ?? "");
  const [brain, setBrain] = useState(team?.brain ?? "");
  const [color, setColor] = useState(team?.color ?? "#84cc16");
  return (
    <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.saveTeam({ id: teamId, name, brain, color })); close(); }}>
      <div><label htmlFor={`tn-${teamId}`}>Team name</label><input {...FIELDS.saveTeam.name} id={`tn-${teamId}`} value={name} onChange={(e) => setName(e.target.value)} required /></div>
      <div><label htmlFor={`tb-${teamId}`}>Team brain (how this group thinks)</label><textarea {...FIELDS.saveTeam.brain} id={`tb-${teamId}`} rows={4} value={brain} onChange={(e) => setBrain(e.target.value)} /></div>
      <div><label htmlFor={`tc-${teamId}`}>Color</label><input id={`tc-${teamId}`} type="color" value={color} onChange={(e) => setColor(e.target.value)} className="!w-20 !p-1" /></div>
      <div className="flex gap-2"><button disabled={busy} className="rounded-full bg-[var(--accent)] px-4 py-2 font-extrabold text-[var(--on-accent)]">Save team</button>
      <button type="button" onClick={close} className="rounded-full border border-[var(--border)] px-4 py-2 font-bold">Cancel</button></div>
    </form>
  );
}

function AgentForm({ d, agent, run, busy, close }: { d: State; agent: Agent | null; run: Run; busy: boolean; close: () => void }) {
  const [name, setName] = useState(agent?.name ?? "");
  const [role, setRole] = useState(agent?.role ?? "");
  const [teamId, setTeamId] = useState(agent?.teamId ?? d.teams[0]?.id ?? 1);
  const [brain, setBrain] = useState(agent?.brain ?? "");
  const [memory, setMemory] = useState(agent?.memory ?? "");
  const [isManager, setIsManager] = useState(agent?.isManager ?? false);
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.saveAgent({ id: agent?.id ?? null, teamId, name, role, brain, memory, status: agent?.status ?? "idle", isManager })); close(); }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><label htmlFor="an">Agent name</label><input {...FIELDS.saveAgent.name} id="an" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Meme Master" /></div>
        <div><label htmlFor="at">Team</label><select id="at" value={teamId} onChange={(e) => setTeamId(Number(e.target.value))}>{d.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
      </div>
      <div><label htmlFor="ar">Task role</label><input {...FIELDS.saveAgent.role} id="ar" value={role} onChange={(e) => setRole(e.target.value)} placeholder="What is this agent's job?" /></div>
      <div><label htmlFor="ab">Brain (instructions this agent always follows)</label><textarea {...FIELDS.saveAgent.brain} id="ab" rows={5} value={brain} onChange={(e) => setBrain(e.target.value)} placeholder="You are… Your job is… Always… Never…" /></div>
      <div><label htmlFor="am">Memory (things only this agent remembers)</label><textarea {...FIELDS.saveAgent.memory} id="am" rows={3} value={memory} onChange={(e) => setMemory(e.target.value)} /></div>
      <label className="flex items-center gap-2 !text-sm"><input type="checkbox" className="!w-auto" checked={isManager} onChange={(e) => setIsManager(e.target.checked)} /> Manager (can approve / reject)</label>
      <div className="flex gap-2"><button disabled={busy} className="rounded-full bg-[var(--accent)] px-4 py-2 font-extrabold text-[var(--on-accent)]">Save agent</button>
      <button type="button" onClick={close} className="rounded-full border border-[var(--border)] px-4 py-2 font-bold">Cancel</button></div>
    </form>
  );
}

function Research({ d, run, busy, setNotice, go }: { d: State; run: Run; busy: boolean; setNotice: (s: string) => void; go: (t: Tab) => void }) {
  const [query, setQuery] = useState("");
  return (
    <>
      <Card title="🔎 Research Team — live trend hunt">
        <p className="text-sm text-[var(--dim)]">Scout scans the live web for what is viral now in your niche, Trend Hunter finds the angle. Autopilot repeats this every 6 hours{!d.settings.autopilot && " (currently OFF — turn it on in Command)"}.</p>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setNotice("Scout is scanning live trends… (20-40 sec)"); run(() => api.runResearch({ query: query.trim(), scheduled: false })); }}>
          <input {...FIELDS.runResearch.query} aria-label="Research topic" placeholder={`Leave empty for your niche: ${d.settings.niche}`} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button disabled={busy} className="shrink-0 rounded-full bg-[var(--accent)] px-5 font-extrabold text-[var(--on-accent)] disabled:opacity-50">{busy ? "Hunting…" : "Hunt Trends"}</button>
        </form>
      </Card>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {d.trends.map((t) => (
          <article key={t.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="mono text-[11px] uppercase text-[var(--accent)]">{fmt(t.createdAt)} · {t.sourceName ?? "web"}</p>
            <h3 className="mt-1 text-lg font-extrabold leading-snug">{t.topic}</h3>
            <p className="mt-1 text-sm"><b>Why hot:</b> {t.why}</p>
            <p className="mt-1 text-sm"><b>Our angle:</b> {t.angle}</p>
            <p className="mt-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm font-bold">🎯 Hook: “{t.hook}”</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busy} onClick={() => { run(() => api.trendToClip({ trendId: t.id })); go("clips"); }} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]">✂️ Make Clip</button>
              {t.sourceUrl && <a href={t.sourceUrl} target="_blank" rel="noopener" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">Source ↗</a>}
              <button disabled={busy} onClick={() => run(() => api.deleteTrend({ id: t.id }))} aria-label={`Delete trend ${t.topic}`} className="rounded-full border border-[var(--border)] px-3 py-2 text-sm text-[var(--coral)]">✕</button>
            </div>
          </article>
        ))}
      </div>
      {d.trends.length === 0 && <Card><p className="text-[var(--dim)]">No trends yet. Tap <b className="text-[var(--text)]">Hunt Trends</b> — Scout will bring live topics with sources.</p></Card>}
    </>
  );
}

function Clips({ d, run, busy, setNotice }: { d: State; run: Run; busy: boolean; setNotice: (s: string) => void }) {
  const [title, setTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [filter, setFilter] = useState("all");
  const shown = d.clips.filter((c) => filter === "all" || c.status === filter);
  return (
    <>
      <Card title="✂️ Add a clip idea / source video">
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.saveClip({ id: null, title: title.trim(), sourceUrl: sourceUrl.trim(), notes: notes.trim(), status: "idea", views: 0 })); setTitle(""); setSourceUrl(""); setNotes(""); }}>
          <input {...FIELDS.saveClip.title} aria-label="Clip title or topic" placeholder="Clip title / topic — e.g. Last-ball six, crowd goes mad" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <input {...FIELDS.saveClip.sourceUrl} aria-label="Source video link" placeholder="Source video link (YouTube / Instagram) — optional" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} />
          <textarea {...FIELDS.saveClip.notes} aria-label="Notes for clipping team" placeholder="Notes for the clipping team: which moment, what feeling, your angle…" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          <button disabled={busy} className="justify-self-start rounded-full bg-[var(--accent)] px-5 py-2 font-extrabold text-[var(--on-accent)]">＋ Add to Pipeline</button>
        </form>
        <div className="mt-4 flex flex-wrap gap-2">
          {[{ key: "all", label: "All" }, ...STAGES].map((s) => (
            <button key={s.key} onClick={() => setFilter(s.key)} aria-pressed={filter === s.key}
              className={`rounded-full px-3 py-1 text-sm font-bold ${filter === s.key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)]"}`}>{s.label}</button>
          ))}
        </div>
      </Card>
      <div className="mt-4 grid gap-3">
        {shown.map((c) => <ClipCard key={c.id} c={c} d={d} run={run} busy={busy} setNotice={setNotice} />)}
        {shown.length === 0 && <Card><p className="text-[var(--dim)]">Nothing here yet. Add an idea above, or send a trend from Research.</p></Card>}
      </div>
    </>
  );
}

function ClipCard({ c, d, run, busy, setNotice }: { c: Clip; d: State; run: Run; busy: boolean; setNotice: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [when, setWhen] = useState("");
  const [views, setViews] = useState(String(c.views));
  const stage = STAGES.find((s) => s.key === c.status);
  const pack = `${c.title}\n\nHOOK (first 2 sec): ${c.hook}\n\nCAPTION:\n${c.caption}\n\n${c.hashtags}\n\nEDIT CHECKLIST:\n${c.checklist}\n\nSource: ${c.sourceUrl}`;
  return (
    <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <h3 className="font-extrabold leading-snug">{c.title}</h3>
          <p className="mono text-[11px] uppercase" style={{ color: stage?.color ?? "#9a97b0" }}>● {stage?.label ?? c.status} · {fmt(c.createdAt)}{c.views ? ` · ${c.views.toLocaleString("en-IN")} views` : ""}</p>
        </div>
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="rounded-full border border-[var(--border)] px-3 py-1 text-sm font-bold">{open ? "Hide" : "Open"}</button>
      </div>
      {c.hook && <p className="mt-2 rounded-xl bg-[var(--surface2)] px-3 py-2 text-sm font-bold">🎯 “{c.hook}”</p>}
      {c.verdict && <p className="mt-2 text-sm">{c.verdict}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={busy} onClick={() => { setNotice("Clipping team is writing the plan…"); run(() => api.makeClipPlan({ clipId: c.id })); }}
          className="rounded-full bg-[var(--violet)] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50">🧠 Make Clip Plan</button>
        <button disabled={busy || !c.caption} onClick={() => { setNotice("Controller is checking this clip…"); run(() => api.managerCheck({ clipId: c.id })); }}
          className="rounded-full bg-[var(--amber)] px-4 py-2 text-sm font-extrabold text-black disabled:opacity-50">👑 Manager Check</button>
        <button disabled={!c.caption} onClick={() => { void navigator.clipboard?.writeText(pack).then(() => setNotice("📋 Full clip pack copied — paste anywhere.")); }}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold disabled:opacity-50">📋 Copy Pack</button>
        <button disabled={busy} onClick={() => run(() => api.deleteClip({ id: c.id }))} aria-label={`Delete clip ${c.title}`} className="rounded-full border border-[var(--border)] px-3 py-2 text-sm text-[var(--coral)]">✕</button>
      </div>
      {open && (
        <div className="mt-3 grid gap-2 text-sm">
          {c.sourceUrl && <p>Source: <a href={c.sourceUrl} target="_blank" rel="noopener" className="font-bold text-[var(--accent)] underline">open ↗</a></p>}
          {c.notes && <p className="whitespace-pre-wrap"><b>Notes:</b> {c.notes}</p>}
          {c.caption && <p className="whitespace-pre-wrap rounded-xl bg-[var(--surface2)] p-3"><b>Caption:</b>{"\n"}{c.caption}{"\n\n"}{c.hashtags}</p>}
          {c.checklist && <p className="whitespace-pre-wrap rounded-xl bg-[var(--surface2)] p-3"><b>Edit checklist:</b>{"\n"}{c.checklist}</p>}
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <select aria-label="Queue for account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Queue for account…</option>
              {d.accounts.map((a) => <option key={a.id} value={a.id}>{a.platform === "youtube" ? "▶️" : "📸"} {a.handle}</option>)}
            </select>
            <input aria-label="Scheduled date and time" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={busy || !accountId} onClick={() => run(() => api.queueClip({ clipId: c.id, accountId: Number(accountId), scheduledAt: when }))}
              className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)] disabled:opacity-50">🚀 Add to Posting Queue</button>
            {d.accounts.length === 0 && <span className="text-[var(--dim)]">Add an account in the Post tab first.</span>}
          </div>
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.saveClip({ id: c.id, title: c.title, sourceUrl: c.sourceUrl, notes: c.notes, status: c.status, views: Math.max(0, Number(views) || 0) })); }}>
            <label htmlFor={`views-${c.id}`} className="!mb-0">Views</label>
            <input id={`views-${c.id}`} type="number" min={0} value={views} onChange={(e) => setViews(e.target.value)} className="!w-32" />
            <button disabled={busy} className="rounded-full border border-[var(--border)] px-3 py-1 text-sm font-bold">Save views</button>
          </form>
          <div>
            <label htmlFor={`stage-${c.id}`}>Move stage manually</label>
            <select id={`stage-${c.id}`} value={c.status} className="sm:w-56" onChange={(e) => run(() => api.saveClip({ id: c.id, title: c.title, sourceUrl: c.sourceUrl, notes: c.notes, status: e.target.value, views: c.views }))}>
              {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
        </div>
      )}
    </article>
  );
}

function Post({ d, run, busy, setNotice }: { d: State; run: Run; busy: boolean; setNotice: (s: string) => void }) {
  const [platform, setPlatform] = useState("instagram");
  const [handle, setHandle] = useState("");
  const [niche, setNiche] = useState("");
  const [times, setTimes] = useState("");
  const clipOf = (id: number) => d.clips.find((c) => c.id === id);
  const accOf = (id: number) => d.accounts.find((a) => a.id === id);

  const exportAll = () => {
    const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "clips-mega-tool-export.json"; a.click();
    URL.revokeObjectURL(url);
    setNotice("⬇️ Full data exported as JSON (for GitHub / backup).");
  };

  return (
    <>
      <Card title="📱 Your accounts (YouTube + Instagram)">
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => api.saveAccount({ id: null, platform, handle: handle.trim(), niche, times, statusNote: "Not connected yet" })); setHandle(""); setNiche(""); setTimes(""); }}>
          <select aria-label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            <option value="instagram">📸 Instagram</option><option value="youtube">▶️ YouTube</option>
          </select>
          <input {...FIELDS.saveAccount.handle} aria-label="Account handle" placeholder="@handle or channel name" value={handle} onChange={(e) => setHandle(e.target.value)} required />
          <input {...FIELDS.saveAccount.niche} aria-label="Account niche" placeholder="Niche — e.g. cricket clips" value={niche} onChange={(e) => setNiche(e.target.value)} />
          <input {...FIELDS.saveAccount.times} aria-label="Posting times" placeholder="Posting times — e.g. 12 PM, 7 PM daily" value={times} onChange={(e) => setTimes(e.target.value)} />
          <button disabled={busy} className="justify-self-start rounded-full bg-[var(--accent)] px-5 py-2 font-extrabold text-[var(--on-accent)]">＋ Add Account</button>
        </form>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {d.accounts.map((a) => (
            <div key={a.id} className="rounded-xl bg-[var(--surface2)] p-3">
              <p className="font-extrabold">{a.platform === "youtube" ? "▶️" : "📸"} {a.handle}</p>
              <p className="text-sm text-[var(--dim)]">{a.niche || "No niche set"}{a.times ? ` · ${a.times}` : ""}</p>
              <p className="text-sm">Connection: <b>{a.statusNote}</b></p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => run(() => api.saveAccount({ id: a.id, platform: a.platform, handle: a.handle, niche: a.niche, times: a.times, statusNote: a.statusNote === "Connected ✅" ? "Not connected yet" : "Connected ✅" }))}
                  className="rounded-full border border-[var(--border)] px-3 py-1 text-sm font-bold">{a.statusNote === "Connected ✅" ? "Mark not connected" : "Mark connected"}</button>
                <button disabled={busy} onClick={() => run(() => api.deleteAccount({ id: a.id }))} aria-label={`Delete account ${a.handle}`} className="rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--coral)]">Delete</button>
              </div>
            </div>
          ))}
          {d.accounts.length === 0 && <p className="text-sm text-[var(--dim)]">No accounts yet. Add every YouTube channel + Instagram page the team should post to.</p>}
        </div>
        <div className="mt-3 rounded-xl border border-[var(--amber)] p-3 text-sm">
          <b>⚡ Honest auto-post status:</b> research, clip plans, manager checks and the queue run automatically, free. Final posting needs each account connected to Nix — Instagram connection was looping last check, so finish that connect step, then use <b>“Ask Nix to Post”</b> on any queued clip. Until then, <b>Copy Pack</b> + post manually in 30 seconds, then mark Posted with the link.
        </div>
      </Card>

      <Card title="🚀 Posting queue">
        <div className="grid gap-2">
          {d.queue.map((q) => {
            const clip = clipOf(q.clipId); const acc = accOf(q.accountId);
            if (!clip || !acc) return null;
            return <QueueRow key={q.id} q={q} clip={clip} accHandle={`${acc.platform === "youtube" ? "▶️" : "📸"} ${acc.handle}`} run={run} busy={busy} setNotice={setNotice} />;
          })}
          {d.queue.length === 0 && <p className="text-sm text-[var(--dim)]">Queue empty. Approve a clip, open it in Clips, and add it here for an account.</p>}
        </div>
        <button onClick={exportAll} className="mt-4 rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">⬇️ Export all data (JSON for GitHub/backup)</button>
      </Card>
    </>
  );
}

function QueueRow({ q, clip, accHandle, run, busy, setNotice }: { q: State["queue"][number]; clip: Clip; accHandle: string; run: Run; busy: boolean; setNotice: (s: string) => void }) {
  const [postUrl, setPostUrl] = useState(q.postUrl);
  const pack = `${clip.title}\n\n${clip.caption}\n\n${clip.hashtags}`;
  return (
    <div className="rounded-xl bg-[var(--surface2)] p-3">
      <p className="font-extrabold">{clip.title}</p>
      <p className="text-sm text-[var(--dim)]">{accHandle} · {q.scheduledAt ? `⏰ ${q.scheduledAt.replace("T", " ")}` : "Post ASAP"} · <b className="text-[var(--text)]">{q.status}</b></p>
      {q.note && <p className="mt-1 text-sm">{q.note}</p>}
      {q.postUrl && <a href={q.postUrl} target="_blank" rel="noopener" className="text-sm font-bold text-[var(--accent)] underline">View post ↗</a>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button disabled={busy || q.status === "posting" || q.status === "posted"} onClick={() => run(() => api.askNixToPost({ queueId: q.id }))}
          className="rounded-full bg-[var(--coral)] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50">🤖 Ask Nix to Post</button>
        <button onClick={() => { void navigator.clipboard?.writeText(pack).then(() => setNotice("📋 Caption pack copied.")); }}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">📋 Copy Caption</button>
        <button disabled={busy} onClick={() => run(() => api.deleteQueue({ id: q.id }))} aria-label={`Remove ${clip.title} from queue`} className="rounded-full border border-[var(--border)] px-3 py-2 text-sm text-[var(--coral)]">✕</button>
      </div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.setQueueStatus({ id: q.id, status: "posted", postUrl: postUrl.trim(), note: q.note })); }}>
        <input {...FIELDS.setQueueStatus.postUrl} aria-label="Posted link" placeholder="Paste post link after posting…" value={postUrl} onChange={(e) => setPostUrl(e.target.value)} />
        <button disabled={busy} className="shrink-0 rounded-full bg-[var(--accent)] px-4 font-extrabold text-[var(--on-accent)]">Mark Posted</button>
      </form>
    </div>
  );
}

const PROVIDER_INFO: Record<string, { name: string; getKey: string; limits: string; source: string }> = {
  gemini: {
    name: "Google Gemini (free tier)",
    getKey: "Free key: Google AI Studio → API Keys → Create API key (no card).",
    limits: "Flash-Lite models ≈500 requests/day free; Flash ≈20/day. Limits are per project, reset midnight Pacific. Honest catch: free-tier prompts may be used by Google to improve its products — don't send private stuff.",
    source: "https://apifreellm.com/en/providers/google",
  },
  groq: {
    name: "Groq (free plan, super fast)",
    getKey: "Free key: Groq Console → API Keys (no card for free plan).",
    limits: "gpt-oss-120b ≈30 req/min, up to ~1,000 req/day, ~200K tokens/day (Dec 2026 readings vary — check your console Limits page). Open-weight models only.",
    source: "https://www.aimastery.page/guides/free-llm-apis-free-tier-limits",
  },
  openrouter: {
    name: "OpenRouter (:free models)",
    getKey: "Free key: OpenRouter → Keys. Use model openrouter/free (auto-picks a free model).",
    limits: "20 req/min and 50 requests/day total on free models. (1,000/day only after ever buying $10 credits — we stay ₹0, so plan for 50.) Free roster changes often.",
    source: "https://humanrank.ai/best/free-llm-apis/",
  },
  muse: {
    name: "Muse built-in (already free here)",
    getKey: "No key needed. This is the safety net so the tool works before you add keys.",
    limits: "Included with this app at no extra cost. Router uses it last, after your free API quotas.",
    source: "",
  },
};

function FreeStack({ d, run, busy, setNotice }: { d: State; run: Run; busy: boolean; setNotice: (s: string) => void }) {
  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ ...d, providers: d.providers.map((p) => ({ ...p, keyHint: undefined })) }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "clips-mega-tool-export.json"; a.click();
    URL.revokeObjectURL(url);
    setNotice("⬇️ Exported (keys are never included).");
  };
  return (
    <>
      <Card title="💸 100% Free Stack — ₹0 design">
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          <div className="rounded-xl bg-[var(--surface2)] p-3"><b>🧠 Brains:</b> Gemini free + Groq free + OpenRouter free models, routed by task. Muse built-in as final fallback. No paid model anywhere.</div>
          <div className="rounded-xl bg-[var(--surface2)] p-3"><b>🏠 Hosting:</b> this app runs here free. Want your own site? GitHub (free repo) + Vercel (free Hobby) — steps below.</div>
          <div className="rounded-xl bg-[var(--surface2)] p-3"><b>🗄️ Database/storage:</b> built-in here free. On Vercel path: Neon/Supabase free Postgres + Vercel Blob free tier.</div>
          <div className="rounded-xl bg-[var(--surface2)] p-3"><b>🔀 Router:</b> Research / Clip / Manager tasks try providers in priority order. Quota finished or error → automatically next free model. Every switch is logged in team memory.</div>
        </div>
        <p className="mt-3 rounded-xl border border-[var(--amber)] p-3 text-sm">
          <b>Honest free limits:</b> free quotas are daily and can change anytime; when all free quotas end, agents pause till reset (or Muse fallback answers). Free models are strong but not unlimited — that's why we rotate 3 providers. Posting still needs your YouTube/Instagram accounts connected; no free API posts to your accounts without that.
        </p>
      </Card>

      {d.providers.map((p) => <ProviderCard key={p.id} p={p} run={run} busy={busy} />)}

      <Card title="🌐 Free GitHub + Vercel path (your own website, ₹0)">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Create a free GitHub account → new repository <b>clips-mega-tool</b>.</li>
          <li>Ask Nix: “export this project as files for GitHub” — or tap Export below for your data/brains backup.</li>
          <li>On Vercel (free Hobby plan): Add New Project → import the GitHub repo → Deploy. Every GitHub push auto-deploys.</li>
          <li>Add free database: Neon or Supabase free Postgres; paste its connection string in Vercel → Settings → Environment Variables.</li>
          <li>Add your free keys as environment variables there too (GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY) — never commit keys to GitHub.</li>
          <li>Free cron: Vercel Cron (Hobby limits apply) or GitHub Actions schedule hitting your research endpoint every few hours.</li>
        </ol>
        <button onClick={exportAll} className="mt-3 rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">⬇️ Export brains + data (JSON, no keys)</button>
      </Card>
    </>
  );
}

function ProviderCard({ p, run, busy }: { p: State["providers"][number]; run: Run; busy: boolean }) {
  const info = PROVIDER_INFO[p.provider] ?? { name: p.provider, getKey: "", limits: "", source: "" };
  const [model, setModel] = useState(p.model);
  const [apiKey, setApiKey] = useState("");
  const [quota, setQuota] = useState(String(p.dailyQuota));
  const [priority, setPriority] = useState(String(p.priority));
  const [enabled, setEnabled] = useState(p.enabled);
  const [tasks, setTasks] = useState<string[]>(p.tasks.split(",").map((t) => t.trim()).filter(Boolean));
  const pct = p.dailyQuota > 0 ? Math.min(100, Math.round((p.usedToday / p.dailyQuota) * 100)) : 0;
  const toggleTask = (t: string) => setTasks(tasks.includes(t) ? tasks.filter((x) => x !== t) : [...tasks, t]);
  return (
    <Card title={`${p.provider === "muse" ? "🛟" : "🔑"} ${info.name}`}>
      <p className="text-sm text-[var(--dim)]">{info.getKey}</p>
      <p className="mt-1 text-sm">{info.limits}{info.source && <> <a href={info.source} target="_blank" rel="noopener" className="font-bold text-[var(--accent)] underline">source ↗</a></>}</p>
      <div className="mt-3">
        <div className="flex justify-between text-sm"><span>Today's free quota used</span><b className="mono">{p.usedToday}{p.dailyQuota ? ` / ${p.dailyQuota}` : " (no cap set)"}</b></div>
        <div className="mt-1 h-3 overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${info.name} quota used`}>
          <div className="h-full rounded-full" style={{ width: `${p.dailyQuota ? pct : 4}%`, background: pct > 85 ? "var(--coral)" : "var(--accent)" }} />
        </div>
        {p.dailyQuota > 0 && p.usedToday >= p.dailyQuota && <p className="mt-1 text-sm text-[var(--coral)]">Quota finished today — router will skip to the next free model automatically.</p>}
        {p.lastError && <p className="mt-1 text-sm text-[var(--coral)]">Last error: {p.lastError}</p>}
      </div>
      <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.saveProvider({ id: p.id, model, apiKey, tasks: tasks.join(","), dailyQuota: Math.max(0, Number(quota) || 0), priority: Math.min(99, Math.max(1, Number(priority) || 5)), enabled })); setApiKey(""); }}>
        <div className="grid gap-2 sm:grid-cols-2">
          <div><label htmlFor={`model-${p.id}`}>Model</label><input {...FIELDS.saveProvider.model} id={`model-${p.id}`} value={model} onChange={(e) => setModel(e.target.value)} /></div>
          {p.provider !== "muse" && (
            <div><label htmlFor={`key-${p.id}`}>Your free API key {p.hasKey ? `(saved ${p.keyHint} — paste to replace)` : "(not added yet)"}</label>
              <input {...FIELDS.saveProvider.apiKey} id={`key-${p.id}`} type="password" autoComplete="off" placeholder={p.hasKey ? "•••••••• (saved on server)" : "Paste free key here"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} /></div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-bold text-[var(--dim)]">Used for:</span>
          {(["research", "clip", "manager", "general", "code"] as const).map((t) => (
            <label key={t} className="!mb-0 flex items-center gap-1 !text-sm capitalize">
              <input type="checkbox" className="!w-auto" checked={tasks.includes(t)} onChange={() => toggleTask(t)} aria-label={`${info.name} for ${t}`} /> {t}
            </label>
          ))}
          <label className="!mb-0 flex items-center gap-1 !text-sm"><input type="checkbox" className="!w-auto" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} aria-label={`Enable ${info.name}`} /> Enabled</label>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:w-80">
          <div><label htmlFor={`quota-${p.id}`}>Daily quota (0 = no cap)</label><input id={`quota-${p.id}`} type="number" min={0} value={quota} onChange={(e) => setQuota(e.target.value)} /></div>
          <div><label htmlFor={`prio-${p.id}`}>Priority (1 = first)</label><input id={`prio-${p.id}`} type="number" min={1} max={99} value={priority} onChange={(e) => setPriority(e.target.value)} /></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]">Save</button>
          <button type="button" disabled={busy} onClick={() => run(() => api.testProvider({ id: p.id }))} className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">▶ Test free model</button>
          {p.hasKey && <button type="button" disabled={busy} onClick={() => run(() => api.clearProviderKey({ id: p.id }))} className="rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--coral)]">Remove key</button>}
        </div>
      </form>
    </Card>
  );
}

function Missions({ d, run, busy }: { d: State; run: Run; busy: boolean }) {
  const [goal, setGoal] = useState("");
  const [acceptance, setAcceptance] = useState("");
  return (
    <Card title="🎯 Give the team ANY task">
      <p className="text-sm text-[var(--dim)]">Manager brain breaks it into steps, specialist agents execute with their brains + shared memory, reviewer checks the result. Clips, coding, research, planning — one system.</p>
      <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.createMission({ goal: goal.trim(), acceptance: acceptance.trim() })); setGoal(""); setAcceptance(""); }}>
        <input {...FIELDS.createMission.goal} aria-label="Mission goal" placeholder="Goal — e.g. Plan 7 days of cricket clips for my 2 accounts" value={goal} onChange={(e) => setGoal(e.target.value)} required />
        <input {...FIELDS.createMission.acceptance} aria-label="Acceptance criteria" placeholder="Done means… (acceptance criteria) — e.g. 7 hooks + captions + posting times" value={acceptance} onChange={(e) => setAcceptance(e.target.value)} />
        <button disabled={busy} className="justify-self-start rounded-full bg-[var(--accent)] px-5 py-2 font-extrabold text-[var(--on-accent)] disabled:opacity-50">🧠 Manager: Plan It</button>
      </form>
      <div className="mt-4 grid gap-3">
        {d.missions.map((m) => (
          <article key={m.id} className="rounded-xl bg-[var(--surface2)] p-3">
            <p className="font-extrabold">{m.goal}</p>
            <p className="mono text-[11px] uppercase text-[var(--accent)]">● {m.status} · {fmt(m.createdAt)}</p>
            {m.acceptance && <p className="text-sm text-[var(--dim)]">Done means: {m.acceptance}</p>}
            <ol className="mt-2 space-y-2">
              {d.missionSteps.filter((st) => st.missionId === m.id).map((st, i) => (
                <li key={st.id} className="rounded-lg bg-[var(--surface)] p-2 text-sm">
                  <b>{i + 1}. {st.agentName}</b> — {st.title} <span className="mono text-[11px] uppercase text-[var(--accent)]">{st.status}</span>
                  {st.detail && <span className="block text-[var(--dim)]">{st.detail}</span>}
                  {st.result && <span className="mt-1 block whitespace-pre-wrap">{st.result}</span>}
                </li>
              ))}
            </ol>
            {m.verdict && <p className="mt-2 text-sm font-bold">{m.verdict}</p>}
            <div className="mt-2 flex gap-2">
              <button disabled={busy} onClick={() => run(() => api.runMission({ missionId: m.id }))} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)] disabled:opacity-50">▶ Run Mission (all steps + review)</button>
              <button disabled={busy} onClick={() => run(() => api.deleteMission({ id: m.id }))} aria-label={`Delete mission ${m.goal}`} className="rounded-full border border-[var(--border)] px-3 py-2 text-sm text-[var(--coral)]">✕</button>
            </div>
          </article>
        ))}
        {d.missions.length === 0 && <p className="text-sm text-[var(--dim)]">No missions yet. Give the first task above.</p>}
      </div>
    </Card>
  );
}

// Runs AI-written JS + tests in a sandboxed iframe (no same-origin access), returns real output.
function runTestsSandbox(code: string, tests: string): Promise<{ pass: boolean; output: string }> {
  return new Promise((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.style.display = "none";
    const timer = setTimeout(() => { cleanup(); resolve({ pass: false, output: "TIMEOUT after 5s (infinite loop?)" }); }, 5000);
    const cleanup = () => { clearTimeout(timer); window.removeEventListener("message", onMsg); iframe.remove(); };
    const onMsg = (e: MessageEvent) => {
      const data = e.data as { __clipsTest?: boolean; pass?: boolean; output?: string };
      if (!data || data.__clipsTest !== true) return;
      cleanup();
      resolve({ pass: data.pass === true, output: String(data.output ?? "") });
    };
    window.addEventListener("message", onMsg);
    const harness = `
      const __results = [];
      function __fmt(v){ try { return JSON.stringify(v); } catch(e){ return String(v); } }
      function assertEqual(a,b,name){ const ok = __fmt(a)===__fmt(b); __results.push((ok?"PASS ":"FAIL ")+name+(ok?"":" — expected "+__fmt(b)+", got "+__fmt(a))); }
      function assertTrue(c,name){ __results.push((c?"PASS ":"FAIL ")+name); }
      function assertThrows(fn,name){ try{ fn(); __results.push("FAIL "+name+" — did not throw"); }catch(e){ __results.push("PASS "+name); } }
      try {
        ${code}
        ;
        ${tests}
      } catch (e) {
        __results.push("ERROR: " + (e && e.message ? e.message : String(e)));
      }
      const __pass = __results.length>0 && __results.every(r=>r.startsWith("PASS"));
      parent.postMessage({__clipsTest:true, pass:__pass, output:__results.join("\\n") || "No tests ran"}, "*");
    `;
    iframe.srcdoc = `<!doctype html><script>${harness.replace(/<\/script>/g, "<\\/script>")}<\/script>`;
    document.body.appendChild(iframe);
  });
}

function CodeLoop({ d, run, busy, setNotice }: { d: State; run: Run; busy: boolean; setNotice: (s: string) => void }) {
  const [title, setTitle] = useState("");
  const [task, setTask] = useState("");
  const [acceptance, setAcceptance] = useState("");
  const [maxIter, setMaxIter] = useState(5);
  const [looping, setLooping] = useState<number | null>(null);
  const [liveLog, setLiveLog] = useState("");

  const runLoop = async (runId: number) => {
    setLooping(runId);
    let log = "";
    let testOutput = "";
    let passed = false;
    try {
      for (let i = 1; i <= maxIter; i++) {
        setNotice(`💻 Iteration ${i}/${maxIter}: coder agent writing${i > 1 ? " fix from test errors" : ""}…`);
        const gen = await api.generateCode({ runId, iteration: i, testOutput });
        if (!gen.ok) { log += `\nIteration ${i}: ${gen.message}`; break; }
        log += `\n— Iteration ${i} —\n${gen.explanation}\nDiff: ${gen.diffSummary}`;
        setLiveLog(log);
        const res = await runTestsSandbox(gen.code, gen.tests);
        testOutput = res.output;
        log += `\nTests:\n${res.output}\n${res.pass ? "✅ ALL TESTS PASS" : "❌ Tests failing — feeding errors back to coder"}`;
        setLiveLog(log);
        const current = d.codeRuns.find((c) => c.id === runId);
        await api.saveCodeRun({
          id: runId, title: current?.title ?? "Code task", task: current?.task ?? "", acceptance: current?.acceptance ?? "",
          code: gen.code, tests: gen.tests, status: res.pass ? "review" : "fixing", log, verdict: current?.verdict ?? "",
        });
        if (res.pass) { passed = true; break; }
      }
      setNotice(passed ? "✅ Tests pass. Reviewer agent checking quality…" : `Loop stopped after ${maxIter} iterations. Reviewer checking honestly…`);
      await api.reviewCode({ runId, testOutput, testsPassed: passed });
      setNotice(passed ? "✅ Code loop finished — see reviewer verdict below." : "Loop ended without full pass — verdict + logs below show exactly what remains.");
    } catch (e) {
      setNotice(`⚠️ Code loop error: ${e instanceof Error ? e.message : "failed"}`);
    } finally {
      setLooping(null);
      run(() => Promise.resolve({ message: "Code loop state refreshed." }));
    }
  };

  return (
    <>
      <Card title="💻 Autonomous Code Loop — code → test → fix → retest">
        <p className="text-sm text-[var(--dim)]">
          Coder agent writes JavaScript + real tests, tests <b className="text-[var(--text)]">actually run</b> in a sandbox, errors go back to the coder, loop repeats until tests pass or the limit hits. Reviewer agent approves only with passing tests + acceptance met.
        </p>
        <p className="mt-2 rounded-xl border border-[var(--amber)] p-3 text-sm">
          <b>Honest:</b> strict molded prompts + planning + self-review checklists + small chunks + verification gates push free models much closer to Claude-level discipline — but no scaffolding can <i>guarantee</i> Claude-level on every task. The test logs and reviewer verdict show the real quality, every time.
        </p>
        <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api.saveCodeRun({ id: null, title: title.trim(), task: task.trim(), acceptance: acceptance.trim(), code: "", tests: "", status: "draft", log: "", verdict: "" }); return { message: r.message }; }); setTitle(""); setTask(""); setAcceptance(""); }}>
          <input {...FIELDS.saveCodeRun.title} aria-label="Code task title" placeholder="Title — e.g. Viral score calculator" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <textarea {...FIELDS.saveCodeRun.task} aria-label="Coding task" placeholder="Coding task (JavaScript) — e.g. Write viralScore(views, likes, comments, shares) returning 0-100 score…" value={task} onChange={(e) => setTask(e.target.value)} required rows={3} />
          <textarea {...FIELDS.saveCodeRun.acceptance} aria-label="Acceptance criteria" placeholder="Acceptance criteria, one per line — edge cases, exact behaviour…" value={acceptance} onChange={(e) => setAcceptance(e.target.value)} rows={3} />
          <div className="flex flex-wrap items-center gap-3">
            <label className="!mb-0 flex items-center gap-2 !text-sm">Max iterations
              <select aria-label="Max iterations" value={maxIter} onChange={(e) => setMaxIter(Number(e.target.value))} className="!w-20">
                <option value={3}>3</option><option value={5}>5</option><option value={8}>8</option>
              </select>
            </label>
            <button disabled={busy} className="rounded-full bg-[var(--accent)] px-5 py-2 font-extrabold text-[var(--on-accent)] disabled:opacity-50">＋ Create Code Task</button>
          </div>
        </form>
        {liveLog && <pre className="mono mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-black p-3 text-xs text-lime-300">{liveLog}</pre>}
      </Card>

      <div className="mt-4 grid gap-3">
        {d.codeRuns.map((c) => (
          <article key={c.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="font-extrabold">{c.title}</h3>
            <p className="mono text-[11px] uppercase text-[var(--accent)]">● {c.status} · {fmt(c.createdAt)}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm">{c.task}</p>
            {c.acceptance && <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--dim)]"><b className="text-[var(--text)]">Acceptance:</b> {c.acceptance}</p>}
            {c.verdict && <p className="mt-2 text-sm font-bold">{c.verdict}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busy || looping !== null} onClick={() => void runLoop(c.id)} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)] disabled:opacity-50">
                {looping === c.id ? "Loop running…" : "▶ Run Loop (code→test→fix)"}
              </button>
              {c.code && <button onClick={() => { void navigator.clipboard?.writeText(`${c.code}\n\n// TESTS\n${c.tests}`).then(() => setNotice("📋 Code + tests copied.")); }} className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">📋 Copy Code</button>}
              <button disabled={busy} onClick={() => run(() => api.deleteCodeRun({ id: c.id }))} aria-label={`Delete code run ${c.title}`} className="rounded-full border border-[var(--border)] px-3 py-2 text-sm text-[var(--coral)]">✕</button>
            </div>
            {d.codeIterations.filter((i) => i.runId === c.id).length > 0 && (
              <div className="mt-3 grid gap-2">
                {d.codeIterations.filter((i) => i.runId === c.id).sort((a, b) => a.iteration - b.iteration).map((i) => (
                  <div key={i.id} className="rounded-xl bg-[var(--surface2)] p-3 text-sm">
                    <b>Iteration {i.iteration}</b> · {i.diffSummary}
                    <span className="block text-[var(--dim)]">{i.explanation}</span>
                    {i.testOutput && <span className="mono mt-1 block whitespace-pre-wrap text-xs">Previous test output fed in:{"\n"}{i.testOutput}</span>}
                  </div>
                ))}
              </div>
            )}
            {c.log && <details className="mt-3"><summary className="cursor-pointer text-sm font-bold">🧪 Full test log (verification evidence)</summary>
              <pre className="mono mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-black p-3 text-xs text-lime-300">{c.log}</pre></details>}
            {c.code && <details className="mt-2"><summary className="cursor-pointer text-sm font-bold">View final code + tests</summary>
              <pre className="mono mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-black p-3 text-xs text-zinc-200">{c.code}{"\n\n// TESTS\n"}{c.tests}</pre></details>}
          </article>
        ))}
        {d.codeRuns.length === 0 && <Card><p className="text-[var(--dim)]">No code tasks yet. Create one above — try: “viralScore function” with acceptance criteria.</p></Card>}
      </div>
    </>
  );
}
