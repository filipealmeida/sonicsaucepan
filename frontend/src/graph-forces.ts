import { layoutInterference } from "./graph-placement";

type Node = { id: number; nextId: number };
type Point = { x: number; y: number };
type Velocity = { vx: number; vy: number };

export function stepGraphForces(
  nodes: Node[],
  offsets: Record<number, Point>,
  velocities: Record<number, Velocity>,
  linkDistance: number,
  radii: Record<number, number>,
  pinnedId: number | null,
): number {
  if (!nodes.length) return 0;
  const forces: Record<number, Point> = {};
  for (const node of nodes) {
    forces[node.id] = { x: 0, y: 0 };
    if (!velocities[node.id]) velocities[node.id] = { vx: 0, vy: 0 };
  }

  for (const node of nodes) {
    if (node.nextId === node.id || !offsets[node.nextId]) continue;
    const a = offsets[node.id];
    const b = offsets[node.nextId];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.hypot(dx, dy) || 0.01;
    const force = (distance - linkDistance) * 0.035;
    const x = dx / distance * force;
    const y = dy / distance * force;
    forces[node.id].x += x;
    forces[node.id].y += y;
    if (forces[node.nextId]) {
      forces[node.nextId].x -= x;
      forces[node.nextId].y -= y;
    }
  }

  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = offsets[nodes[i].id];
      const b = offsets[nodes[j].id];
      let dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx === 0 && dy === 0) dx = 1;
      const distanceSquared = Math.max(dx * dx + dy * dy, 1);
      const distance = Math.sqrt(distanceSquared);
      const clearance = radii[nodes[i].id] + radii[nodes[j].id] + 12;
      const force = (6000 / distanceSquared + Math.max(0, clearance - distance) * 0.2) / distance;
      forces[nodes[i].id].x -= dx * force;
      forces[nodes[i].id].y -= dy * force;
      forces[nodes[j].id].x += dx * force;
      forces[nodes[j].id].y += dy * force;
    }
  }

  for (const edge of nodes) {
    const start = offsets[edge.id];
    const end = offsets[edge.nextId];
    if (!end || !forces[edge.nextId] || edge.id === edge.nextId) continue;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) continue;
    for (const node of nodes) {
      if (node.id === edge.id || node.id === edge.nextId) continue;
      const point = offsets[node.id];
      const t = Math.max(0, Math.min(1,
        ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
      let nx = point.x - start.x - t * dx;
      let ny = point.y - start.y - t * dy;
      const distance = Math.hypot(nx, ny);
      const clearance = radii[node.id] + 12 - distance;
      if (clearance <= 0) continue;
      if (distance === 0) {
        nx = -dy / Math.sqrt(lengthSquared);
        ny = dx / Math.sqrt(lengthSquared);
      } else {
        nx /= distance;
        ny /= distance;
      }
      const x = nx * clearance * 0.2;
      const y = ny * clearance * 0.2;
      forces[node.id].x += x;
      forces[node.id].y += y;
      forces[edge.id].x -= x * (1 - t);
      forces[edge.id].y -= y * (1 - t);
      forces[edge.nextId].x -= x * t;
      forces[edge.nextId].y -= y * t;
    }
  }

  const centroid = nodes.reduce((sum, node) => ({
    x: sum.x + offsets[node.id].x / nodes.length,
    y: sum.y + offsets[node.id].y / nodes.length,
  }), { x: 0, y: 0 });
  for (const node of nodes) {
    const velocity = velocities[node.id];
    if (node.id === pinnedId) {
      velocity.vx = 0;
      velocity.vy = 0;
    } else {
      velocity.vx = (velocity.vx + forces[node.id].x - centroid.x * 0.006) * 0.8;
      velocity.vy = (velocity.vy + forces[node.id].y - centroid.y * 0.006) * 0.8;
      const speed = Math.hypot(velocity.vx, velocity.vy);
      const maxSpeed = linkDistance * 0.1;
      if (speed > maxSpeed) {
        velocity.vx *= maxSpeed / speed;
        velocity.vy *= maxSpeed / speed;
      }
    }
  }

  let interference = layoutInterference(nodes, offsets, radii);
  const protectLayout = interference.crossings === 0 && interference.penetration <= 1e-6;
  let energy = 0;
  for (const node of nodes) {
    if (node.id === pinnedId) continue;
    const velocity = velocities[node.id];
    const position = offsets[node.id];
    const before = { ...position };
    // A drag can change topology; separation forces must be free to untangle it.
    for (let scale = 1; scale >= 1 / 64; scale /= 2) {
      position.x = before.x + velocity.vx * scale;
      position.y = before.y + velocity.vy * scale;
      if (!protectLayout) break;
      const candidate = layoutInterference(nodes, offsets, radii);
      if (candidate.crossings <= interference.crossings && candidate.penetration <= interference.penetration + 1e-6) {
        interference = candidate;
        break;
      }
      position.x = before.x;
      position.y = before.y;
    }
    velocity.vx = position.x - before.x;
    velocity.vy = position.y - before.y;
    energy += velocity.vx * velocity.vx + velocity.vy * velocity.vy;
  }
  return energy;
}
