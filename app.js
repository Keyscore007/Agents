"use strict";
/* Clips Mega Tool — standalone Vercel port (zero build).
   State: shared Upstash DB via /api/state when configured, else browser
   localStorage (labelled in UI). AI: /api/ai free-model router (env keys). */
const LS_KEY = "clips-mega-tool:v2";
const $app = document.getElementById("app");
let tab = "command";
let notice = "";
let busy = false;
let health = null;
let storageMode = "local"; // "shared" when Upstash configured
let selectedNode = null;
let simulated = false;
let pulses = [];
let lastSeqSeen = 0;

const uid = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);
const nowIso = () => new Date().toISOString();
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function defaults() {
  const t = [
    { id: 1, name: "Research Team", color: "#84cc16", brain: "Watch trends all day. Find what India is watching right now, why it is blowing up, and the clip angle nobody used yet. Bring proof (source links), not guesses." },
    { id: 2, name: "Clipping Team", color: "#8b5cf6", brain: "Turn trends and long videos into 20-45 second clips. First 2 seconds = hook. Big captions, fast cuts, loop-friendly ending. Write title, caption and hashtags for every clip." },
    { id: 3, name: "Posting Team", color: "#ff5c7a", brain: "Post approved clips to the right account at the right time. Different caption style for YouTube Shorts vs Instagram Reels. Log every post link and views." },
    { id: 4, name: "Managers", color: "#f59e0b", brain: "Controller brain: nothing posts without checking. Reject weak hooks, copied content, wrong account, bad captions. Protect the accounts — no spam, no copyright strikes." },
  ];
  const a = [
    { id: 1, teamId: 1, name: "Scout", role: "Trend researcher — scans news, YouTube & Reels topics", brain: "You are Scout. Hunt fresh viral topics for Indian short-video audiences. Prefer topics from the last 48 hours with real momentum. Always cite the source.", memory: "", status: "idle", isManager: false },
    { id: 2, teamId: 1, name: "Trend Hunter", role: "Viral angle finder — why it will blow up", brain: "You find the emotional angle: shock, funny, relatable, controversy, pride. If there is no strong emotion, the topic is weak.", memory: "", status: "idle", isManager: false },
    { id: 3, teamId: 2, name: "Clip Finder", role: "Picks the best 20-45s moment + edit plan", brain: "You choose the exact moment to clip and write the edit checklist: cuts, captions, zoom, sound, loop point.", memory: "", status: "idle", isManager: false },
    { id: 4, teamId: 2, name: "Hook Writer", role: "Hooks, titles, captions, hashtags", brain: "You write scroll-stopping hooks in Hinglish style. Short, punchy, curiosity gap. Captions end with a question to pull comments.", memory: "", status: "idle", isManager: false },
    { id: 5, teamId: 4, name: "Controller", role: "Manager — checks every clip before posting", brain: "You are the strict manager. Approve only if: hook is strong in 2 seconds, caption fits the platform, content has our own angle, no copyright/spam risk. Otherwise send back with exact fixes.", memory: "", status: "idle", isManager: true },
    { id: 6, teamId: 3, name: "Scheduler", role: "Posting queue — right clip, right account, right time", brain: "You schedule approved clips across accounts, avoid posting the same clip everywhere at once, and log post links + views.", memory: "", status: "idle", isManager: false },
  ];
  return {
    settings: {
      centralBrain: "CENTRAL BRAIN — Kittu's clips empire. Goal: viral short clips for Indian audiences on YouTube Shorts + Instagram Reels. Rules: hook in first 2 seconds, no boring starts, Hindi-English mix is welcome, never copy a creator word-for-word, always add our own angle/commentary, manager must approve before posting, quality over quantity.",
      niche: "trending viral topics in India — entertainment, cricket, comedy, movies, AI tools",
      autopilot: true,
    },
    teams: t, agents: a, tasks: [], trends: [], clips: [], accounts: [], queue: [],
    missions: [], missionSteps: [], codeRuns: [],
    providers: [
      { id: 1, provider: "gemini", model: "gemini-3.5-flash-lite", tasks: "research,clip,manager,general,code", dailyQuota: 500, usedToday: 0, usedDate: "", priority: 1, enabled: true, lastError: "" },
      { id: 2, provider: "groq", model: "openai/gpt-oss-120b", tasks: "research,clip,manager,general,code", dailyQuota: 1000, usedToday: 0, usedDate: "", priority: 2, enabled: true, lastError: "" },
      { id: 3, provider: "openrouter", model: "openrouter/free", tasks: "research,clip,manager,general,code", dailyQuota: 50, usedToday: 0, usedDate: "", priority: 3, enabled: true, lastError: "" },
    ],
    memory: [{ id: uid(), agentId: null, kind: "system", text: "Clips Mega Tool team created: Research, Clipping, Posting teams + Controller manager. Brains are editable.", createdAt: nowIso() }],
    brainEvents: [],
    seq: 0,
  };
}

let S = defaults();

function emit(kind, from, to, summary, taskId, progress) {
  S.seq += 1;
  S.brainEvents.push({ seq: S.seq, ts: Date.now(), kind, from, to: to && to !== from ? to : null, summary: String(summary).slice(0, 500), taskId: taskId || null, progress: progress ?? null });
  if (S.brainEvents.length > 400) S.brainEvents = S.brainEvents.slice(-400);
  spawnPulse(S.brainEvents[S.brainEvents.length - 1]);
}
function log(text, agentId, kind) {
  S.memory.unshift({ id: uid(), agentId: agentId ?? null, kind: kind || "note", text, createdAt: nowIso() });
  if (S.memory.length > 200) S.memory = S.memory.slice(0, 200);
  const node = agentId ? `agent-${agentId}` : null;
  const kindMap = { router: "model_call", task: "task_assigned", manager: "approval_resolved", note: "memory_write", agent: "message", system: "message" };
  emit(kindMap[kind] || "message", node && kind !== "task" && kind !== "agent" ? node : "central",
    node && (kind === "task" || kind === "agent") ? node : node ? "central" : null, text);
}
const agentByName = (n) => S.agents.find((a) => a.name === n);
const agentNode = (n) => { const a = agentByName(n); return a ? `agent-${a.id}` : "central"; };
function brainContext(agentName) {
  const agent = agentName ? agentByName(agentName) : null;
  const team = agent ? S.teams.find((t) => t.id === agent.teamId) : null;
  return [
    `CENTRAL BRAIN:\n${S.settings.centralBrain}`,
    team ? `TEAM BRAIN (${team.name}):\n${team.brain}` : "",
    agent ? `AGENT BRAIN (${agent.name} — ${agent.role}):\n${agent.brain}\nAGENT MEMORY:\n${agent.memory || "(empty)"}` : "",
  ].filter(Boolean).join("\n\n");
}

/* ---------- persistence ---------- */
let saveTimer = null;
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { /* quota */ }
  if (storageMode !== "shared") return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const r = await fetch("/api/state", { method: "POST", headers: { "Content-Type": "application/json", ...(sessionStorage.getItem("appPw") ? { "x-app-password": sessionStorage.getItem("appPw") } : {}) }, body: JSON.stringify({ state: S }) });
      if (r.status === 401) { const pw = prompt("App password for shared database:"); if (pw) { sessionStorage.setItem("appPw", pw); save(); } }
    } catch (e) { /* offline: localStorage copy remains */ }
  }, 600);
}
async function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) { const parsed = JSON.parse(raw); if (parsed && parsed.teams) S = { ...defaults(), ...parsed }; }
  } catch (e) { /* fresh defaults */ }
  lastSeqSeen = S.seq || 0;
  try {
    const h = await fetch("/api/health").then((r) => r.json());
    health = h;
    if (h.sharedDb) {
      const r = await fetch("/api/state", { headers: sessionStorage.getItem("appPw") ? { "x-app-password": sessionStorage.getItem("appPw") } : {} });
      if (r.status === 401) {
        const pw = prompt("App password for shared database:");
        if (pw) { sessionStorage.setItem("appPw", pw); return load(); }
      }
      const d = await r.json();
      if (d.mode === "shared") {
        storageMode = "shared";
        if (d.state && d.state.teams) { S = { ...defaults(), ...d.state }; lastSeqSeen = S.seq || 0; }
        else save();
      }
    }
  } catch (e) { health = null; }
}

/* ---------- AI router client ---------- */
async function ai(task, prompt) {
  const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ task, prompt }) });
  const d = await r.json().catch(() => ({ ok: false, error: "AI endpoint returned non-JSON" }));
  if (!d.ok) throw new Error(d.error || "AI failed");
  const p = S.providers.find((x) => x.provider === d.provider);
  if (p) {
    const today = new Date().toISOString().slice(0, 10);
    p.usedToday = (p.usedDate === today ? p.usedToday : 0) + 1; p.usedDate = today; p.lastError = "";
  }
  log(`Model router (${task}): used ${d.provider}/${d.model}.${d.errors && d.errors.length ? " Fell back past: " + d.errors.join("; ") : ""}`, null, "router");
  save();
  return d.json;
}
const asStr = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));

/* ---------- neural brain ---------- */
const NW = 900, NH = 520;
function layout() {
  const pos = { central: { x: NW / 2, y: NH / 2 } };
  const agents = [...S.agents].sort((a, b) => a.id - b.id);
  const r = Math.min(NW, NH) * 0.38;
  agents.forEach((a, i) => {
    const ang = (2 * Math.PI * i) / Math.max(1, agents.length) - Math.PI / 2;
    pos[`agent-${a.id}`] = { x: NW / 2 + r * 1.55 * Math.cos(ang), y: NH / 2 + r * Math.sin(ang) };
  });
  return pos;
}
function nodeInfo(id) {
  if (id === "central") return { name: "Central Brain", role: "Manager mind — controls every agent", status: busy ? "working" : "idle", color: "#a3e635", brain: S.settings.centralBrain };
  const a = S.agents.find((x) => `agent-${x.id}` === id);
  if (!a) return { name: id, role: "", status: "idle", color: "#9a97b0", brain: "" };
  const team = S.teams.find((t) => t.id === a.teamId);
  return { name: a.name, role: a.role, status: a.status, color: team ? team.color : "#9a97b0", brain: a.brain, agent: a, team };
}
function spawnPulse(ev) {
  if (!ev || !ev.to || document.hidden) return;
  const key = [ev.from, ev.to].sort().join("~");
  if (pulses.filter((p) => p.key === key).length >= 4) return; // cap per link
  pulses.push({ key, from: ev.from, to: ev.to, startedAt: performance.now(), dur: 900 });
}
function neuralHtml() {
  const pos = layout();
  const links = S.agents.map((a) => {
    const p = pos[`agent-${a.id}`], c = pos.central;
    const count = S.brainEvents.filter((e) => (e.from === "central" && e.to === `agent-${a.id}`) || (e.to === "central" && e.from === `agent-${a.id}`)).length;
    return `<line x1="${c.x}" y1="${c.y}" x2="${p.x}" y2="${p.y}" stroke="${count ? "rgba(163,230,53,.55)" : "rgba(255,255,255,.16)"}" stroke-width="${count ? 2 : 1}" data-link="agent-${a.id}"><title>${esc(a.name)} ↔ Central · ${count} transfers</title></line>`;
  }).join("");
  const nodes = ["central", ...S.agents.map((a) => `agent-${a.id}`)].map((id) => {
    const info = nodeInfo(id), p = pos[id];
    const R = id === "central" ? 46 : 34;
    const working = info.status === "working";
    return `<g class="node" data-node="${id}" tabindex="0" role="button" aria-label="${esc(info.name)}">
      <circle cx="${p.x}" cy="${p.y}" r="${R + 10}" fill="${info.color}" opacity="${working ? 0.28 : 0.12}"/>
      <circle class="core" cx="${p.x}" cy="${p.y}" r="${R}" fill="#10101c" stroke="${info.color}"/>
      <text x="${p.x}" y="${p.y - 2}" font-size="${id === "central" ? 15 : 13}">${esc(info.name.split(" ")[0])}</text>
      <text x="${p.x}" y="${p.y + 15}" font-size="10" fill="${working ? "#a3e635" : "#9a97b0"}">${working ? "● working" : "idle"}</text>
    </g>`;
  }).join("");
  const recent = [...S.brainEvents].slice(-8).reverse();
  return `<section class="neural" aria-label="Neural brain network">
    ${simulated ? '<span class="sim">SIMULATED DEMO — not real activity</span>' : ""}
    <svg id="brainSvg" viewBox="0 0 ${NW} ${NH}" role="img" aria-label="Agent brain network">${links}<g id="pulseLayer"></g>${nodes}</svg>
    <div class="tooltip" id="brainTip"></div>
  </section>
  <div class="row" style="margin-top:.5rem">
    <span class="small dim"><span style="color:var(--accent)">●</span> Live · seq ${S.seq} · hover a mind for data, tap to open its dashboard. Pulses fire only on real info transfer.</span>
    <button class="btn ghost small" data-act="demo">${simulated ? "Stop demo" : "▶ Demo pulses (SIMULATED)"}</button>
  </div>
  ${selectedNode ? drawerHtml(selectedNode) : ""}
  <div class="card"><h2>⚡ Info-transfer feed (real events)</h2>
    <ul class="clean feed">${recent.map((e) => `<li class="item"><span class="mono small" style="color:var(--accent)">#${e.seq} ${esc(e.kind)}</span> <b>${esc(nodeInfo(e.from).name)}</b>${e.to ? ` → <b>${esc(nodeInfo(e.to).name)}</b>` : ""} · ${esc(e.summary)}</li>`).join("") || '<li class="item dim">No transfers yet. Assign a task or run a mission — pulses will fire here for real.</li>'}</ul>
  </div>`;
}
function drawerHtml(id) {
  const info = nodeInfo(id);
  const tasks = info.agent ? S.tasks.filter((t) => t.agentId === info.agent.id) : S.tasks;
  const steps = info.agent ? S.missionSteps.filter((s) => s.agentName === info.agent.name) : S.missionSteps;
  const mem = info.agent ? S.memory.filter((m) => m.agentId === info.agent.id) : S.memory;
  const sent = S.brainEvents.filter((e) => e.from === id).length;
  const got = S.brainEvents.filter((e) => e.to === id).length;
  return `<div class="card" id="drawer"><div class="row" style="justify-content:space-between">
    <h2 style="margin:0">${info.agent && info.agent.isManager ? "👑 " : "🧠 "}${esc(info.name)}</h2>
    <button class="btn ghost small" data-act="closeDrawer">✕ Close</button></div>
    <p class="small dim">${esc(info.role)}${info.team ? ` · ${esc(info.team.name)}` : ""} · status <b>${esc(info.status)}</b> · sent ${sent} · received ${got}</p>
    <p class="small pre"><b>Brain:</b> ${esc(info.brain || "(empty)")}</p>
    <h3>Tasks (${tasks.length})</h3><ul class="clean">${tasks.slice(0, 10).map((t) => `<li class="item">${esc(t.title)} <span class="pill" style="background:var(--surface2)">${esc(t.status)}</span></li>`).join("") || '<li class="item dim">No tasks.</li>'}</ul>
    <h3>Mission steps (${steps.length})</h3><ul class="clean">${steps.slice(0, 10).map((s) => `<li class="item">${esc(s.title)} <span class="pill" style="background:var(--surface2)">${esc(s.status)}</span>${s.result ? `<div class="small pre dim">${esc(s.result.slice(0, 400))}</div>` : ""}</li>`).join("") || '<li class="item dim">No mission steps.</li>'}</ul>
    <h3>Memory</h3><ul class="clean">${mem.slice(0, 8).map((m) => `<li class="item"><span class="mono small" style="color:var(--accent)">${esc(m.kind)}</span> ${esc(m.text)}</li>`).join("") || '<li class="item dim">Nothing remembered yet.</li>'}</ul>
  </div>`;
}
let demoTimer = null;
function toggleDemo() {
  simulated = !simulated;
  if (simulated) {
    demoTimer = setInterval(() => {
      if (!S.agents.length) return;
      const a = S.agents[Math.floor(Math.random() * S.agents.length)];
      spawnPulse({ from: Math.random() > 0.5 ? "central" : `agent-${a.id}`, to: Math.random() > 0.5 ? `agent-${a.id}` : "central" });
    }, 700);
  } else clearInterval(demoTimer);
  render();
}
function animatePulses() {
  const layer = document.getElementById("pulseLayer");
  if (layer) {
    const pos = layout(), nowMs = performance.now();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    pulses = pulses.filter((p) => nowMs - p.startedAt < p.dur);
    layer.innerHTML = pulses.map((p) => {
      const a = pos[p.from], b = pos[p.to];
      if (!a || !b) return "";
      const t = reduced ? 1 : Math.min(1, (nowMs - p.startedAt) / p.dur);
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      return `<circle cx="${x}" cy="${y}" r="6" fill="#a3e635"><animate attributeName="opacity" values="1;.4;1" dur=".4s" repeatCount="indefinite"/></circle><circle cx="${x}" cy="${y}" r="13" fill="#a3e635" opacity=".25"/>`;
    }).join("");
  }
  requestAnimationFrame(animatePulses);
}
document.addEventListener("visibilitychange", () => { if (document.hidden) pulses = []; });

/* ---------- views ---------- */
const STAGES = [["idea", "Ideas", "#9a97b0"], ["clipping", "Clipping", "#8b5cf6"], ["check", "Manager Check", "#f59e0b"], ["approved", "Approved", "#a3e635"], ["queued", "Queued", "#38bdf8"], ["posted", "Posted", "#ff5c7a"]];
const agentName = (id) => (S.agents.find((a) => a.id === id) || {}).name || "System";

function storageBanner() {
  const anyKey = health && (health.providers.gemini || health.providers.groq || health.providers.openrouter);
  if (storageMode === "shared") return `<div class="banner ok">🗄️ <b>Shared database ON</b> (Upstash free) — data syncs across your devices.${anyKey ? " Free AI key detected ✅" : " ⚠️ No AI key yet — add GEMINI_API_KEY in Vercel env vars."}</div>`;
  return `<div class="banner">💾 <b>Browser-only mode:</b> data saves in this browser (localStorage) — clearing browser data erases it. For shared storage add free Upstash vars (see Free Stack).${health && !anyKey ? " ⚠️ <b>No AI key yet:</b> dashboard/brains/tasks/clips work; AI buttons need a free GEMINI_API_KEY in Vercel → Settings → Environment Variables → Redeploy." : anyKey ? " Free AI key detected ✅" : ""}</div>`;
}

function commandHtml() {
  return `
  <div class="card"><h2>🎯 Give the team ANY task</h2>
    <p class="small dim">Manager brain breaks it into steps, specialist agents execute with their brains + shared memory, reviewer checks acceptance. Needs a free AI key.</p>
    <form data-form="mission" class="grid">
      <input name="goal" required maxlength="1000" placeholder="Goal — e.g. Plan 7 days of cricket clips for my 2 accounts" aria-label="Mission goal">
      <input name="acceptance" maxlength="1000" placeholder="Done means… e.g. 7 hooks + captions + posting times" aria-label="Acceptance criteria">
      <div><button class="btn" ${busy ? "disabled" : ""}>🧠 Manager: Plan It</button></div>
    </form>
    <div class="grid" style="margin-top:1rem">${S.missions.map((m) => `
      <div class="kv"><b>${esc(m.goal)}</b>
      <div class="mono small" style="color:var(--accent)">● ${esc(m.status)} · ${fmt(m.createdAt)}</div>
      ${m.acceptance ? `<div class="small dim">Done means: ${esc(m.acceptance)}</div>` : ""}
      <ol>${S.missionSteps.filter((s) => s.missionId === m.id).map((s) => `<li class="small"><b>${esc(s.agentName)}</b> — ${esc(s.title)} <span class="pill" style="background:var(--surface)">${esc(s.status)}</span>${s.result ? `<div class="pre dim">${esc(s.result.slice(0, 900))}</div>` : ""}</li>`).join("")}</ol>
      ${m.verdict ? `<p class="small pre">${esc(m.verdict)}</p>` : ""}
      <div class="row"><button class="btn small" data-act="runMission" data-id="${m.id}" ${busy ? "disabled" : ""}>▶ Run Mission</button>
      <button class="btn ghost small" data-act="delMission" data-id="${m.id}">Delete</button></div></div>`).join("") || '<p class="dim small">No missions yet.</p>'}</div>
  </div>
  <div class="card"><h2>🤖 Agent team status</h2><div class="grid grid2">
    ${S.teams.map((t) => `<div class="kv"><b style="color:${esc(t.color)}">${esc(t.name)}</b>
      ${S.agents.filter((a) => a.teamId === t.id).map((a) => `<div class="small"><span style="color:${a.status === "working" ? "var(--accent)" : "var(--dim)"}">●</span> <b>${esc(a.name)}</b>${a.isManager ? " 👑" : ""} <span class="dim">— ${esc(a.role)} · ${esc(a.status)}</span></div>`).join("") || '<div class="small dim">No agents yet.</div>'}
    </div>`).join("")}</div>
    <p style="margin-top:.75rem"><button class="btn ghost small" data-act="go" data-tab="agents">Edit agents &amp; brains →</button></p>
  </div>
  <div class="card"><h2>🧠 Central Brain (controls every agent)</h2>
    <form data-form="settings" class="grid">
      <div><label>What should research hunt for? (niche)</label><input name="niche" required maxlength="500" value="${esc(S.settings.niche)}"></div>
      <div><label>Central brain rules</label><textarea name="centralBrain" rows="6" maxlength="6000">${esc(S.settings.centralBrain)}</textarea></div>
      <div class="row"><button class="btn">Save Brain</button>
      <label style="margin:0"><input type="checkbox" name="autopilot" ${S.settings.autopilot ? "checked" : ""} style="width:auto"> Autopilot research (needs Vercel Cron/GitHub Actions on this port — see README)</label></div>
    </form>
  </div>
  <div class="card"><h2>✅ Tasks (agents remember these)</h2>
    <form data-form="task" class="row">
      <input name="title" required maxlength="200" placeholder="e.g. Find 5 cricket clip ideas today" aria-label="New task" style="flex:1;min-width:12rem">
      <select name="agentId" aria-label="Assign to agent" style="width:auto"><option value="">Any agent</option>${S.agents.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}</select>
      <button class="btn">Assign</button>
    </form>
    <ul class="clean">${S.tasks.slice(0, 20).map((t) => `<li class="item row" style="justify-content:space-between"><span><b>${esc(agentName(t.agentId))}</b> · ${esc(t.title)}</span>
      <span class="row"><select data-act-change="taskStatus" data-id="${t.id}" aria-label="Task status" style="width:auto">
        ${["todo", "doing", "done"].map((s) => `<option ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}</select>
      <button class="btn ghost small" data-act="delTask" data-id="${t.id}" aria-label="Delete task">✕</button></span></li>`).join("") || '<li class="item dim">No tasks yet.</li>'}</ul>
  </div>
  <div class="card"><h2>💾 Team memory (everything remembered)</h2>
    <form data-form="memory" class="row"><input name="text" required maxlength="1000" placeholder="Teach the team something…" aria-label="Memory note" style="flex:1">
    <button class="btn">Remember</button></form>
    <ul class="clean">${S.memory.slice(0, 20).map((m) => `<li class="item"><span class="mono small" style="color:var(--accent)">${esc(m.kind)}</span> <b>${esc(agentName(m.agentId))}</b> · ${esc(m.text)}<div class="small dim">${fmt(m.createdAt)}</div></li>`).join("")}</ul>
  </div>`;
}

function agentsHtml() {
  return S.teams.map((t) => `<div class="card"><h2 style="color:${esc(t.color)}">${esc(t.name)}</h2>
    <p class="small"><b>Team brain:</b> <span class="dim">${esc(t.brain || "(empty)")}</span></p>
    <details><summary class="small" style="cursor:pointer;font-weight:800">Edit team brain</summary>
      <form data-form="team" class="grid" style="margin-top:.5rem"><input type="hidden" name="id" value="${t.id}">
      <input name="name" required maxlength="80" value="${esc(t.name)}" aria-label="Team name">
      <textarea name="brain" rows="4" maxlength="4000" aria-label="Team brain">${esc(t.brain)}</textarea>
      <div class="row"><input type="color" name="color" value="${esc(t.color)}" style="width:5rem" aria-label="Team color"><button class="btn small">Save team</button>
      <button type="button" class="btn ghost small" data-act="delTeam" data-id="${t.id}">Delete team</button></div></form></details>
    <div class="grid grid2" style="margin-top:.75rem">${S.agents.filter((a) => a.teamId === t.id).map((a) => `
      <div class="kv"><b>${a.isManager ? "👑" : "🤖"} ${esc(a.name)}</b> <span class="mono small" style="color:var(--accent)">${esc(a.status)}</span>
      <div class="small dim">${esc(a.role)}</div><p class="small">${esc(a.brain)}</p>
      ${a.memory ? `<p class="small dim">💾 ${esc(a.memory)}</p>` : ""}
      <details><summary class="small" style="cursor:pointer;font-weight:800">Edit brain</summary>
        <form data-form="agent" class="grid" style="margin-top:.5rem"><input type="hidden" name="id" value="${a.id}">
        <input name="name" required maxlength="80" value="${esc(a.name)}" aria-label="Agent name">
        <input name="role" maxlength="200" value="${esc(a.role)}" aria-label="Task role">
        <select name="teamId" aria-label="Team">${S.teams.map((x) => `<option value="${x.id}" ${x.id === a.teamId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <textarea name="brain" rows="5" maxlength="4000" aria-label="Agent brain">${esc(a.brain)}</textarea>
        <textarea name="memory" rows="2" maxlength="4000" placeholder="Memory (only this agent)" aria-label="Agent memory">${esc(a.memory)}</textarea>
        <label style="margin:0"><input type="checkbox" name="isManager" ${a.isManager ? "checked" : ""} style="width:auto"> Manager (can approve/reject)</label>
        <div class="row"><button class="btn small">Save agent</button>
        <button type="button" class="btn ghost small" data-act="delAgent" data-id="${a.id}">Delete</button></div></form></details>
      </div>`).join("")}</div></div>`).join("") + `
  <div class="card"><h2>＋ New agent / team</h2><div class="grid grid2">
    <form data-form="agent" class="grid"><input type="hidden" name="id" value="">
      <input name="name" required maxlength="80" placeholder="Agent name — e.g. Meme Master" aria-label="New agent name">
      <input name="role" maxlength="200" placeholder="Task role" aria-label="New agent role">
      <select name="teamId" aria-label="Team">${S.teams.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>
      <textarea name="brain" rows="4" maxlength="4000" placeholder="Brain: You are… Your job is… Always… Never…" aria-label="New agent brain"></textarea>
      <textarea name="memory" rows="2" maxlength="4000" placeholder="Memory" aria-label="New agent memory"></textarea>
      <label style="margin:0"><input type="checkbox" name="isManager" style="width:auto"> Manager</label>
      <div><button class="btn">＋ New Agent</button></div></form>
    <form data-form="team" class="grid"><input type="hidden" name="id" value="">
      <input name="name" required maxlength="80" placeholder="Team name" aria-label="New team name">
      <textarea name="brain" rows="4" maxlength="4000" placeholder="Team brain (how this group thinks)" aria-label="New team brain"></textarea>
      <input type="color" name="color" value="#84cc16" style="width:5rem" aria-label="New team color">
      <div><button class="btn ghost">＋ New Team</button></div></form>
  </div></div>`;
}

function clipsHtml() {
  return `<div class="card"><h2>🔎 Research Team — trend hunt</h2>
    <p class="small dim">Honest note for this standalone port: there is no live web-search key, so Scout uses the free model's knowledge to propose trend opportunities — treat them as ideas to verify, not live facts. (In the Muse version, research uses live web search.)</p>
    <form data-form="research" class="row"><input name="query" maxlength="300" placeholder="Leave empty for your niche: ${esc(S.settings.niche)}" aria-label="Research topic" style="flex:1;min-width:12rem">
    <button class="btn" ${busy ? "disabled" : ""}>${busy ? "Hunting…" : "Hunt Trends"}</button></form></div>
  <div class="grid grid2" style="margin-top:1rem">${S.trends.map((t) => `
    <article class="card" style="margin-top:0"><div class="mono small" style="color:var(--accent)">${fmt(t.createdAt)} · ${esc(t.sourceName || "AI idea — verify")}</div>
    <h3 style="margin:.3rem 0">${esc(t.topic)}</h3>
    <p class="small"><b>Why hot:</b> ${esc(t.why)}</p><p class="small"><b>Our angle:</b> ${esc(t.angle)}</p>
    <p class="kv small"><b>🎯 Hook:</b> “${esc(t.hook)}”</p>
    <div class="row"><button class="btn small" data-act="trendToClip" data-id="${t.id}">✂️ Make Clip</button>
    ${t.sourceUrl ? `<a href="${esc(t.sourceUrl)}" target="_blank" rel="noopener">Source ↗</a>` : ""}
    <button class="btn ghost small" data-act="delTrend" data-id="${t.id}" aria-label="Delete trend">✕</button></div></article>`).join("")}</div>
  ${S.trends.length ? "" : '<div class="card dim">No trends yet. Tap Hunt Trends (needs free AI key).</div>'}
  <div class="card"><h2>✂️ Add a clip idea / source video</h2>
    <form data-form="clip" class="grid">
      <input name="title" required maxlength="200" placeholder="Clip title / topic" aria-label="Clip title">
      <input name="sourceUrl" maxlength="1000" placeholder="Source video link (YouTube / Instagram) — optional" aria-label="Source link">
      <textarea name="notes" rows="2" maxlength="2000" placeholder="Notes for the clipping team…" aria-label="Clip notes"></textarea>
      <div><button class="btn">＋ Add to Pipeline</button></div></form></div>
  <div class="grid" style="margin-top:1rem">${S.clips.map((c) => {
    const stage = STAGES.find((s) => s[0] === c.status) || STAGES[0];
    return `<article class="card" style="margin-top:0"><b>${esc(c.title)}</b>
    <div class="mono small" style="color:${stage[2]}">● ${stage[1]} · ${fmt(c.createdAt)}${c.views ? ` · ${Number(c.views).toLocaleString("en-IN")} views` : ""}</div>
    ${c.hook ? `<p class="kv small"><b>🎯</b> “${esc(c.hook)}”</p>` : ""}
    ${c.verdict ? `<p class="small">${esc(c.verdict)}</p>` : ""}
    <div class="row">
      <button class="btn violet small" data-act="clipPlan" data-id="${c.id}" ${busy ? "disabled" : ""}>🧠 Make Clip Plan</button>
      <button class="btn amber small" data-act="managerCheck" data-id="${c.id}" ${busy || !c.caption ? "disabled" : ""}>👑 Manager Check</button>
      <button class="btn ghost small" data-act="copyPack" data-id="${c.id}" ${c.caption ? "" : "disabled"}>📋 Copy Pack</button>
      <button class="btn ghost small" data-act="delClip" data-id="${c.id}" aria-label="Delete clip">✕</button>
    </div>
    <details style="margin-top:.5rem"><summary class="small" style="cursor:pointer;font-weight:800">Open details / queue / views</summary>
      <div class="grid small" style="margin-top:.5rem">
      ${c.sourceUrl ? `<p>Source: <a href="${esc(c.sourceUrl)}" target="_blank" rel="noopener">open ↗</a></p>` : ""}
      ${c.notes ? `<p class="pre"><b>Notes:</b> ${esc(c.notes)}</p>` : ""}
      ${c.caption ? `<p class="kv pre"><b>Caption:</b>\n${esc(c.caption)}\n\n${esc(c.hashtags)}</p>` : ""}
      ${c.checklist ? `<p class="kv pre"><b>Edit checklist:</b>\n${esc(c.checklist)}</p>` : ""}
      <form data-form="queue" class="row"><input type="hidden" name="clipId" value="${c.id}">
        <select name="accountId" required aria-label="Queue for account" style="flex:1"><option value="">Queue for account…</option>
        ${S.accounts.map((a) => `<option value="${a.id}">${a.platform === "youtube" ? "▶️" : "📸"} ${esc(a.handle)}</option>`).join("")}</select>
        <input type="datetime-local" name="scheduledAt" aria-label="Scheduled time" style="width:auto">
        <button class="btn small">🚀 Queue</button></form>
      ${S.accounts.length ? "" : '<span class="dim">Add an account in the Post tab first.</span>'}
      <form data-form="views" class="row"><input type="hidden" name="id" value="${c.id}">
        <label style="margin:0">Views</label><input type="number" name="views" min="0" value="${c.views || 0}" style="width:8rem">
        <button class="btn ghost small">Save views</button>
        <label style="margin:0">Stage</label><select data-act-change="clipStage" data-id="${c.id}" style="width:auto">
        ${STAGES.map((s) => `<option value="${s[0]}" ${c.status === s[0] ? "selected" : ""}>${s[1]}</option>`).join("")}</select></form>
      </div></details></article>`;
  }).join("") || '<div class="card dim">No clips yet.</div>'}</div>`;
}

function postHtml() {
  return `<div class="card"><h2>📱 Your accounts (YouTube + Instagram)</h2>
    <form data-form="account" class="grid grid2">
      <select name="platform" aria-label="Platform"><option value="instagram">📸 Instagram</option><option value="youtube">▶️ YouTube</option></select>
      <input name="handle" required maxlength="120" placeholder="@handle or channel name" aria-label="Account handle">
      <input name="niche" maxlength="200" placeholder="Niche — e.g. cricket clips" aria-label="Account niche">
      <input name="times" maxlength="200" placeholder="Posting times — e.g. 12 PM, 7 PM daily" aria-label="Posting times">
      <div><button class="btn">＋ Add Account</button></div></form>
    <div class="grid grid2" style="margin-top:1rem">${S.accounts.map((a) => `
      <div class="kv"><b>${a.platform === "youtube" ? "▶️" : "📸"} ${esc(a.handle)}</b>
      <div class="small dim">${esc(a.niche || "No niche set")}${a.times ? ` · ${esc(a.times)}` : ""}</div>
      <div class="small">Connection: <b>${esc(a.statusNote)}</b></div>
      <div class="row" style="margin-top:.4rem"><button class="btn ghost small" data-act="toggleAccount" data-id="${a.id}">${a.statusNote === "Connected ✅" ? "Mark not connected" : "Mark connected"}</button>
      <button class="btn ghost small" data-act="delAccount" data-id="${a.id}">Delete</button></div></div>`).join("") || '<p class="dim small">No accounts yet.</p>'}</div>
    <div class="banner">⚡ <b>Honest auto-post status:</b> this standalone site cannot post to Instagram/YouTube by itself — that needs each platform's official API + your account authorization. Queue + Copy Pack + post manually in 30 seconds, then mark Posted with the link. In the Muse version, “Ask Nix to Post” uses connected accounts.</div>
  </div>
  <div class="card"><h2>🚀 Posting queue</h2><div class="grid">
    ${S.queue.map((q) => {
      const clip = S.clips.find((c) => c.id === q.clipId), acc = S.accounts.find((a) => a.id === q.accountId);
      if (!clip || !acc) return "";
      return `<div class="kv"><b>${esc(clip.title)}</b>
      <div class="small dim">${acc.platform === "youtube" ? "▶️" : "📸"} ${esc(acc.handle)} · ${q.scheduledAt ? "⏰ " + esc(q.scheduledAt.replace("T", " ")) : "Post ASAP"} · <b>${esc(q.status)}</b></div>
      ${q.postUrl ? `<a href="${esc(q.postUrl)}" target="_blank" rel="noopener">View post ↗</a>` : ""}
      <div class="row" style="margin-top:.4rem"><button class="btn ghost small" data-act="copyCaption" data-id="${clip.id}">📋 Copy Caption</button>
      <button class="btn ghost small" data-act="delQueue" data-id="${q.id}">✕ Remove</button></div>
      <form data-form="posted" class="row" style="margin-top:.4rem"><input type="hidden" name="id" value="${q.id}">
        <input name="postUrl" maxlength="1000" placeholder="Paste post link after posting…" value="${esc(q.postUrl || "")}" aria-label="Posted link" style="flex:1">
        <button class="btn small">Mark Posted</button></form></div>`;
    }).join("") || '<p class="dim small">Queue empty. Approve a clip, open it in Clips, queue it here.</p>'}
  </div>
  <p style="margin-top:1rem"><button class="btn ghost small" data-act="export">⬇️ Export all data (JSON backup, no keys)</button>
  <label class="btn ghost small" style="display:inline-block;margin:0">⬆️ Import JSON<input type="file" id="importFile" accept="application/json" style="display:none"></label></p></div>`;
}

function codeHtml() {
  return `<div class="card"><h2>💻 Code Loop — code → test → fix → review</h2>
    <p class="small dim">Coder agent writes JavaScript + tests, tests run for real in a sandboxed frame in your browser, failures feed exact errors back for fix iterations, reviewer approves only if tests pass. Honest: scaffolding gets free models closer to Claude-level, cannot guarantee it. Needs a free AI key.</p>
    <form data-form="code" class="grid">
      <input name="title" required maxlength="200" placeholder="Title — e.g. Slugify function" aria-label="Code task title">
      <textarea name="task" required maxlength="3000" placeholder="Coding task in detail…" aria-label="Coding task"></textarea>
      <input name="acceptance" maxlength="1000" placeholder="Acceptance criteria — e.g. handles Hindi text, empty string, symbols" aria-label="Acceptance criteria">
      <label>Max fix iterations <input type="number" name="maxIter" min="1" max="6" value="3" style="width:6rem"></label>
      <div><button class="btn" ${busy ? "disabled" : ""}>${busy ? "Loop running…" : "▶ Start Code Loop"}</button></div>
    </form></div>
  <div class="grid" style="margin-top:1rem">${S.codeRuns.map((r) => `
    <article class="card" style="margin-top:0"><b>${esc(r.title)}</b>
    <div class="mono small" style="color:var(--accent)">● ${esc(r.status)} · ${fmt(r.createdAt)}</div>
    <p class="small dim">${esc(r.task)}</p>
    ${r.verdict ? `<p class="small pre">${esc(r.verdict)}</p>` : ""}
    <details><summary class="small" style="cursor:pointer;font-weight:800">Code, tests &amp; log</summary>
      <p class="small"><b>Log</b></p><pre class="kv small pre">${esc(r.log || "")}</pre>
      <p class="small"><b>Code</b></p><pre class="kv small pre">${esc(r.code || "")}</pre>
      <p class="small"><b>Tests</b></p><pre class="kv small pre">${esc(r.tests || "")}</pre></details>
    <div class="row" style="margin-top:.5rem"><button class="btn ghost small" data-act="copyCode" data-id="${r.id}">📋 Copy code</button>
    <button class="btn ghost small" data-act="delCode" data-id="${r.id}">Delete</button></div></article>`).join("") || '<div class="card dim">No code runs yet.</div>'}</div>`;
}

const PROVIDER_INFO = {
  gemini: { name: "Google Gemini (free tier)", getKey: "Free key: Google AI Studio → API Keys → Create API key (no card). Set as GEMINI_API_KEY in Vercel env vars.", limits: "Flash-Lite ≈500 requests/day free; Flash ≈20/day. Per project, resets midnight Pacific. Free-tier prompts may be used by Google to improve products — don't send private stuff.", source: "https://apifreellm.com/en/providers/google" },
  groq: { name: "Groq (free plan, super fast)", getKey: "Free key: Groq Console → API Keys. Set as GROQ_API_KEY in Vercel env vars.", limits: "gpt-oss-120b ≈30 req/min, up to ~1,000 req/day (Dec 2026 readings vary — check console Limits).", source: "https://www.aimastery.page/guides/free-llm-apis-free-tier-limits" },
  openrouter: { name: "OpenRouter (:free models)", getKey: "Free key: OpenRouter → Keys. Set as OPENROUTER_API_KEY in Vercel env vars.", limits: "20 req/min, 50 requests/day on free models. Roster changes often.", source: "https://humanrank.ai/best/free-llm-apis/" },
};
function freeHtml() {
  const today = new Date().toISOString().slice(0, 10);
  return `<div class="card"><h2>💸 100% Free Stack — ₹0 design</h2>
    <div class="grid grid2 small">
      <div class="kv"><b>🧠 Brains:</b> Gemini free + Groq free + OpenRouter free, routed in that order with automatic fallback. Keys live only in Vercel env vars — never in GitHub, never in the browser.</div>
      <div class="kv"><b>🏠 Hosting:</b> GitHub free repo + Vercel free Hobby. This page is exactly that deployment.</div>
      <div class="kv"><b>🗄️ Database:</b> ${storageMode === "shared" ? "Upstash Redis free — shared across devices ✅" : "Browser localStorage right now. Add free Upstash Redis vars for shared storage (steps below)."}</div>
      <div class="kv"><b>🔀 Router:</b> every AI call tries Gemini → Groq → OpenRouter. Quota/error → next free model. Switches are logged in team memory + brain feed.</div>
    </div>
    <div class="banner">Honest free limits: daily quotas can change; when all end, AI pauses till reset. Posting needs platform APIs + your authorization — no free API posts without that.</div>
  </div>
  ${S.providers.map((p) => {
    const info = PROVIDER_INFO[p.provider] || { name: p.provider, getKey: "", limits: "", source: "" };
    const used = p.usedDate === today ? p.usedToday : 0;
    const pct = p.dailyQuota ? Math.min(100, Math.round((used / p.dailyQuota) * 100)) : 0;
    const configured = health ? Boolean(health.providers[p.provider]) : false;
    return `<div class="card"><h2>🔑 ${esc(info.name)} ${configured ? "✅ key set in Vercel" : "— no key yet"}</h2>
    <p class="small dim">${esc(info.getKey)}</p><p class="small">${esc(info.limits)} ${info.source ? `<a href="${info.source}" target="_blank" rel="noopener">source ↗</a>` : ""}</p>
    <div class="row" style="justify-content:space-between"><span class="small">Today's free quota used (counted by this dashboard)</span><b class="mono">${used} / ${p.dailyQuota}</b></div>
    <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%;background:${pct > 85 ? "var(--coral)" : "var(--accent)"}"></i></div>
    ${p.lastError ? `<p class="small" style="color:var(--coral)">Last error: ${esc(p.lastError)}</p>` : ""}
    <form data-form="provider" class="row" style="margin-top:.6rem"><input type="hidden" name="id" value="${p.id}">
      <input name="model" required maxlength="120" value="${esc(p.model)}" aria-label="Model" style="flex:1;min-width:10rem">
      <label style="margin:0">Quota/day <input type="number" name="dailyQuota" min="0" value="${p.dailyQuota}" style="width:7rem"></label>
      <button class="btn small">Save</button>
      <button type="button" class="btn ghost small" data-act="testProvider" data-id="${p.id}">▶ Test</button></form>
    <p class="small dim">Model here is a label for quota tracking; the actual model used is set by env var (${p.provider.toUpperCase()}_MODEL) or the free default in <code>api/ai.js</code>.</p></div>`;
  }).join("")}
  <div class="card"><h2>🚀 Setup checklist (GitHub + Vercel, exact)</h2>
    <ol class="small" style="line-height:1.7">
      <li>GitHub repo <b>Keyscore007/Agents</b>: delete the old <code>.zip</code> file and the nested <code>clips-mega-tool-github/</code> folder.</li>
      <li>Unzip the new zip on PC → open the folder → select <b>ALL files inside</b> (index.html must be one of them) → GitHub <b>Add file → Upload files</b> → drag → <b>Commit changes</b>. Files sit at repo <b>root</b>, no folder around them.</li>
      <li>Vercel auto-redeploys on commit. Root Directory must be <b>empty / ./</b> (repo root). Framework preset: <b>Other</b>. No build settings needed — <code>vercel.json</code> handles it.</li>
      <li>Free AI key: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> → Create API key → Vercel Project → <b>Settings → Environment Variables</b> → <code>GEMINI_API_KEY</code> = your key → <b>Redeploy</b>.</li>
      <li>Optional shared DB: <a href="https://upstash.com" target="_blank" rel="noopener">Upstash</a> free Redis → copy REST URL + token → Vercel env <code>UPSTASH_REDIS_REST_URL</code>, <code>UPSTASH_REDIS_REST_TOKEN</code> (+ optional <code>APP_PASSWORD</code>) → Redeploy.</li>
      <li>Open your Vercel URL — dashboard at <code>/</code>. Bookmark it. 🎉</li>
    </ol>
    <div class="row"><button class="btn ghost small" data-act="export">⬇️ Export brains + data (JSON, no keys)</button>
    <button class="btn ghost small" data-act="resetAll">↺ Reset to fresh team</button></div>
  </div>`;
}

/* ---------- render + wiring ---------- */
function render() {
  const counts = STAGES.map(([k, label, color]) => ({ k, label, color, n: S.clips.filter((c) => c.status === k).length }));
  const views = S.clips.reduce((a, c) => a + (Number(c.views) || 0), 0);
  const body = { command: commandHtml, agents: agentsHtml, clips: clipsHtml, code: codeHtml, post: postHtml, free: freeHtml }[tab]();
  $app.innerHTML = `<main>
    ${neuralHtml()}
    ${storageBanner()}
    <p class="small dim" style="margin-top:.75rem">Missions · Clips · Code loop · Manager checks. ${S.agents.length} agents · ${S.teams.length} teams · ${S.accounts.length} accounts · ${views.toLocaleString("en-IN")} views logged</p>
    <div class="stage-grid">${counts.map((s) => `<button class="stage" data-act="go" data-tab="clips" aria-label="${s.label}: ${s.n} clips"><b style="color:${s.color}">${s.n}</b><span>${s.label}</span></button>`).join("")}</div>
    <div class="row" style="margin-top:.75rem">
      <button class="btn" data-act="researchNow" ${busy ? "disabled" : ""}>${busy ? "Agents working…" : "🔎 Run Research Now"}</button>
      <button class="btn ghost" data-act="go" data-tab="clips">✂️ Clipping Pipeline</button>
      <button class="btn ghost" data-act="go" data-tab="post">🚀 Posting Queue (${S.queue.filter((q) => q.status === "queued").length})</button>
    </div>
    ${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ""}
    ${body}
    <nav class="tabs" aria-label="Sections"><div class="inner">
      ${[["command", "⌂", "Command"], ["agents", "🧠", "Agents"], ["clips", "✂️", "Clips"], ["code", "💻", "Code Loop"], ["post", "🚀", "Post"], ["free", "💸", "Free Stack"]]
        .map(([k, ic, label]) => `<button data-act="go" data-tab="${k}" class="${tab === k ? "on" : ""}" aria-label="${label}" aria-current="${tab === k}"><span class="ic">${ic}</span>${label}</button>`).join("")}
    </div></nav>
  </main>`;
  wireBrain();
}
function wireBrain() {
  const tip = document.getElementById("brainTip");
  document.querySelectorAll("[data-node]").forEach((el) => {
    const id = el.getAttribute("data-node");
    const show = () => {
      const info = nodeInfo(id);
      const last = [...S.brainEvents].reverse().find((e) => e.from === id || e.to === id);
      tip.innerHTML = `<b>${esc(info.name)}</b> · ${esc(info.status)}<br><span class="dim">${esc(info.role)}</span>${last ? `<br>Last: ${esc(last.summary.slice(0, 120))}<br><span class="dim">seq #${last.seq} · ${new Date(last.ts).toLocaleTimeString("en-IN")}</span>` : "<br>No transfers yet."}`;
      tip.style.display = "block";
      const svg = document.getElementById("brainSvg").getBoundingClientRect();
      const p = layout()[id];
      tip.style.left = Math.min(svg.width - 260, (p.x / NW) * svg.width + 14) + "px";
      tip.style.top = Math.max(6, (p.y / NH) * svg.height - 30) + "px";
    };
    el.addEventListener("mouseenter", show);
    el.addEventListener("focus", show);
    el.addEventListener("mouseleave", () => { tip.style.display = "none"; });
    el.addEventListener("click", () => { selectedNode = selectedNode === id ? null : id; render(); document.getElementById("drawer")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.click(); } });
  });
}
async function runBusy(fn, workingMsg) {
  if (busy) return;
  busy = true; if (workingMsg) notice = workingMsg; render();
  try { notice = await fn(); }
  catch (e) { notice = `⚠️ ${e.message}`; }
  busy = false; save(); render();
}

/* ---------- AI workflows ---------- */
async function doResearch(query) {
  const niche = (query || "").trim() || S.settings.niche;
  const scout = agentByName("Scout"); if (scout) scout.status = "working"; render();
  try {
    const out = await ai("research", `${brainContext("Scout")}\n\nYou are the research team. Propose the 5 strongest short-video trend opportunities for Indian audiences around "${niche}". These are ideas from your knowledge, NOT live facts — do not invent view counts, dates or source URLs. Return {"trends":[{"topic":"short","why":"why this can blow up (emotion/audience)","angle":"our original clip angle","hook":"first-2-seconds Hinglish hook"}]} with at most 5 trends.`);
    const trends = (Array.isArray(out.trends) ? out.trends : []).slice(0, 5).filter((t) => t && t.topic);
    trends.forEach((t) => S.trends.unshift({ id: uid(), topic: asStr(t.topic), why: asStr(t.why), angle: asStr(t.angle), hook: asStr(t.hook), sourceUrl: null, sourceName: "AI idea — verify", niche, createdAt: nowIso() }));
    if (scout) S.tasks.unshift({ id: uid(), agentId: scout.id, title: `Research run: ${niche.slice(0, 80)}`, detail: `${trends.length} trend ideas.`, status: "done", createdAt: nowIso() });
    log(`Scout research run: ${trends.length} trend ideas saved for "${niche}".`, scout ? scout.id : null, "research");
    return `Research done — ${trends.length} trend cards saved. Verify before posting (AI ideas, not live data).`;
  } finally { if (scout) scout.status = "idle"; }
}
async function doMissionPlan(goal, acceptance) {
  const plan = await ai("general", `${brainContext("Controller")}\n\nYou are the manager of an autonomous agent team. Decompose this goal into 3-6 concrete steps. Assign each to the best specialist from: ${S.agents.map((a) => `${a.name} (${a.role})`).join("; ")}. If none fits, assign "Controller".\nGOAL: ${goal}\nACCEPTANCE: ${acceptance || "goal fully achieved with evidence"}\nReturn {"steps":[{"agentName":"","title":"short step","detail":"exactly what to do and what output proves it"}]}`);
  const steps = (Array.isArray(plan.steps) ? plan.steps : []).slice(0, 6).filter((s) => s && s.title);
  if (!steps.length) throw new Error("Manager could not plan this. Reword the goal and retry.");
  const mission = { id: uid(), goal, acceptance, status: "planned", verdict: "", createdAt: nowIso() };
  S.missions.unshift(mission);
  steps.forEach((s) => {
    S.missionSteps.push({ id: uid(), missionId: mission.id, agentName: asStr(s.agentName) || "Controller", title: asStr(s.title), detail: asStr(s.detail), result: "", status: "todo" });
    emit("task_assigned", "central", agentNode(asStr(s.agentName)), `Mission step: ${asStr(s.title)}`, `mission-${mission.id}`);
  });
  log(`Mission planned: "${goal}" → ${steps.length} steps.`, null, "mission");
  return `Mission planned: ${steps.length} steps. Tap Run Mission and the team executes.`;
}
async function doMissionRun(id) {
  const m = S.missions.find((x) => x.id === id); if (!m) throw new Error("Mission not found.");
  m.status = "running"; render();
  const steps = S.missionSteps.filter((s) => s.missionId === id);
  const prior = [];
  for (const step of steps) {
    if (step.status === "done" && step.result) { prior.push(`${step.title}: ${step.result.slice(0, 400)}`); continue; }
    const agent = agentByName(step.agentName); if (agent) agent.status = "working"; render();
    try {
      const out = await ai("general", `${brainContext(step.agentName)}\n\nMISSION GOAL: ${m.goal}\nACCEPTANCE: ${m.acceptance || "goal achieved with evidence"}\nPREVIOUS RESULTS:\n${prior.join("\n") || "(none)"}\n\nYOUR STEP: ${step.title}\nDETAIL: ${step.detail}\nDo this step completely and concretely. No placeholders. Return {"result":"full output of this step","evidence":"what proves it is correct"}`);
      step.result = `${asStr(out.result)}\n\nEvidence: ${asStr(out.evidence)}`.trim();
      step.status = "done"; prior.push(`${step.title}: ${step.result.slice(0, 400)}`);
      emit("task_done", agentNode(step.agentName), "central", `${step.agentName} finished "${step.title}"`, `mission-${m.id}`);
    } catch (e) { step.status = "failed"; step.result = `Failed: ${e.message}`; }
    if (agent) agent.status = "idle"; save(); render();
  }
  const review = await ai("manager", `${brainContext("Controller")}\n\nReview this mission against acceptance.\nGOAL: ${m.goal}\nACCEPTANCE: ${m.acceptance || "goal achieved"}\nSTEP RESULTS:\n${steps.map((s) => `- ${s.title} [${s.status}]: ${s.result.slice(0, 600)}`).join("\n")}\nReturn {"approved":true/false,"score":1-10,"notes":"verdict + exact gaps if any"}`);
  m.verdict = `${review.approved ? "✅ APPROVED" : "🔁 NOT YET"} · Score ${Math.round(Number(review.score) || 5)}/10 — ${asStr(review.notes)}`;
  m.status = review.approved ? "done" : "needs-work";
  log(`Mission "${m.goal.slice(0, 60)}" reviewed: ${m.verdict}`, null, "manager");
  return m.verdict;
}
function runTestsInSandbox(code, tests) {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts";
    frame.style.display = "none";
    const harness = `<!doctype html><script>
      const results=[];let passed=0,failed=0;
      function assert(cond,msg){if(cond){passed++;results.push("PASS: "+(msg||""));}else{failed++;results.push("FAIL: "+(msg||"assertion"));}}
      function assertEqual(a,b,msg){assert(JSON.stringify(a)===JSON.stringify(b),(msg||"equal")+" expected "+JSON.stringify(b)+" got "+JSON.stringify(a));}
      try{ ${code}\n; ${tests} }catch(e){failed++;results.push("ERROR: "+e.message);}
      parent.postMessage({type:"code-test",passed,failed,results}, "*");
    <\/script>`;
    const timer = setTimeout(() => { cleanup(); resolve({ passed: 0, failed: 1, results: ["ERROR: test timeout (5s)"] }); }, 5000);
    function onMsg(e) { if (e.data && e.data.type === "code-test") { cleanup(); resolve(e.data); } }
    function cleanup() { clearTimeout(timer); window.removeEventListener("message", onMsg); frame.remove(); }
    window.addEventListener("message", onMsg);
    frame.srcdoc = harness;
    document.body.appendChild(frame);
  });
}
async function doCodeLoop(title, task, acceptance, maxIter) {
  const run = { id: uid(), title, task, acceptance, code: "", tests: "", status: "running", log: "", verdict: "", createdAt: nowIso() };
  S.codeRuns.unshift(run); render();
  let feedback = "";
  for (let i = 1; i <= maxIter; i++) {
    const out = await ai("code", `${brainContext("Controller")}\n\nYou are a senior coder agent. Write clean JavaScript (no imports, plain functions) for this task, plus tests using assert(cond,msg) and assertEqual(a,b,msg) helpers that will be provided.\nTASK: ${task}\nACCEPTANCE: ${acceptance || "task fully works"}\n${feedback ? `PREVIOUS ATTEMPT FAILED. Fix exactly these errors:\n${feedback}\nPrevious code:\n${run.code}` : ""}\nReturn {"code":"the JavaScript code only","tests":"test code using assert/assertEqual, at least 8 tests incl. edge cases","explanation":"what changed and why"}`);
    run.code = asStr(out.code); run.tests = asStr(out.tests);
    const res = await runTestsInSandbox(run.code, run.tests);
    run.log += `\nIteration ${i}: ${res.passed} passed, ${res.failed} failed.\n${res.results.join("\n")}\n${asStr(out.explanation)}`;
    emit("task_progress", "central", agentNode("Controller"), `Code loop "${title}" iteration ${i}: ${res.passed} pass / ${res.failed} fail`, `code-${run.id}`, i / maxIter);
    save(); render();
    if (res.failed === 0 && res.passed > 0) {
      const review = await ai("manager", `Review this code against acceptance. TASK: ${task}\nACCEPTANCE: ${acceptance}\nCODE:\n${run.code}\nTESTS: ${res.passed} passed, 0 failed.\nReturn {"approved":true/false,"score":1-10,"notes":"verdict"}`);
      run.verdict = `${review.approved ? "✅ APPROVED" : "🔁 REVIEWER SENDS BACK"} · Score ${Math.round(Number(review.score) || 5)}/10 — ${asStr(review.notes)} (iteration ${i}, ${res.passed} tests pass)`;
      run.status = review.approved ? "approved" : "needs-work";
      log(`Code loop "${title}": ${run.verdict}`, null, "manager");
      return run.verdict;
    }
    feedback = res.results.filter((r) => r.startsWith("FAIL") || r.startsWith("ERROR")).join("\n");
  }
  run.status = "needs-work";
  run.verdict = `🔁 Stopped after ${maxIter} iterations — tests still failing. See log, tighten the task/acceptance and run again.`;
  return run.verdict;
}

/* ---------- events ---------- */
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.getAttribute("data-act"), id = Number(el.getAttribute("data-id"));
  if (act === "go") { tab = el.getAttribute("data-tab"); render(); window.scrollTo({ top: 0 }); }
  else if (act === "demo") toggleDemo();
  else if (act === "closeDrawer") { selectedNode = null; render(); }
  else if (act === "researchNow") runBusy(() => doResearch(""), "Scout is hunting trends…");
  else if (act === "runMission") runBusy(() => doMissionRun(id), "Team executing mission… (can take a minute)");
  else if (act === "delMission") { S.missions = S.missions.filter((m) => m.id !== id); S.missionSteps = S.missionSteps.filter((s) => s.missionId !== id); notice = "Mission deleted."; save(); render(); }
  else if (act === "delTask") { S.tasks = S.tasks.filter((t) => t.id !== id); save(); render(); }
  else if (act === "delTeam") {
    if (S.teams.length <= 1) { notice = "Keep at least one team."; render(); return; }
    const fb = S.teams.find((t) => t.id !== id);
    S.agents.forEach((a) => { if (a.teamId === id) a.teamId = fb.id; });
    S.teams = S.teams.filter((t) => t.id !== id); notice = "Team deleted, agents moved."; save(); render();
  }
  else if (act === "delAgent") { S.agents = S.agents.filter((a) => a.id !== id); notice = "Agent deleted."; save(); render(); }
  else if (act === "delTrend") { S.trends = S.trends.filter((t) => t.id !== id); save(); render(); }
  else if (act === "trendToClip") {
    const t = S.trends.find((x) => x.id === id); if (!t) return;
    S.clips.unshift({ id: uid(), title: t.topic, sourceUrl: t.sourceUrl || "", notes: `Why hot: ${t.why}\nOur angle: ${t.angle}`, hook: t.hook, caption: "", hashtags: "", checklist: "", status: "idea", verdict: "", views: 0, createdAt: nowIso() });
    log(`Trend "${t.topic}" moved to clipping pipeline.`, null, "clip");
    notice = "Clip idea created. Tap Make Clip Plan."; save(); render();
  }
  else if (act === "clipPlan") runBusy(async () => {
    const c = S.clips.find((x) => x.id === id); if (!c) throw new Error("Clip not found.");
    const plan = await ai("clip", `${brainContext("Hook Writer")}\n\nMake a complete short-video clip plan.\nTitle/topic: ${c.title}\nSource: ${c.sourceUrl || "(original idea)"}\nNotes: ${c.notes || "(none)"}\nHook idea: ${c.hook || "(none)"}\nReturn {"title":"punchy, under 60 chars","hook":"first 2 seconds on-screen text, Hinglish welcome","caption":"ready to post, ends with a comment-pulling question","hashtags":"8-12 space separated","checklist":"numbered edit steps"}. Add our own angle — never a straight copy.`);
    Object.assign(c, { title: asStr(plan.title) || c.title, hook: asStr(plan.hook), caption: asStr(plan.caption), hashtags: asStr(plan.hashtags), checklist: asStr(plan.checklist), status: "check", verdict: "" });
    emit("approval_requested", "central", agentNode("Controller"), `Clip plan "${c.title}" sent to Controller`, `clip-${c.id}`);
    return "Clip plan ready. Now tap Manager Check.";
  }, "Clipping team is writing the plan…");
  else if (act === "managerCheck") runBusy(async () => {
    const c = S.clips.find((x) => x.id === id); if (!c) throw new Error("Clip not found.");
    const v = await ai("manager", `${brainContext("Controller")}\n\nReview this clip before posting. Be strict but fair.\nTitle: ${c.title}\nHook: ${c.hook}\nCaption: ${c.caption}\nHashtags: ${c.hashtags}\nChecklist: ${c.checklist}\nSource: ${c.sourceUrl || "original"}\nReturn {"approved":true/false,"score":1-10,"notes":"one line why + posting tip, or exact fixes"}`);
    c.verdict = `${v.approved ? "✅ APPROVED" : "🔁 SEND BACK"} · Score ${Math.round(Number(v.score) || 5)}/10 — ${asStr(v.notes)}`;
    c.status = v.approved ? "approved" : "clipping";
    emit("approval_resolved", agentNode("Controller"), "central", `Controller: ${c.verdict}`, `clip-${c.id}`);
    return c.verdict;
  }, "Controller is checking this clip…");
  else if (act === "copyPack" || act === "copyCaption") {
    const c = S.clips.find((x) => x.id === id); if (!c) return;
    const pack = act === "copyPack" ? `${c.title}\n\nHOOK: ${c.hook}\n\nCAPTION:\n${c.caption}\n\n${c.hashtags}\n\nEDIT CHECKLIST:\n${c.checklist}\n\nSource: ${c.sourceUrl}` : `${c.title}\n\n${c.caption}\n\n${c.hashtags}`;
    navigator.clipboard?.writeText(pack).then(() => { notice = "📋 Copied — paste anywhere."; render(); });
  }
  else if (act === "delClip") { S.clips = S.clips.filter((c) => c.id !== id); S.queue = S.queue.filter((q) => q.clipId !== id); save(); render(); }
  else if (act === "toggleAccount") { const a = S.accounts.find((x) => x.id === id); if (a) a.statusNote = a.statusNote === "Connected ✅" ? "Not connected yet" : "Connected ✅"; save(); render(); }
  else if (act === "delAccount") { S.accounts = S.accounts.filter((a) => a.id !== id); S.queue = S.queue.filter((q) => q.accountId !== id); save(); render(); }
  else if (act === "delQueue") { S.queue = S.queue.filter((q) => q.id !== id); save(); render(); }
  else if (act === "delCode") { S.codeRuns = S.codeRuns.filter((r) => r.id !== id); save(); render(); }
  else if (act === "copyCode") { const r = S.codeRuns.find((x) => x.id === id); if (r) navigator.clipboard?.writeText(r.code).then(() => { notice = "📋 Code copied."; render(); }); }
  else if (act === "testProvider") runBusy(async () => {
    const p = S.providers.find((x) => x.id === id);
    const out = await ai("general", 'Reply with ONLY this JSON: {"ok":true}');
    return `✅ Free model works (router test for ${p ? p.provider : "provider"}). Reply: ${JSON.stringify(out).slice(0, 60)}`;
  }, "Testing free model…");
  else if (act === "export") {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "clips-mega-tool-export.json"; a.click();
    notice = "⬇️ Exported (keys are never in this file — they live in Vercel env vars)."; render();
  }
  else if (act === "resetAll") { if (confirm("Reset everything to a fresh team? Export first if you want a backup.")) { S = defaults(); selectedNode = null; notice = "Fresh team created."; save(); render(); } }
});
document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-act-change]");
  if (el) {
    const id = Number(el.getAttribute("data-id"));
    if (el.getAttribute("data-act-change") === "taskStatus") {
      const t = S.tasks.find((x) => x.id === id); if (!t) return;
      t.status = el.value;
      emit(t.status === "done" ? "task_done" : "task_progress", t.agentId ? `agent-${t.agentId}` : "central", t.agentId ? "central" : null, `Task "${t.title}" -> ${t.status}`, `task-${t.id}`, t.status === "done" ? 1 : null);
      save(); render();
    }
    if (el.getAttribute("data-act-change") === "clipStage") {
      const c = S.clips.find((x) => x.id === id); if (c) c.status = el.value; save(); render();
    }
    return;
  }
  if (e.target.id === "importFile" && e.target.files[0]) {
    e.target.files[0].text().then((txt) => {
      try { const parsed = JSON.parse(txt); if (!parsed.teams) throw new Error("bad file"); S = { ...defaults(), ...parsed }; notice = "⬆️ Imported. Brains + data restored."; }
      catch (err) { notice = "⚠️ Import failed: not a Clips Mega Tool export."; }
      save(); render();
    });
  }
});
document.addEventListener("submit", (e) => {
  const form = e.target.closest("[data-form]"); if (!form) return;
  e.preventDefault();
  const f = new FormData(form), kind = form.getAttribute("data-form");
  const get = (n) => String(f.get(n) || "").trim();
  if (kind === "mission") runBusy(() => doMissionPlan(get("goal"), get("acceptance")), "Manager is planning…");
  else if (kind === "research") runBusy(() => doResearch(get("query")), "Scout is hunting trends…");
  else if (kind === "code") runBusy(() => doCodeLoop(get("title"), get("task"), get("acceptance"), Math.min(6, Math.max(1, Number(get("maxIter")) || 3))), "Code loop running: code → test → fix…");
  else if (kind === "settings") { S.settings = { centralBrain: get("centralBrain"), niche: get("niche") || S.settings.niche, autopilot: f.get("autopilot") === "on" }; notice = "Central brain saved. Every agent will use it."; save(); render(); }
  else if (kind === "task") {
    const agentId = get("agentId") ? Number(get("agentId")) : null;
    S.tasks.unshift({ id: uid(), agentId, title: get("title"), detail: "", status: "todo", createdAt: nowIso() });
    log(`New task: ${get("title")}`, agentId, "task"); notice = "Task assigned and remembered."; save(); render();
  }
  else if (kind === "memory") { log(get("text"), null, "note"); notice = "Memory saved."; save(); render(); }
  else if (kind === "team") {
    const id = get("id") ? Number(get("id")) : null;
    if (id) Object.assign(S.teams.find((t) => t.id === id) || {}, { name: get("name"), brain: get("brain"), color: get("color") });
    else S.teams.push({ id: uid(), name: get("name"), brain: get("brain"), color: get("color") || "#84cc16" });
    notice = `Team "${get("name")}" saved.`; save(); render();
  }
  else if (kind === "agent") {
    const id = get("id") ? Number(get("id")) : null;
    const values = { name: get("name"), role: get("role"), teamId: Number(get("teamId")), brain: get("brain"), memory: get("memory"), isManager: f.get("isManager") === "on" };
    if (id) Object.assign(S.agents.find((a) => a.id === id) || {}, values);
    else S.agents.push({ id: uid(), status: "idle", ...values });
    log(`Agent ${values.name} ${id ? "updated" : "created"} (${values.role || "no role"}).`, id, "agent");
    notice = `Agent ${values.name} saved with its brain.`; save(); render();
  }
  else if (kind === "clip") {
    S.clips.unshift({ id: uid(), title: get("title"), sourceUrl: get("sourceUrl"), notes: get("notes"), hook: "", caption: "", hashtags: "", checklist: "", status: "idea", verdict: "", views: 0, createdAt: nowIso() });
    notice = "Clip added to pipeline."; save(); render();
  }
  else if (kind === "queue") {
    const clipId = Number(get("clipId")), accountId = Number(get("accountId"));
    S.queue.unshift({ id: uid(), clipId, accountId, scheduledAt: get("scheduledAt"), status: "queued", postUrl: "", note: "", createdAt: nowIso() });
    const c = S.clips.find((x) => x.id === clipId); if (c) c.status = "queued";
    log(`Clip queued for account #${accountId}.`, null, "post"); notice = "Queued for posting."; save(); render();
  }
  else if (kind === "views") { const c = S.clips.find((x) => x.id === Number(get("id"))); if (c) c.views = Math.max(0, Number(get("views")) || 0); notice = "Views saved."; save(); render(); }
  else if (kind === "account") {
    S.accounts.push({ id: uid(), platform: get("platform"), handle: get("handle"), niche: get("niche"), times: get("times"), statusNote: "Not connected yet" });
    notice = `Account ${get("handle")} saved.`; save(); render();
  }
  else if (kind === "posted") {
    const q = S.queue.find((x) => x.id === Number(get("id"))); if (!q) return;
    q.status = "posted"; q.postUrl = get("postUrl");
    const c = S.clips.find((x) => x.id === q.clipId); if (c) c.status = "posted";
    log(`Posted! ${q.postUrl || "(link not added)"}`, null, "post"); notice = "Marked posted 🎉"; save(); render();
  }
  else if (kind === "provider") {
    const p = S.providers.find((x) => x.id === Number(get("id")));
    if (p) { p.model = get("model"); p.dailyQuota = Math.max(0, Number(get("dailyQuota")) || 0); }
    notice = "Provider saved. (Key itself lives in Vercel env vars.)"; save(); render();
  }
});

/* ---------- init ---------- */
(async () => {
  await load();
  render();
  requestAnimationFrame(animatePulses);
})();
