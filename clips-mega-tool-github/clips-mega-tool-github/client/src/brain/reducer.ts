import type { BrainEvent, BrainState, NodeState } from "./types";

export const RECENT_MAX = 200;
export const linkKey = (a: string, b: string) => [a, b].sort().join("~");
export const emptyState = (): BrainState =>
  ({ lastSeq: 0, gap: false, nodes: {}, links: {}, recent: [] });

const blank = (id: string): NodeState => ({ id, status: "idle", sent: 0, received: 0 });

/** Pure, replay-safe: events with seq <= lastSeq are ignored; a skipped seq flags a gap (caller resyncs). */
export function applyEvent(s: BrainState, e: BrainEvent): BrainState {
  if (e.seq <= s.lastSeq) return s;
  const gap = s.lastSeq !== 0 && e.seq > s.lastSeq + 1;

  const nodes = { ...s.nodes };
  const fromPrev = nodes[e.from] ?? blank(e.from);
  nodes[e.from] = { ...fromPrev, lastEventTs: e.ts, sent: fromPrev.sent + 1 };
  if (e.to) {
    const to = nodes[e.to] ?? blank(e.to);
    nodes[e.to] = { ...to, lastEventTs: e.ts, received: to.received + 1 };
  }

  const target = e.kind === "task_assigned" && e.to ? e.to : e.from;
  const t = { ...(nodes[target] ?? blank(target)) };
  switch (e.kind) {
    case "task_assigned":
      Object.assign(t, { status: "working", taskId: e.taskId, taskTitle: e.summary, progress: undefined });
      break;
    case "task_progress":
      Object.assign(t, { status: "working", progress: e.progress ?? t.progress });
      break;
    case "task_done":
      Object.assign(t, { status: "idle", taskId: undefined, taskTitle: undefined, progress: undefined });
      break;
    case "task_failed":
      t.status = "error";
      break;
    case "approval_requested":
      t.status = "blocked";
      break;
    case "approval_resolved":
      t.status = "working";
      break;
    default:
      break;
  }
  nodes[target] = t;

  const links = { ...s.links };
  if (e.to && e.to !== e.from) {
    const key = linkKey(e.from, e.to);
    links[key] = { key, count: (links[key]?.count ?? 0) + 1, lastTs: e.ts };
  }

  return {
    lastSeq: e.seq,
    gap: s.gap || gap,
    nodes,
    links,
    recent: [...s.recent, e].slice(-RECENT_MAX),
  };
}

export function foldEvents(events: BrainEvent[]): BrainState {
  return [...events].sort((a, b) => a.seq - b.seq).reduce(applyEvent, emptyState());
}
