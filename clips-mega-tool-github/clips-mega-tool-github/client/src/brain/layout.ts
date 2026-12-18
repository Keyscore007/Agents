export interface Pos { x: number; y: number }

/**
 * Deterministic radial layout (no force simulation): central brain in the
 * middle, teams evenly on the inner ring, each team's agents on the outer
 * ring fanned around their team's angle. Same input -> same positions,
 * sorted by id so nodes never jump between polls.
 */
export function radialLayout(
  teams: { id: number }[],
  agents: { id: number; teamId: number }[],
  cx: number, cy: number, teamRx: number, teamRy: number, agentRx: number, agentRy: number,
): Record<string, Pos> {
  const out: Record<string, Pos> = { central: { x: cx, y: cy } };
  const sortedTeams = [...teams].sort((a, b) => a.id - b.id);
  sortedTeams.forEach((t, i) => {
    const ang = (-90 + (i * 360) / Math.max(sortedTeams.length, 1)) * (Math.PI / 180);
    out[`team-${t.id}`] = { x: cx + Math.cos(ang) * teamRx, y: cy + Math.sin(ang) * teamRy };
    const members = agents.filter((a) => a.teamId === t.id).sort((a, b) => a.id - b.id);
    members.forEach((a, j) => {
      const spread = members.length > 1 ? Math.min(34, 110 / members.length) : 0;
      const aAng = ang + ((j - (members.length - 1) / 2) * spread * Math.PI) / 180;
      out[`agent-${a.id}`] = { x: cx + Math.cos(aAng) * agentRx, y: cy + Math.sin(aAng) * agentRy };
    });
  });
  // Agents whose team was deleted still get a deterministic outer node.
  const orphans = agents.filter((a) => !out[`agent-${a.id}`]).sort((a, b) => a.id - b.id);
  orphans.forEach((a, i) => {
    const ang = ((i * 360) / Math.max(orphans.length, 1)) * (Math.PI / 180);
    out[`agent-${a.id}`] = { x: cx + Math.cos(ang) * agentRx, y: cy + Math.sin(ang) * agentRy };
  });
  return out;
}
