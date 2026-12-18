import { describe, expect, test } from "bun:test";
import { applyEvent, emptyState, foldEvents } from "./reducer";
import { PulseEngine } from "./pulseEngine";
import { radialLayout } from "./layout";
import type { BrainEvent } from "./types";

const ev = (o: Partial<BrainEvent> & { seq: number }): BrainEvent =>
  ({ ts: 1000 + o.seq, kind: "message", from: "central", summary: "s", ...o });

describe("reducer", () => {
  test("assigns a task and marks the target working", () => {
    const s = applyEvent(emptyState(),
      ev({ seq: 1, kind: "task_assigned", to: "agent-1", taskId: "t1", summary: "find trends" }));
    expect(s.nodes["agent-1"]?.status).toBe("working");
    expect(s.nodes["agent-1"]?.taskTitle).toBe("find trends");
    expect(s.links["agent-1~central"]?.count).toBe(1);
  });
  test("ignores replayed events (replay-safe)", () => {
    const e = ev({ seq: 1, to: "agent-2" });
    const s1 = applyEvent(emptyState(), e);
    expect(applyEvent(s1, e)).toBe(s1);
  });
  test("flags a sequence gap for resync", () => {
    const s = applyEvent(applyEvent(emptyState(), ev({ seq: 1 })), ev({ seq: 3 }));
    expect(s.gap).toBe(true);
  });
  test("starting mid-stream (last-200 window) is not a gap", () => {
    const s = foldEvents([ev({ seq: 500 }), ev({ seq: 501 })]);
    expect(s.gap).toBe(false);
    expect(s.lastSeq).toBe(501);
  });
  test("approval blocks, resolution unblocks; done idles", () => {
    let s = applyEvent(emptyState(), ev({ seq: 1, kind: "approval_requested", from: "central", to: "agent-5" }));
    expect(s.nodes["central"]?.status).toBe("blocked");
    s = applyEvent(s, ev({ seq: 2, kind: "approval_resolved", from: "agent-5", to: "central" }));
    expect(s.nodes["agent-5"]?.status).toBe("working");
    s = applyEvent(s, ev({ seq: 3, kind: "task_done", from: "agent-5", to: "central" }));
    expect(s.nodes["agent-5"]?.status).toBe("idle");
  });
});

describe("pulseEngine", () => {
  test("spawns nothing without a transfer target", () => {
    expect(new PulseEngine().spawn(ev({ seq: 1 }), 0)).toBeNull();
    expect(new PulseEngine().spawn(ev({ seq: 1, to: "central" }), 0)).toBeNull();
  });
  test("caps per link and counts suppressed for +N badge", () => {
    const pe = new PulseEngine({ maxPerLink: 2, durationMs: 900 });
    for (let i = 1; i <= 5; i++) pe.spawn(ev({ seq: i, to: "agent-1" }), 0);
    expect(pe.tick(10)).toHaveLength(2);
    expect(pe.suppressed["agent-1~central"]).toBe(3);
  });
  test("expires pulses and clear() drops backlog (tab-hidden)", () => {
    const pe = new PulseEngine();
    pe.spawn(ev({ seq: 1, to: "agent-1" }), 0);
    expect(pe.tick(3000)).toHaveLength(0);
    pe.spawn(ev({ seq: 2, to: "agent-1" }), 0);
    pe.clear();
    expect(pe.tick(10)).toHaveLength(0);
  });
});

describe("layout", () => {
  test("centers central brain and is deterministic regardless of input order", () => {
    const teams = [{ id: 2 }, { id: 1 }];
    const agents = [{ id: 9, teamId: 1 }, { id: 3, teamId: 1 }, { id: 5, teamId: 2 }];
    const a = radialLayout(teams, agents, 360, 292, 158, 138, 292, 238);
    const b = radialLayout([...teams].reverse(), [...agents].reverse(), 360, 292, 158, 138, 292, 238);
    expect(a["central"]).toEqual({ x: 360, y: 292 });
    expect(b).toEqual(a);
    expect(Object.keys(a).sort()).toEqual(["agent-3", "agent-5", "agent-9", "central", "team-1", "team-2"]);
  });
});
