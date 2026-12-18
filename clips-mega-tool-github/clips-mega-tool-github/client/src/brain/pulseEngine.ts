import type { BrainEvent, EventKind, NodeId } from "./types";
import { linkKey } from "./reducer";

export interface Pulse {
  id: number; linkKey: string; from: NodeId; to: NodeId;
  kind: EventKind; summary: string; simulated: boolean;
  startedAt: number; durationMs: number;
}
export interface PulseOptions { maxPerLink: number; durationMs: number }

/**
 * Pulses exist ONLY because an event transferred info (event.to present).
 * Bursts are capped per link; suppressed pulses are counted so the UI can
 * show a "+N" badge instead of silently dropping them.
 */
export class PulseEngine {
  private active: Pulse[] = [];
  private nextId = 1;
  readonly suppressed: Record<string, number> = {};
  constructor(private opts: PulseOptions = { maxPerLink: 4, durationMs: 2400 }) {}

  spawn(e: BrainEvent, now: number, simulated = false): Pulse | null {
    if (!e.to || e.to === e.from) return null; // no transfer, no pulse
    const key = linkKey(e.from, e.to);
    const onLink = this.active.filter((p) => p.linkKey === key && now - p.startedAt < p.durationMs).length;
    if (onLink >= this.opts.maxPerLink) {
      this.suppressed[key] = (this.suppressed[key] ?? 0) + 1;
      return null;
    }
    const p: Pulse = {
      id: this.nextId++, linkKey: key, from: e.from, to: e.to,
      kind: e.kind, summary: e.summary, simulated,
      startedAt: now, durationMs: this.opts.durationMs,
    };
    this.active.push(p);
    return p;
  }

  tick(now: number): Pulse[] {
    this.active = this.active.filter((p) => now - p.startedAt < p.durationMs);
    return this.active;
  }

  /** 0..1 along from->to. Visual only; does NOT represent real latency. */
  progress(p: Pulse, now: number): number {
    return Math.min(1, Math.max(0, (now - p.startedAt) / p.durationMs));
  }

  clear() { this.active = []; } // call on tab-hidden: no backlog replay
}
