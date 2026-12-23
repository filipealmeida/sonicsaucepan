type Point = { x: number; y: number };
type EdgeNode = Point & { radius: number };

export type EdgePath = {
  start: Point;
  end: Point;
  control: Point | null;
};

export function edgePath(from: EdgeNode, to: EdgeNode, curved: boolean, zoom: number): EdgePath | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return null;

  const ux = dx / distance;
  const uy = dy / distance;
  if (!curved) {
    return {
      start: { x: from.x + ux * from.radius, y: from.y + uy * from.radius },
      end: { x: to.x - ux * to.radius, y: to.y - uy * to.radius },
      control: null,
    };
  }

  const bend = Math.max(32 * zoom, Math.min(distance * 0.32, 90 * zoom), (from.radius + to.radius) * 0.85);
  const control = {
    x: (from.x + to.x) / 2 - uy * bend,
    y: (from.y + to.y) / 2 + ux * bend,
  };
  const fromLength = Math.hypot(control.x - from.x, control.y - from.y);
  const toLength = Math.hypot(control.x - to.x, control.y - to.y);
  return {
    start: {
      x: from.x + (control.x - from.x) / fromLength * from.radius,
      y: from.y + (control.y - from.y) / fromLength * from.radius,
    },
    end: {
      x: to.x + (control.x - to.x) / toLength * to.radius,
      y: to.y + (control.y - to.y) / toLength * to.radius,
    },
    control,
  };
}

export function edgePoint(path: EdgePath, progress: number): Point {
  const remaining = 1 - progress;
  if (!path.control) {
    return {
      x: remaining * path.start.x + progress * path.end.x,
      y: remaining * path.start.y + progress * path.end.y,
    };
  }
  return {
    x: remaining * remaining * path.start.x + 2 * remaining * progress * path.control.x + progress * progress * path.end.x,
    y: remaining * remaining * path.start.y + 2 * remaining * progress * path.control.y + progress * progress * path.end.y,
  };
}
