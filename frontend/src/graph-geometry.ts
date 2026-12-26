export type Segment = {
  start: number;
  end: number;
  inner: number;
  outer: number;
};

function normalizeAngle(angle: number): number {
  const twoPi = Math.PI * 2;
  let current = angle % twoPi;
  if (current < 0) {
    current += twoPi;
  }
  return current;
}

function angleInRange(angle: number, start: number, end: number): boolean {
  const a = normalizeAngle(angle);
  const s = normalizeAngle(start);
  const e = normalizeAngle(end);
  if (s <= e) {
    return a >= s && a <= e;
  }
  return a >= s || a <= e;
}

export function pointInRingSegment(point: { x: number; y: number }, zone: { cx: number; cy: number; segment: Segment }): boolean {
  const dx = point.x - zone.cx;
  const dy = point.y - zone.cy;
  const radius = Math.hypot(dx, dy);
  if (radius < zone.segment.inner || radius > zone.segment.outer) {
    return false;
  }
  const angle = Math.atan2(dy, dx);
  return angleInRange(angle, zone.segment.start, zone.segment.end);
}

export function makeSegments(
  count: number,
  startDeg: number,
  endDeg: number,
  inner: number,
  outer: number,
  gapDeg: number,
): Segment[] {
  if (count <= 0) {
    return [];
  }

  const start = (startDeg * Math.PI) / 180;
  const end = (endDeg * Math.PI) / 180;
  const total = end - start;
  const step = total / count;
  const gap = (gapDeg * Math.PI) / 180;

  const segments: Segment[] = [];
  for (let index = 0; index < count; index += 1) {
    const segStart = start + step * index + gap * 0.5;
    const segEnd = start + step * (index + 1) - gap * 0.5;
    segments.push({
      start: segStart,
      end: segEnd,
      inner,
      outer,
    });
  }
  return segments;
}


export type StageLayout = {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  chordInner: number;
  chordOuter: number;
  majorInner: number;
  majorOuter: number;
  centerRadius: number;
  familyInner: number;
  familyOuter: number;
  addX: number;
  addY: number;
  removeX: number;
  removeY: number;
  actionRadius: number;
};

export type SceneGeometry = {
  chordSegments: Segment[];
  familySegments: Segment[];
  familyIndices: number[];
  selectedFamilySegmentIndex: number;
  majorBand: Segment;
};
