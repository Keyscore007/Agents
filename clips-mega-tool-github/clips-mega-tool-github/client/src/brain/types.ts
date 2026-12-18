// Typed BrainEvent stream — single source for pulses, tooltips, dashboards.
// Adapted from Claude partner's neural-brain plan (relayed by Kittu, Dec 2026).
export type NodeId = string; // "central" | "team-<id>" | "agent-<id>"
export type EventKind =
  | "task_assigned" | "task_progress" | "task_done" | "task_failed"
  | "message" | "memory_write" | "model_call"
  | "approval_requested" | "approval_resolved";

export interface BrainEvent {
  seq: number;            // monotonic, assigned by server (brain_events.seq)
  ts: number;             // epoch ms
  kind: EventKind;
  from: NodeId;
  to?: NodeId;            // pulse only if present and != from
  taskId?: string;
  summary: string;
  progress?: number;      // 0..1, ONLY if the agent actually reported it
}

export interface NodeState {
  id: NodeId;
  status: "idle" | "working" | "blocked" | "error";
  taskId?: string;
  taskTitle?: string;
  progress?: number;
  lastEventTs?: number;
  sent: number;
  received: number;
}
export interface LinkState { key: string; count: number; lastTs: number }
export interface BrainState {
  lastSeq: number;
  gap: boolean;
  nodes: Record<NodeId, NodeState>;
  links: Record<string, LinkState>;
  recent: BrainEvent[];   // ring buffer, newest last
}
