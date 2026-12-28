import type { AppState } from "./app-state";
import type { GraphNodeView } from "./canvas-rendering";
import { getSelectedChordFamily, visibleFamilyIndices } from "./catalog-selection";
import { makeSegments, pointInRingSegment, type Segment, type StageLayout, type SceneGeometry } from "./graph-geometry";
import { nodeControls } from "./node-controls";
import { graphSequence } from "./loop-graph";
import { effectiveNodeChordLabel } from "./chord-playback";

type Point = { x: number; y: number };
type Viewport = Point & { zoom: number };

export function buildGraphNodeViews(
  state: AppState,
  layout: StageLayout,
  offsets: Record<number, Point>,
  zoom: number,
): GraphNodeView[] {
  return graphSequence(state.graph).map((node) => {
    const offset = offsets[node.id] ?? { x: 0, y: 0 };
    const label = effectiveNodeChordLabel(state, node).trim();
    return {
      nodeId: node.id,
      type: node.type,
      x: layout.centerX + offset.x * zoom,
      y: layout.centerY + offset.y * zoom,
      radius: Math.max(28 * zoom, layout.centerRadius * 0.8),
      isSelected: node.id === state.graph.selectedNodeId,
      chordName: node.chordName,
      displayChordLabel: label.length > 0 ? label : "I",
    };
  });
}

export function nodeViewport(offset: Point, pan: Point, amount: number, zoom: number): Viewport {
  const panAmount = clamp(amount, 0, 1);
  return {
    x: pan.x + (-offset.x * zoom - pan.x) * panAmount,
    y: pan.y + (-offset.y * zoom - pan.y) * panAmount,
    zoom,
  };
}

export function nodeRevealOffset(
  view: Pick<GraphNodeView, "x" | "y" | "radius">,
  width: number,
  height: number,
  margin = 40,
): Point {
  const left = view.x - view.radius;
  const right = view.x + view.radius;
  const top = view.y - view.radius;
  const bottom = view.y + view.radius;
  return {
    x: left < margin ? margin - left : right > width - margin ? width - margin - right : 0,
    y: top < margin ? margin - top : bottom > height - margin ? height - margin - bottom : 0,
  };
}

export function fittedGraphViewport(
  state: AppState,
  offsets: Record<number, Point>,
  width: number,
  height: number,
): Viewport | null {
  const sequence = graphSequence(state.graph);
  const points = sequence.map((node) => offsets[node.id] ?? { x: 0, y: 0 });
  if (!points.length || width < 1 || height < 1) return null;
  const radius = Math.max(28, Math.min(width, height) * 0.14);
  const radii = sequence.map((node) => node.id === state.expandedNodeId
    ? Math.max(radius, Math.min(width, height) * 0.44) : radius);
  const minX = Math.min(...points.map((point, index) => point.x - radii[index])) - 30;
  const maxX = Math.max(...points.map((point, index) => point.x + radii[index])) + 30;
  const minY = Math.min(...points.map((point, index) => point.y - radii[index])) - 30;
  const maxY = Math.max(...points.map((point, index) => point.y + radii[index])) + 30;
  const zoom = clamp(Math.min((width - 24) / (maxX - minX), (height - 70) / (maxY - minY), 1.25), 0.30, 1.85);
  return { x: -(minX + maxX) * zoom / 2, y: -(minY + maxY) * zoom / 2, zoom };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export type HitZone =
  | { kind: "chord"; index: number; cx: number; cy: number; segment: Segment }
  | { kind: "family"; index: number; cx: number; cy: number; segment: Segment }
  | { kind: "graph-node"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "add"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "remove"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "center"; cx: number; cy: number; radius: number };

export function buildLayout(width: number, height: number, scenePan: { x: number; y: number }, sceneZoom: number, compactPicker: boolean): StageLayout {
  const minAxis = Math.min(width, height);
  const centerX = width * 0.5 + scenePan.x;
  const centerY = height * 0.5 + scenePan.y;
  const scale = sceneZoom;
  const centerRadius = minAxis * 0.14 * scale;
  const ringGap = minAxis * 0.012 * scale;
  const ringWidth = (compactPicker ? Math.max(minAxis * 0.11, Math.min(44, minAxis * 0.145)) : minAxis * 0.11) * scale;
  const familyInner = Math.max(28 * scale, centerRadius * 0.95) + ringGap;
  const familyOuter = familyInner + ringWidth;
  const chordInner = familyOuter + ringGap;

  return {
    width,
    height,
    centerX,
    centerY,
    chordInner,
    chordOuter: chordInner + ringWidth,
    majorInner: centerRadius + minAxis * 0.045 * scale,
    majorOuter: centerRadius + minAxis * 0.072 * scale,
    centerRadius,
    familyInner,
    familyOuter,
    addX: centerX + centerRadius * 0.48,
    addY: centerY + centerRadius * 0.45,
    removeX: centerX - centerRadius * 0.48,
    removeY: centerY + centerRadius * 0.45,
    actionRadius: Math.max(10, minAxis * 0.02 * scale),
  };
}

export function buildSceneGeometry(state: AppState, layout: StageLayout, maxSegments: number): SceneGeometry {
  const expanded = state.expandedNodeId === state.graph.selectedNodeId
    && !!state.graph.nodes[state.expandedNodeId];
  const chordCount = expanded && state.chordFanVisible
    ? clamp(getSelectedChordFamily(state).chords.length, 0, maxSegments)
    : 0;
  const familyIndices = expanded
    ? visibleFamilyIndices(state)
    : [];
  const familyCount = familyIndices.length;

  const familySegments = makeSegments(
    familyCount,
    -90,
    270,
    layout.familyInner,
    layout.familyOuter,
    1.2,
  );

  const selectedFamilySegmentIndex = familyIndices.indexOf(state.selectedFamilyIndex);

  let chordSegments: Segment[] = [];
  if (chordCount > 0 && selectedFamilySegmentIndex >= 0) {
    const selectedFamilySegment = familySegments[selectedFamilySegmentIndex];
    if (selectedFamilySegment) {
      const familyArc = selectedFamilySegment.end - selectedFamilySegment.start;
      const expandedArc = Math.min((240 * Math.PI) / 180, familyArc * 3.5);
      const centerAngle = (selectedFamilySegment.start + selectedFamilySegment.end) * 0.5;
      const expandedStart = centerAngle - expandedArc * 0.5;
      const gap = (2 * Math.PI) / 180;
      const step = expandedArc / chordCount;
      chordSegments = Array.from({ length: chordCount }, (_, index) => ({
        start: expandedStart + step * index + gap * 0.5,
        end: expandedStart + step * (index + 1) - gap * 0.5,
        inner: layout.chordInner,
        outer: layout.chordOuter,
      }));
    }
  }

  if (chordSegments.length === 0 && chordCount > 0) {
    chordSegments = makeSegments(
      chordCount,
      230,
      330,
      layout.chordInner,
      layout.chordOuter,
      2.4,
    );
  }

  return {
    chordSegments,
    familySegments,
    familyIndices,
    selectedFamilySegmentIndex,
    majorBand: {
      start: (224 * Math.PI) / 180,
      end: (316 * Math.PI) / 180,
      inner: layout.majorInner,
      outer: layout.majorOuter,
    },
  };
}

export function buildHitZones(views: GraphNodeView[], geometry: SceneGeometry, state: AppState, loopModeEdit: boolean): HitZone[] {
  const zones: HitZone[] = [];
  const hitOrder = state.expandedNodeId === null ? views : [
    ...views.filter((view) => view.nodeId !== state.expandedNodeId),
    ...views.filter((view) => view.nodeId === state.expandedNodeId),
  ];
  hitOrder.forEach((view) => {
    zones.push({
      kind: "graph-node",
      nodeId: view.nodeId,
      cx: view.x,
      cy: view.y,
      radius: Math.max(22, view.radius) + 6,
    });
    if (state.expandedNodeId !== null && state.expandedNodeId !== view.nodeId) return;
    const controls = nodeControls(view);
    zones.push({ kind: "add", nodeId: view.nodeId, cx: controls.add.x, cy: controls.add.y, radius: controls.add.radius });
    zones.push({ kind: "remove", nodeId: view.nodeId, cx: controls.remove.x, cy: controls.remove.y, radius: controls.remove.radius });
  });
  const selected = views.find((view) => view.isSelected);
  if (selected && loopModeEdit) {
    geometry.familySegments.forEach((segment, index) => zones.push({
      kind: "family",
      index: geometry.familyIndices[index],
      cx: selected.x,
      cy: selected.y,
      segment,
    }));
    geometry.chordSegments.forEach((segment, index) => zones.push({
      kind: "chord",
      index,
      cx: selected.x,
      cy: selected.y,
      segment,
    }));
  }
  return zones;
}

export function pointerToCanvas(canvas: HTMLCanvasElement, event: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

export function hitTest(zones: HitZone[], point: { x: number; y: number }): HitZone | null {
  for (let index = zones.length - 1; index >= 0; index -= 1) {
    const zone = zones[index];
    if (zone.kind === "chord" || zone.kind === "family") {
      if (pointInRingSegment(point, zone)) {
        return zone;
      }
      continue;
    }
    const dx = point.x - zone.cx;
    const dy = point.y - zone.cy;
    if (dx * dx + dy * dy <= zone.radius * zone.radius) {
      return zone;
    }
  }
  return null;
}
