type Point = { x: number; y: number };
type Node = { id: number; nextId: number };

function distanceToSegment(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

export function layoutInterference(
  nodes: Node[],
  offsets: Record<number, Point>,
  radii: Record<number, number>,
): { crossings: number; penetration: number } {
  let crossings = 0;
  let penetration = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const a = offsets[node.id];
    const b = offsets[node.nextId];
    if (!a) continue;
    for (let j = i + 1; j < nodes.length; j++) {
      const other = offsets[nodes[j].id];
      if (other) penetration += Math.max(0, radii[node.id] + radii[nodes[j].id] - Math.hypot(a.x - other.x, a.y - other.y)) ** 2;
    }
    if (!b || node.id === node.nextId) continue;
    for (const other of nodes) {
      const point = offsets[other.id];
      if (point && other.id !== node.id && other.id !== node.nextId) {
        penetration += Math.max(0, radii[other.id] - distanceToSegment(point, a, b)) ** 2;
      }
    }
    for (let j = i + 1; j < nodes.length; j++) {
      const other = nodes[j];
      const c = offsets[other.id];
      const d = offsets[other.nextId];
      if (c && d && other.id !== other.nextId
        && node.id !== other.id && node.id !== other.nextId
        && node.nextId !== other.id && node.nextId !== other.nextId && crosses(a, b, c, d)) crossings++;
    }
  }
  return { crossings, penetration };
}

export function insertionPositions(
  nodes: Node[],
  offsets: Record<number, Point>,
  sourceId: number,
  insertedId: number,
  spacing: number,
): Record<number, Point> {
  const source = nodes.find((node) => node.id === sourceId);
  const start = offsets[sourceId];
  if (!source || !start) throw new Error("Cannot position a node without its source position");
  const end = offsets[source.nextId] ?? start;
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const existing = nodes.filter((node) => offsets[node.id]);
  const edges = existing.filter((node) =>
    node.id !== node.nextId && node.id !== sourceId && offsets[node.nextId]);
  const centers = [midpoint, start, end];
  let best = { x: start.x + spacing, y: start.y };
  let bestScore = Infinity;

  for (const center of centers) {
    for (const scale of [0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12]) {
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16;
        const candidate = {
          x: center.x + Math.cos(angle) * spacing * scale,
          y: center.y + Math.sin(angle) * spacing * scale,
        };
        let score = Math.hypot(candidate.x - start.x, candidate.y - start.y)
          + (source.nextId === sourceId ? 0 : Math.hypot(candidate.x - end.x, candidate.y - end.y));
        for (const node of existing) {
          const point = offsets[node.id];
          const separation = Math.hypot(candidate.x - point.x, candidate.y - point.y);
          score += Math.max(0, spacing - separation) ** 2 * 50;
          const firstClearance = node.id === sourceId ? Infinity : distanceToSegment(point, start, candidate);
          const secondClearance = node.id === source.nextId ? Infinity : distanceToSegment(point, candidate, end);
          score += Math.max(0, spacing * 0.6 - Math.min(firstClearance, secondClearance)) ** 2 * 50;
        }
        for (const edge of edges) {
          const a = offsets[edge.id];
          const b = offsets[edge.nextId];
          score += Math.max(0, spacing * 0.6 - distanceToSegment(candidate, a, b)) ** 2 * 50;
          if (edge.id !== sourceId && edge.nextId !== sourceId && crosses(start, candidate, a, b)) score += spacing * spacing * 100;
          if (edge.id !== source.nextId && edge.nextId !== source.nextId && crosses(candidate, end, a, b)) score += spacing * spacing * 100;
        }
        if (score < bestScore) {
          best = candidate;
          bestScore = score;
        }
      }
    }
  }
  const clear = existing.every((node) => {
    const point = offsets[node.id];
    if (Math.hypot(best.x - point.x, best.y - point.y) < spacing * 0.9) return false;
    return (node.id === sourceId || distanceToSegment(point, start, best) >= spacing * 0.5)
      && (node.id === source.nextId || distanceToSegment(point, best, end) >= spacing * 0.5);
  }) && edges.every((edge) => {
    const a = offsets[edge.id];
    const b = offsets[edge.nextId];
    return distanceToSegment(best, a, b) >= spacing * 0.5
      && (edge.id === sourceId || edge.nextId === sourceId || !crosses(start, best, a, b))
      && (edge.id === source.nextId || edge.nextId === source.nextId || !crosses(best, end, a, b));
  });
  const cycle: number[] = [];
  let cursor: Node | undefined = source;
  while (cursor && !cycle.includes(cursor.id)) {
    cycle.push(cursor.id);
    cursor = nodes.find((node) => node.id === cursor!.nextId);
  }
  const cycleIds = new Set(cycle);
  const others = existing.filter((node) => !cycleIds.has(node.id));
  if (cursor?.id !== sourceId || cycle.some((id) => !offsets[id])
    || others.some((node) => cycleIds.has(node.nextId))) {
    return { [insertedId]: best };
  }
  const updatedNodes = nodes.map((node) => node.id === sourceId ? { ...node, nextId: insertedId } : node);
  updatedNodes.push({ id: insertedId, nextId: source.nextId });
  const updatedOffsets = { ...offsets, [insertedId]: best };
  const radii = Object.fromEntries(updatedNodes.map((node) => [node.id, spacing * 0.4]));
  // Ignore tangles confined to other loops when deciding whether this loop needs reflow.
  const allInterference = layoutInterference(updatedNodes, updatedOffsets, radii);
  const otherInterference = layoutInterference(others, offsets, radii);
  if (clear && allInterference.crossings === otherInterference.crossings
    && allInterference.penetration <= otherInterference.penetration + 1e-6) {
    return { [insertedId]: best };
  }

  const originalCycle = [...cycle];
  cycle.splice(1, 0, insertedId);
  const center = originalCycle.reduce((sum, id) => ({
    x: sum.x + offsets[id].x / originalCycle.length,
    y: sum.y + offsets[id].y / originalCycle.length,
  }), { x: 0, y: 0 });
  const angle = Math.atan2(start.y - center.y, start.x - center.x);
  const radius = spacing / (2 * Math.sin(Math.PI / cycle.length));
  const area = originalCycle.reduce((sum, id, index) => {
    const a = offsets[id];
    const b = offsets[originalCycle[(index + 1) % originalCycle.length]];
    return sum + a.x * b.y - a.y * b.x;
  }, 0);
  const farthest = Math.max(0, ...others.map((node) =>
    Math.hypot(offsets[node.id].x - center.x, offsets[node.id].y - center.y)));
  for (const distance of [0, spacing * 2, spacing * 4, spacing * 8, farthest + radius + spacing * 2]) {
    for (let direction = 0; direction < 16; direction++) {
      const shiftAngle = direction * Math.PI / 8;
      const positions: Record<number, Point> = Object.fromEntries(cycle.map((id, index) => {
        const theta = angle + (area < 0 ? -1 : 1) * index * Math.PI * 2 / cycle.length;
        return [id, {
          x: center.x + Math.cos(shiftAngle) * distance + Math.cos(theta) * radius,
          y: center.y + Math.sin(shiftAngle) * distance + Math.sin(theta) * radius,
        }];
      }));
      const separated = cycle.every((id, index) => {
        const a = positions[id];
        const b = positions[cycle[(index + 1) % cycle.length]];
        return others.every((node) => {
          const point = offsets[node.id];
          if (Math.hypot(a.x - point.x, a.y - point.y) < spacing * 0.9
            || distanceToSegment(point, a, b) < spacing * 0.5) return false;
          const endPoint = offsets[node.nextId];
          return node.id === node.nextId || !endPoint
            || (distanceToSegment(a, point, endPoint) >= spacing * 0.5 && !crosses(a, b, point, endPoint));
        });
      });
      if (separated) return positions;
    }
  }
  return { [insertedId]: best };
}
