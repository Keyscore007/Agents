import { useEffect, useMemo, useRef, useState } from "react";
import { foldEvents, linkKey } from "./brain/reducer";
import { radialLayout } from "./brain/layout";
import { PulseEngine, type Pulse } from "./brain/pulseEngine";
import type { BrainEvent, EventKind } from "./brain/types";
import type { ApiResponse } from "./api";
import type { api } from "./api";

type State = ApiResponse<typeof api, "getState">;
type Agent = State["agents"][number];
export type NeuralTab = "command" | "agents" | "clips" | "code" | "post" | "free";
type NodeRef = { kind: "central" | "team" | "agent"; id: number };
type Pos = { x: number; y: number; color: string; label: string };

const W = 720;
const H = 600;
const CX = 360;
const CY = 292;

function fmt(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
function initials(name: string) {
  return name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase();
}
function keyOf(n: NodeRef) {
  return n.kind === "central" ? "central" : `${n.kind}-${n.id}`;
}

const EVENT_KINDS: EventKind[] = ["task_assigned", "task_progress", "task_done", "task_failed", "message", "memory_write", "model_call", "approval_requested", "approval_resolved"];

export function NeuralBrain({ d, busy, go, updatedAt, onResync }: { d: State; busy: boolean; go: (t: NeuralTab) => void; updatedAt: number; onResync: () => void }) {
  const [hover, setHover] = useState<NodeRef | null>(null);
  const [hoverLink, setHoverLink] = useState<string | null>(null);
  const [simulated, setSimulated] = useState(false);
  const [reducedMotion] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  // Click drawer syncs to the URL (?node=agent-3) so a view is linkable.
  const [selected, setSelectedState] = useState<NodeRef | null>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("node");
      if (q === "central") return { kind: "central", id: 0 };
      const m = q?.match(/^(team|agent)-(\d+)$/);
      if (m) return { kind: m[1] as "team" | "agent", id: Number(m[2]) };
    } catch { /* sandboxed iframe: URL sync is best-effort */ }
    return null;
  });
  const setSelected = (n: NodeRef | null) => {
    setSelectedState(n);
    try {
      const url = new URL(window.location.href);
      if (n) url.searchParams.set("node", keyOf(n)); else url.searchParams.delete("node");
      window.history.replaceState(null, "", url.toString());
    } catch { /* best-effort */ }
  };
  const [now, setNow] = useState(() => performance.now());

  // Animation clock runs ONLY while pulses exist; idle = no motion at all.
  // Tab hidden: drop pulses, no backlog replay on return.
  const engineRef = useRef<PulseEngine | null>(null);
  if (!engineRef.current) engineRef.current = new PulseEngine({ maxPerLink: 4, durationMs: 2400 });
  const [pulseTick, setPulseTick] = useState(0);
  useEffect(() => {
    const onVis = () => { if (document.hidden) { engineRef.current?.clear(); setPulseTick((t) => t + 1); } };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    if (reducedMotion) return; // reduced motion: link highlight instead of travelling pulses
    let raf = 0;
    const loop = (t: number) => {
      setNow(t);
      if ((engineRef.current?.tick(t).length ?? 0) > 0 || simulated) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [pulseTick, simulated, reducedMotion]);

  const positions = useMemo(() => {
    const raw = radialLayout(d.teams, d.agents, CX, CY, 158, 138, 292, 238);
    const map = new Map<string, Pos>();
    map.set("central", { ...(raw["central"] ?? { x: CX, y: CY }), color: "#a3e635", label: "Central Brain" });
    for (const t of d.teams) {
      const pos = raw[`team-${t.id}`];
      if (pos) map.set(`team-${t.id}`, { ...pos, color: t.color, label: t.name });
    }
    for (const a of d.agents) {
      const pos = raw[`agent-${a.id}`];
      const team = d.teams.find((t) => t.id === a.teamId);
      if (pos) map.set(`agent-${a.id}`, { ...pos, color: team?.color ?? "#8b5cf6", label: a.name });
    }
    return map;
  }, [d.teams, d.agents]);

  const agentByName = (name: string) => d.agents.find((a) => a.name === name);

  const progressOf = (a: Agent) => {
    const tasks = d.tasks.filter((t) => t.agentId === a.id);
    const steps = d.missionSteps.filter((s) => s.agentName === a.name);
    const total = tasks.length + steps.length;
    const done = tasks.filter((t) => t.status === "done").length + steps.filter((s) => s.status === "done").length;
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0, tasks, steps };
  };
  const currentTaskOf = (a: Agent) => {
    const doing = d.tasks.find((t) => t.agentId === a.id && t.status === "doing");
    if (doing) return doing.title;
    const step = d.missionSteps.find((s) => s.agentName === a.name && s.status !== "done");
    const mission = step ? d.missions.find((m) => m.id === step.missionId && (m.status === "running" || m.status === "planned")) : undefined;
    if (step && mission) return `${step.title} (mission: ${mission.goal.slice(0, 60)})`;
    const todo = d.tasks.find((t) => t.agentId === a.id && t.status === "todo");
    return todo ? `Next: ${todo.title}` : a.status === "working" ? "Working now…" : "Idle — waiting for work";
  };
  const providerFor = (a: Agent) => {
    const team = d.teams.find((t) => t.id === a.teamId);
    const name = `${team?.name ?? ""} ${a.role}`.toLowerCase();
    const task = a.isManager || name.includes("manager") ? "manager" : name.includes("research") ? "research" : name.includes("clip") ? "clip" : "general";
    const usable = d.providers.filter((p) => p.enabled && p.tasks.split(",").map((t) => t.trim()).includes(task));
    return { task, provider: usable.find((p) => p.provider === "muse" || p.hasKey) ?? usable[0] };
  };

  // ---- BrainEvent stream: ONE source for pulses, tooltips, dashboards ----
  const events: BrainEvent[] = useMemo(() => d.brainEvents.map((e) => ({
    seq: e.seq, ts: e.ts, kind: (EVENT_KINDS.includes(e.kind as EventKind) ? e.kind : "message") as EventKind,
    from: e.from, to: e.to ?? undefined, summary: e.summary,
    taskId: e.taskId ?? undefined, progress: e.progress ?? undefined,
  })), [d.brainEvents]);
  const brainState = useMemo(() => foldEvents(events), [events]);
  // Seq gap -> resync from server (refetch), never guess the missing events.
  const gapRef = useRef(false);
  useEffect(() => {
    if (brainState.gap && !gapRef.current) { gapRef.current = true; onResync(); }
    if (!brainState.gap) gapRef.current = false;
  }, [brainState.gap, onResync]);

  // Pulses spawn ONLY from new real events (or fresh <90s at first load).
  // History never replays as if live; idle fires nothing.
  const seenSeq = useRef<number | null>(null);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const isFirst = seenSeq.current === null;
    const prev = seenSeq.current ?? 0;
    let spawned = false;
    for (const e of events) {
      if (e.seq <= prev) continue;
      if (isFirst && Date.now() - e.ts > 90000) continue;
      if (engine.spawn(e, performance.now())) spawned = true;
    }
    seenSeq.current = Math.max(prev, brainState.lastSeq);
    if (spawned) setPulseTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  // Simulator: clearly-labelled demo pulses, never saved, badge always shown.
  useEffect(() => {
    if (!simulated) return;
    const nodes = [...positions.keys()].filter((k) => k !== "central");
    if (!nodes.length) return;
    let seq = 1_000_000;
    const iv = setInterval(() => {
      const to = nodes[Math.floor(Math.random() * nodes.length)] ?? "central";
      engineRef.current?.spawn(
        { seq: seq++, ts: Date.now(), kind: "message", from: "central", to, summary: "SIMULATED demo transfer" },
        performance.now(), true);
      setPulseTick((t) => t + 1);
    }, 1600);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulated]);

  const pulses: Pulse[] = engineRef.current.tick(now);
  const suppressed = engineRef.current.suppressed;
  const nodeLabel = (id: string) => positions.get(id)?.label ?? id;

  const transferLinks = useMemo(() => {
    const links: { from: string; to: string }[] = [];
    const seen = new Set<string>();
    const byMission = new Map<number, typeof d.missionSteps>();
    for (const s of d.missionSteps) byMission.set(s.missionId, [...(byMission.get(s.missionId) ?? []), s]);
    for (const steps of byMission.values()) {
      for (let i = 0; i + 1 < steps.length; i++) {
        const a = steps[i] ? agentByName(steps[i]?.agentName ?? "") : undefined;
        const b = steps[i + 1] ? agentByName(steps[i + 1]?.agentName ?? "") : undefined;
        if (!a || !b || a.id === b.id) continue;
        const k = [a.id, b.id].sort().join("-");
        if (seen.has(k)) continue;
        seen.add(k);
        links.push({ from: `agent-${a.id}`, to: `agent-${b.id}` });
      }
    }
    return links;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.missionSteps, d.agents]);

  const tooltip = (n: NodeRef): { title: string; lines: string[]; color: string } => {
    if (n.kind === "central") {
      const running = d.missions.filter((m) => m.status === "running").length;
      return {
        title: "🧠 Central Brain", color: "#a3e635",
        lines: [
          `Autopilot research: ${d.settings.autopilot ? "ON (every 6 hours)" : "OFF"}`,
          `Niche: ${d.settings.niche}`,
          `${d.agents.length} agents · ${d.teams.length} teams · ${running} missions running`,
          `${d.trends.length} trends · ${d.clips.length} clips · ${d.queue.filter((q) => q.status === "queued" || q.status === "posting").length} in posting queue`,
          "Tap to open the full dashboard",
        ],
      };
    }
    if (n.kind === "team") {
      const t = d.teams.find((x) => x.id === n.id);
      const members = d.agents.filter((a) => a.teamId === n.id);
      const done = members.reduce((sum, a) => sum + progressOf(a).done, 0);
      const total = members.reduce((sum, a) => sum + progressOf(a).total, 0);
      return {
        title: t?.name ?? "Team", color: t?.color ?? "#fff",
        lines: [
          (t?.brain ?? "").slice(0, 140) + ((t?.brain.length ?? 0) > 140 ? "…" : ""),
          `Agents: ${members.map((a) => a.name).join(", ") || "none yet"}`,
          `Progress: ${done}/${total} tasks + steps done`,
          "Tap to open team dashboard",
        ],
      };
    }
    const a = d.agents.find((x) => x.id === n.id);
    if (!a) return { title: "Agent", lines: [], color: "#fff" };
    const p = progressOf(a);
    const { task, provider } = providerFor(a);
    return {
      title: `${a.isManager ? "👑 " : ""}${a.name} · ${a.status}`, color: positions.get(`agent-${a.id}`)?.color ?? "#fff",
      lines: [
        a.role,
        `Now: ${currentTaskOf(a)}`,
        `Progress: ${p.done}/${p.total} done (${p.pct}%)`,
        provider ? `Model (${task}): ${provider.provider} · ${provider.model} · quota ${provider.usedToday}${provider.dailyQuota ? `/${provider.dailyQuota}` : ""} today` : "Model: none enabled for this task",
        `Brain: ${a.brain.slice(0, 120)}${a.brain.length > 120 ? "…" : ""}`,
        "Tap to open tasks + dashboard",
      ],
    };
  };

  const asOf = new Date(updatedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });
  const active = hover ?? selected;
  const activePos = active ? positions.get(keyOf(active)) : undefined;
  const baseTip = active ? tooltip(active) : null;
  const activeEvents = active ? brainState.nodes[keyOf(active)] : undefined;
  const tip = baseTip ? { ...baseTip, lines: [...baseTip.lines,
    activeEvents ? `Events: ${activeEvents.sent} sent · ${activeEvents.received} received${activeEvents.lastEventTs ? ` · last ${fmt(new Date(activeEvents.lastEventTs).toISOString())}` : ""}` : "Events: none yet",
    `As of ${asOf} (seq #${brainState.lastSeq})`] } : null;
  const linkTip = hoverLink ? (() => {
    const msgs = events.filter((e) => e.to && linkKey(e.from, e.to) === hoverLink).slice(-4).reverse();
    const [a, b] = hoverLink.split("~");
    return { title: `🔗 ${nodeLabel(a ?? "")} ↔ ${nodeLabel(b ?? "")}`, lines: msgs.length
      ? msgs.map((e) => `#${e.seq} ${e.kind}: ${nodeLabel(e.from)} → ${nodeLabel(e.to ?? "")} — ${e.summary.slice(0, 90)}`)
      : ["No transfers on this link yet."] };
  })() : null;
  const workingCount = d.agents.filter((a) => a.status === "working").length;

  const nodeProps = (n: NodeRef, label: string) => ({
    role: "button" as const,
    tabIndex: 0,
    "aria-label": label,
    style: { cursor: "pointer", outline: "none" },
    onMouseEnter: () => setHover(n),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover(n),
    onBlur: () => setHover(null),
    onClick: () => setSelected(selected && keyOf(selected) === keyOf(n) ? null : n),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(n); } },
  });

  return (
    <section aria-label="Neural mind network" className="pt-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="mono text-[11px] uppercase tracking-[0.2em] text-[var(--accent)]">
            {(busy || workingCount > 0 || simulated) && <span className="neural-live-dot" aria-hidden="true" />} Neural network · event stream seq #{brainState.lastSeq} · autopilot {d.settings.autopilot ? "ON" : "OFF"}
            {busy || workingCount ? ` · ${Math.max(workingCount, busy ? 1 : 0)} agent(s) working` : ""}
          </p>
          <h1 className="mt-1 text-3xl font-extrabold leading-tight">The Brain. Every mind connected.</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">Hover or tap a mind to see its real data. Click to open its tasks, progress and dashboard. A pulse fires in real time the moment agents actually transfer info.</p>
        </div>
        <div className="flex items-center gap-2">
          <p className="mono text-[11px] text-[var(--dim)]">as of {asOf}</p>
          <button onClick={() => setSimulated(!simulated)} aria-pressed={simulated}
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${simulated ? "bg-amber-400 text-black" : "border border-[var(--border)]"}`}>
            {simulated ? "■ Stop demo" : "▶ Demo pulses"}
          </button>
        </div>
      </div>

      {brainState.gap && <p role="alert" className="mt-2 rounded-xl border border-amber-400 bg-amber-400/10 px-3 py-2 text-sm">⚠️ Event gap detected — resyncing from server…</p>}
      <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_290px]">
        <div>
        <div className="neural-stage relative overflow-hidden rounded-3xl border border-[#2a2a4d]">
          {simulated && <p className="absolute right-3 top-3 z-10 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-black">Simulated demo</p>}
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="group" aria-label="Agent brain network map">
            <defs>
              <radialGradient id="centralGrad" cx="50%" cy="42%" r="65%">
                <stop offset="0%" stopColor="#3f6212" />
                <stop offset="55%" stopColor="#1a2e05" />
                <stop offset="100%" stopColor="#0a1403" />
              </radialGradient>
              <filter id="nodeGlow" x="-80%" y="-80%" width="260%" height="260%">
                <feGaussianBlur stdDeviation="7" result="blur" />
                <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>

            {/* orbit rings */}
            {[150, 238].map((ry) => (
              <ellipse key={ry} cx={CX} cy={CY} rx={ry === 150 ? 170 : 304} ry={ry} fill="none" stroke="#ffffff" strokeOpacity="0.07" strokeDasharray="3 7" />
            ))}

            {/* links: hover/focus shows last messages on that edge; static when idle */}
            {(() => {
              const allLinks: { from: string; to: string; color: string }[] = [];
              for (const t of d.teams) {
                allLinks.push({ from: "central", to: `team-${t.id}`, color: t.color });
                for (const a of d.agents.filter((x) => x.teamId === t.id)) allLinks.push({ from: `team-${t.id}`, to: `agent-${a.id}`, color: t.color });
              }
              for (const l of transferLinks) allLinks.push({ ...l, color: "#38bdf8" });
              // direct event links not in structure (e.g. central -> agent)
              const seenL = new Set(allLinks.map((l) => linkKey(l.from, l.to)));
              for (const e of events) if (e.to && !seenL.has(linkKey(e.from, e.to))) { seenL.add(linkKey(e.from, e.to)); allLinks.push({ from: e.from, to: e.to, color: "#a3e635" }); }
              return allLinks.map((l) => {
                const a = positions.get(l.from); const b = positions.get(l.to);
                if (!a || !b) return null;
                const key = linkKey(l.from, l.to);
                const activePulse = pulses.some((pu) => pu.linkKey === key);
                const isHover = hoverLink === key;
                const sup = suppressed[key] ?? 0;
                return (
                  <g key={key}>
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={l.color}
                      strokeOpacity={isHover || activePulse ? 0.95 : 0.38}
                      strokeWidth={isHover || (reducedMotion && activePulse) ? 4 : activePulse ? 2.6 : 1.5}
                      strokeDasharray="5 6" className={activePulse && !reducedMotion ? "neural-link-active" : undefined} />
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth="18"
                      role="button" tabIndex={0} aria-label={`Link ${nodeLabel(l.from)} to ${nodeLabel(l.to)}. Focus to see last transfers.`}
                      style={{ cursor: "pointer", outline: "none" }}
                      onMouseEnter={() => setHoverLink(key)} onMouseLeave={() => setHoverLink(null)}
                      onFocus={() => setHoverLink(key)} onBlur={() => setHoverLink(null)} />
                    {sup > 0 && (
                      <g aria-label={`${sup} more transfers on this link`}>
                        <circle cx={(a.x + b.x) / 2} cy={(a.y + b.y) / 2} r="13" fill="#f59e0b" />
                        <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill="#000">+{sup}</text>
                      </g>
                    )}
                  </g>
                );
              });
            })()}

            {/* info-transfer pulses along the links */}
            {!reducedMotion && pulses.map((p) => {
              const a = positions.get(p.from); const b = positions.get(p.to);
              if (!a || !b) return null;
              const phase = Math.min(1, Math.max(0, (now - p.startedAt) / p.durationMs));
              const color = p.simulated ? "#f59e0b" : positions.get(p.from)?.color ?? "#a3e635";
              return (
                <g key={p.id} aria-hidden="true">
                  {[0, 0.045, 0.09].map((trail, ti) => {
                    const f = phase - trail;
                    if (f < 0) return null;
                    return (
                      <circle key={ti} cx={a.x + (b.x - a.x) * f} cy={a.y + (b.y - a.y) * f}
                        r={ti === 0 ? 5 : 3.4 - ti} fill={color} opacity={ti === 0 ? 1 : 0.45 - ti * 0.15} filter="url(#nodeGlow)" />
                    );
                  })}
                </g>
              );
            })}

            {/* team nodes */}
            {d.teams.map((t) => {
              const p = positions.get(`team-${t.id}`);
              if (!p) return null;
              const isActive = active?.kind === "team" && active.id === t.id;
              return (
                <g key={t.id} {...nodeProps({ kind: "team", id: t.id }, `${t.name} team node. Activate to open team dashboard.`)}>
                  <circle cx={p.x} cy={p.y} r={isActive ? 34 : 30} fill="#10101e" stroke={t.color} strokeWidth={isActive ? 3.4 : 2.2} filter="url(#nodeGlow)" />
                  <text x={p.x} y={p.y + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill="#f4f4f8">{initials(t.name)}</text>
                  <text x={p.x} y={p.y + 48} textAnchor="middle" fontSize="13" fontWeight="700" fill={t.color}>{t.name}</text>
                </g>
              );
            })}

            {/* agent nodes */}
            {d.agents.map((a) => {
              const p = positions.get(`agent-${a.id}`);
              if (!p) return null;
              const prog = progressOf(a);
              const isActive = active?.kind === "agent" && active.id === a.id;
              const r = isActive ? 37 : 33;
              const circ = 2 * Math.PI * (r + 5);
              return (
                <g key={a.id} {...nodeProps({ kind: "agent", id: a.id }, `${a.name}, ${a.role}, status ${a.status}. Activate to open agent dashboard.`)}>
                  {a.status === "working" && (
                    <circle cx={p.x} cy={p.y} r={r + 6} fill="none" stroke="#a3e635" strokeWidth="2">
                      {!reducedMotion && <><animate attributeName="r" values={`${r + 3};${r + 14};${r + 3}`} dur="1.6s" repeatCount="indefinite" />
                      <animate attributeName="opacity" values="0.9;0.1;0.9" dur="1.6s" repeatCount="indefinite" /></>}
                    </circle>
                  )}
                  <circle cx={p.x} cy={p.y} r={r + 5} fill="none" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="3.5" />
                  {prog.total > 0 && (
                    <circle cx={p.x} cy={p.y} r={r + 5} fill="none" stroke={p.color} strokeWidth="3.5" strokeLinecap="round"
                      strokeDasharray={`${(prog.pct / 100) * circ} ${circ}`} transform={`rotate(-90 ${p.x} ${p.y})`} />
                  )}
                  <circle cx={p.x} cy={p.y} r={r} fill="#12121f" stroke={p.color} strokeWidth={isActive ? 3.6 : 2.4} filter="url(#nodeGlow)" />
                  <text x={p.x} y={p.y - 1} textAnchor="middle" fontSize="16" fontWeight="800" fill="#f4f4f8">{a.isManager ? "👑" : initials(a.name)}</text>
                  <text x={p.x} y={p.y + 15} textAnchor="middle" fontSize="10" fill={a.status === "working" ? "#a3e635" : "#9a97b0"}>{a.status}</text>
                  <text x={p.x} y={p.y + r + 20} textAnchor="middle" fontSize="14.5" fontWeight="800" fill="#f4f4f8">{a.name}</text>
                </g>
              );
            })}

            {/* central brain */}
            <g {...nodeProps({ kind: "central", id: 0 }, "Central Brain node. Activate to open the main dashboard.")}>
              <circle cx={CX} cy={CY} r="72" fill="none" stroke="#a3e635" strokeOpacity="0.35" strokeWidth="1.6" strokeDasharray="4 8" />
              <circle cx={CX} cy={CY} r="60" fill="none" stroke="#a3e635" strokeOpacity={workingCount || busy ? 0.8 : 0.3} strokeWidth="2" />
              <circle cx={CX} cy={CY} r={active?.kind === "central" ? 57 : 53} fill="url(#centralGrad)" stroke="#a3e635" strokeWidth="3" filter="url(#nodeGlow)" />
              <text x={CX} y={CY + 2} textAnchor="middle" fontSize="36">🧠</text>
              <text x={CX} y={CY + 30} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#d9f99d">CENTRAL BRAIN</text>
              <text x={CX} y={CY + 92} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#d9f99d">Manager · controls every agent</text>
            </g>
          </svg>

          {/* hover / tap tooltip with real data */}
          {tip && activePos && (
            <div role="status" className="pointer-events-none absolute left-3 top-3 z-10 w-72 max-w-[calc(100%-1.5rem)] rounded-2xl border bg-[#0d0d1a]/95 p-3 shadow-2xl"
              style={{ borderColor: tip.color }}>
              <p className="text-sm font-extrabold" style={{ color: tip.color }}>{tip.title}</p>
              {tip.lines.map((l, i) => <p key={i} className="mt-0.5 text-xs leading-snug text-zinc-200">{l}</p>)}
            </div>
          )}
          {linkTip && !tip && (
            <div role="status" className="pointer-events-none absolute left-3 top-3 z-10 w-80 max-w-[calc(100%-1.5rem)] rounded-2xl border border-sky-400 bg-[#0d0d1a]/95 p-3 shadow-2xl">
              <p className="text-sm font-extrabold text-sky-300">{linkTip.title}</p>
              {linkTip.lines.map((l, i) => <p key={i} className="mt-0.5 text-xs leading-snug text-zinc-200">{l}</p>)}
            </div>
          )}
          <p className="mono px-3 pb-2.5 pt-1 text-center text-[10px] uppercase tracking-wider text-zinc-500">
            ring = progress · pulse = real event transfer · +N = extra transfers · hover a link for its messages · idle = still
          </p>
        </div>

        {selected && <NodeDashboard d={d} node={selected} progressOf={progressOf} currentTaskOf={currentTaskOf} providerFor={providerFor} go={go} close={() => setSelected(null)} select={setSelected} />}
        </div>

        {/* recent transfer feed — the actual recorded events */}
        <aside className="rounded-3xl border border-[#2a2a4d] bg-[#0b0b16] p-4 text-zinc-100" aria-label="Recent info transfers">
          <h2 className="text-base font-extrabold">⚡ Recent info transfers {simulated && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold uppercase text-black">Simulated demo on</span>}</h2>
          <p className="mt-0.5 text-xs text-zinc-400">Latest real BrainEvents (seq #{brainState.lastSeq}). Every message, memory write, model call and approval is one event — pulses, tooltips and this feed all read the same stream.</p>
          <ul className="mt-3 space-y-2">
            {[...events].slice(-7).reverse().map((e) => {
              const target = e.to ?? e.from;
              const node: NodeRef = target === "central" ? { kind: "central", id: 0 }
                : target.startsWith("team-") ? { kind: "team", id: Number(target.slice(5)) }
                : { kind: "agent", id: Number(target.slice(6)) };
              return (
                <li key={e.seq}>
                  <button onClick={() => setSelected(node)}
                    aria-label={`Event ${e.seq} ${e.kind}: ${e.summary}. Open ${nodeLabel(target)} dashboard.`}
                    className="w-full rounded-xl bg-white/5 px-3 py-2 text-left text-xs leading-snug hover:bg-white/10">
                    <span className="mono uppercase text-lime-300">#{e.seq} {e.kind}</span>{" "}
                    <b>{nodeLabel(e.from)}{e.to ? ` → ${nodeLabel(e.to)}` : ""}</b> · {e.summary}
                    <span className="block text-[10px] text-zinc-500">{fmt(new Date(e.ts).toISOString())}</span>
                  </button>
                </li>
              );
            })}
            {events.length === 0 && <li className="text-xs text-zinc-400">No events yet — run research or a mission and watch a pulse fire.</li>}
          </ul>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            {[
              [d.missions.filter((m) => m.status === "done").length, "missions done"],
              [d.codeRuns.length, "code loops"],
              [d.providers.reduce((s, p) => s + p.usedToday, 0), "free calls today"],
            ].map(([n, label]) => (
              <div key={label} className="rounded-xl bg-white/5 px-1 py-2">
                <span className="mono block text-lg font-bold text-lime-300">{n}</span>
                <span className="text-[10px] uppercase tracking-wide text-zinc-400">{label}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>

    </section>
  );
}

function NodeDashboard({ d, node, progressOf, currentTaskOf, providerFor, go, close, select }: {
  d: State; node: NodeRef;
  progressOf: (a: Agent) => { total: number; done: number; pct: number; tasks: State["tasks"]; steps: State["missionSteps"] };
  currentTaskOf: (a: Agent) => string;
  providerFor: (a: Agent) => { task: string; provider: State["providers"][number] | undefined };
  go: (t: NeuralTab) => void; close: () => void; select: (n: NodeRef) => void;
}) {
  const agent = node.kind === "agent" ? d.agents.find((a) => a.id === node.id) : undefined;
  const team = node.kind === "team" ? d.teams.find((t) => t.id === node.id) : undefined;
  const color = node.kind === "central" ? "#a3e635" : team?.color ?? d.teams.find((t) => t.id === agent?.teamId)?.color ?? "#8b5cf6";
  const title = node.kind === "central" ? "🧠 Central Brain dashboard" : team ? `${team.name} dashboard` : agent ? `${agent.isManager ? "👑 " : "🤖 "}${agent.name} dashboard` : "Dashboard";

  return (
    <section aria-label={title} className="mt-3 rounded-3xl border bg-[var(--surface)] p-4" style={{ borderColor: color }}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-lg font-extrabold" style={{ color }}>{title}</h2>
        <button onClick={close} aria-label="Close dashboard panel" className="rounded-full border border-[var(--border)] px-3 py-1 text-sm font-bold">✕ Close</button>
      </div>

      {node.kind === "central" && (
        <div className="mt-2 grid gap-3">
          <p className="whitespace-pre-wrap text-sm">{d.settings.centralBrain}</p>
          <p className="text-sm text-[var(--dim)]">Niche: <b className="text-[var(--text)]">{d.settings.niche}</b> · Autopilot: <b className="text-[var(--text)]">{d.settings.autopilot ? "ON — research every 6 hours" : "OFF"}</b></p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [`${d.missions.filter((m) => m.status === "running").length} running / ${d.missions.length}`, "missions"],
              [`${d.clips.length}`, "clips in pipeline"],
              [`${d.queue.filter((q) => q.status === "queued" || q.status === "posting").length}`, "queued to post"],
              [`${d.codeRuns.filter((c) => c.status === "approved" || c.status === "review").length} / ${d.codeRuns.length}`, "code loops passed/review"],
            ].map(([n, label]) => (
              <div key={label} className="rounded-xl bg-[var(--surface2)] p-3">
                <span className="mono block text-xl font-bold">{n}</span>
                <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">{label}</span>
              </div>
            ))}
          </div>
          <div className="grid gap-2">
            {d.providers.map((p) => (
              <div key={p.id} className="text-sm">
                <div className="flex justify-between"><span><b>{p.provider}</b> · {p.model}{p.enabled ? "" : " (disabled)"}</span><span className="mono">{p.usedToday}{p.dailyQuota ? `/${p.dailyQuota}` : ""} today</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--surface2)]">
                  <div className="h-full rounded-full" style={{ width: `${p.dailyQuota ? Math.min(100, (p.usedToday / p.dailyQuota) * 100) : 4}%`, background: color }} />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => go("command")} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]">🎯 Missions &amp; memory</button>
            <button onClick={() => go("free")} className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">💸 Free models &amp; quota</button>
          </div>
        </div>
      )}

      {team && (
        <div className="mt-2 grid gap-3">
          <p className="text-sm"><b>Team brain:</b> {team.brain || "(empty — edit in Agents tab)"}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {d.agents.filter((a) => a.teamId === team.id).map((a) => {
              const p = progressOf(a);
              return (
                <button key={a.id} onClick={() => select({ kind: "agent", id: a.id })} aria-label={`Open ${a.name} dashboard`}
                  className="rounded-xl bg-[var(--surface2)] p-3 text-left">
                  <b>{a.isManager ? "👑 " : ""}{a.name}</b> <span className="mono text-[11px] uppercase text-[var(--accent)]">{a.status}</span>
                  <span className="block text-sm text-[var(--dim)]">{a.role}</span>
                  <span className="mt-1 block text-sm">Now: {currentTaskOf(a)}</span>
                  <span className="mt-1 block h-2 overflow-hidden rounded-full bg-[var(--surface)]">
                    <span className="block h-full rounded-full" style={{ width: `${p.pct}%`, background: color }} />
                  </span>
                  <span className="text-xs text-[var(--dim)]">{p.done}/{p.total} done ({p.pct}%)</span>
                </button>
              );
            })}
            {d.agents.filter((a) => a.teamId === team.id).length === 0 && <p className="text-sm text-[var(--dim)]">No agents in this team yet.</p>}
          </div>
          <button onClick={() => go("agents")} className="justify-self-start rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">Edit team brain &amp; agents →</button>
        </div>
      )}

      {agent && (() => {
        const p = progressOf(agent);
        const { task, provider } = providerFor(agent);
        const mem = d.memory.filter((m) => m.agentId === agent.id).slice(0, 5);
        return (
          <div className="mt-2 grid gap-3">
            <p className="text-sm"><b>{agent.role}</b> · <span className="mono uppercase text-[var(--accent)]">{agent.status}</span> · {d.teams.find((t) => t.id === agent.teamId)?.name ?? "No team"}</p>
            <div>
              <div className="flex justify-between text-sm"><span>Progress (tasks + mission steps)</span><b className="mono">{p.done}/{p.total} · {p.pct}%</b></div>
              <div className="mt-1 h-3 overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${agent.name} progress`}>
                <div className="h-full rounded-full" style={{ width: `${p.pct}%`, background: color }} />
              </div>
              <p className="mt-1 text-sm">Now: <b>{currentTaskOf(agent)}</b></p>
              {provider && <p className="text-sm text-[var(--dim)]">Model for {task}: <b className="text-[var(--text)]">{provider.provider} · {provider.model}</b> · quota {provider.usedToday}{provider.dailyQuota ? `/${provider.dailyQuota}` : ""} today{provider.lastError ? ` · last error: ${provider.lastError}` : ""}</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <h3 className="text-sm font-extrabold">✅ Tasks</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {p.tasks.slice(0, 6).map((t) => <li key={t.id} className="rounded-lg bg-[var(--surface2)] px-2 py-1"><span className="mono text-[11px] uppercase text-[var(--accent)]">{t.status}</span> {t.title}</li>)}
                  {p.tasks.length === 0 && <li className="text-[var(--dim)]">No tasks assigned yet.</li>}
                </ul>
                <h3 className="mt-3 text-sm font-extrabold">🎯 Mission steps</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {p.steps.slice(-6).map((s) => <li key={s.id} className="rounded-lg bg-[var(--surface2)] px-2 py-1"><span className="mono text-[11px] uppercase text-[var(--accent)]">{s.status}</span> {s.title}</li>)}
                  {p.steps.length === 0 && <li className="text-[var(--dim)]">No mission steps yet.</li>}
                </ul>
              </div>
              <div>
                <h3 className="text-sm font-extrabold">🧠 Brain</h3>
                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-[var(--surface2)] p-2 text-sm">{agent.brain || "(empty)"}</p>
                {agent.memory && <p className="mt-2 text-sm">💾 {agent.memory}</p>}
                <h3 className="mt-3 text-sm font-extrabold">⚡ Recent transfers</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {mem.map((m) => <li key={m.id} className="rounded-lg bg-[var(--surface2)] px-2 py-1"><span className="mono text-[11px] uppercase text-[var(--accent)]">{m.kind}</span> {m.text}<span className="block text-xs text-[var(--dim)]">{fmt(m.createdAt)}</span></li>)}
                  {mem.length === 0 && <li className="text-[var(--dim)]">No transfers recorded for this agent yet.</li>}
                </ul>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => go("agents")} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-extrabold text-[var(--on-accent)]">Edit brain</button>
              <button onClick={() => go("command")} className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">Assign task / missions</button>
              <button onClick={() => go("clips")} className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold">Clips pipeline</button>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
