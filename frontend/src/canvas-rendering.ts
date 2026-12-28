import type { AppState, GraphNodeType, GraphNodeTypeConfig } from "./app-state";
import { findChordInCatalog } from "./chord-catalog";
import { getSelectedChordFamily } from "./catalog-selection";
import { edgePath, edgePoint } from "./graph-edges";
import type { Segment, SceneGeometry, StageLayout } from "./graph-geometry";
import { graphHeadIds, graphSequence } from "./loop-graph";
import { nodeControls } from "./node-controls";

export type GraphNodeView = {
  nodeId: number;
  type: GraphNodeType;
  x: number;
  y: number;
  radius: number;
  isSelected: boolean;
  chordName: string;
  displayChordLabel: string;
};

export type ActiveNodePulse = {
  nodeId: number | null;
  colorIndex: number;
  startMs: number;
};
type CanvasFrame = {
  nodeViews: GraphNodeView[];
  performTracks: Record<number, { cursorNodeId: number | null; transition: { fromId: number; toId: number; startMs: number } | null }>;
  sceneZoom: number;
  reducedMotion: boolean;
  loopModeEdit: boolean;
  activeNodePulses: ActiveNodePulse[];
  pulseNow: number;
};

const CENTER_PULSE_MS = 620;
const EDGE_TRANSITION_MS = 500;
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const GRAPH_NODE_TYPE_REGISTRY: Record<GraphNodeType, GraphNodeTypeConfig> = {
  "chord-selection": {
    label: "Chord Selection",
    icon: "C",
    allowedActions: ["add-after", "remove-selected", "cycle-selection"],
    actionSymbols: {
      add: "+",
      remove: "-",
    },
    renderStyle: {
      edgeStroke: "rgba(155, 214, 255, 0.9)",
      edgeArrowFill: "rgba(190, 230, 255, 1)",
      returnStroke: "rgba(255, 210, 126, 0.96)",
      returnArrowFill: "rgba(255, 209, 130, 0.98)",
      nodeStroke: "rgba(106, 165, 255, 0.78)",
      headNodeStroke: "rgba(255, 210, 130, 0.9)",
      nodeTextFill: "rgba(149, 198, 255, 0.95)",
    },
  },
};

const PULSE_COLOR_PALETTE = [
  "132, 236, 255",
  "160, 248, 198",
  "255, 210, 132",
  "191, 202, 255",
  "255, 176, 200",
];

function graphNodeTypeConfig(type: GraphNodeType): GraphNodeTypeConfig {
  return GRAPH_NODE_TYPE_REGISTRY[type];
}

function pulseStrengthForStart(startMs: number, nowMs: number): number {
  if (startMs <= 0) {
    return 0;
  }
  const elapsed = nowMs - startMs;
  if (elapsed < 0 || elapsed > CENTER_PULSE_MS) {
    return 0;
  }
  const t = clamp(elapsed / CENTER_PULSE_MS, 0, 1);
  return Math.sin(t * Math.PI) ** 2;
}

function findGraphNodeViewById(views: GraphNodeView[], nodeId: number): GraphNodeView | null {
  return views.find((view) => view.nodeId === nodeId) ?? null;
}

function selfLoopPosition(view: GraphNodeView, layout: StageLayout): { x: number; y: number; radius: number } {
  const radius = Math.max(11, layout.centerRadius * 0.12);
  const orbit = view.radius + radius + Math.max(8, layout.centerRadius * 0.06);
  return { x: view.x + Math.cos(-Math.PI * 0.34) * orbit, y: view.y + Math.sin(-Math.PI * 0.34) * orbit, radius };
}

export function drawCanvasFrame(
  canvas: HTMLCanvasElement,
  layout: StageLayout,
  geometry: SceneGeometry,
  state: AppState,
  frame: CanvasFrame,
): ActiveNodePulse[] | null {
  const { nodeViews, performTracks, sceneZoom, reducedMotion, loopModeEdit, pulseNow } = frame;
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }
  const ctx: CanvasRenderingContext2D = context;

  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(layout.width * dpr));
  const height = Math.max(1, Math.floor(layout.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const bg = ctx.createRadialGradient(
    layout.centerX,
    layout.centerY - layout.centerRadius,
    24,
    layout.centerX,
    layout.centerY,
    Math.max(layout.width, layout.height) * 0.66,
  );
  bg.addColorStop(0, "#1a303e");
  bg.addColorStop(1, "#0b151e");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, layout.width, layout.height);

  const initialNodeIds = new Set(graphHeadIds(state.graph));
  const playingNodeIds = new Set(Object.values(performTracks).map((track) => track.cursorNodeId));
  const selectedView = nodeViews.find((view) => view.isSelected);
  const activeCenterX = selectedView?.x ?? layout.centerX;
  const activeCenterY = selectedView?.y ?? layout.centerY;
  const activeNodePulses = reducedMotion ? []
    : frame.activeNodePulses.filter((pulse) => pulseNow - pulse.startMs < CENTER_PULSE_MS);
  activeNodePulses.forEach((pulse) => {
    const pulseStrength = pulseStrengthForStart(pulse.startMs, pulseNow);
    if (pulseStrength <= 0.001) {
      return;
    }
    const pulseNodeView = pulse.nodeId !== null
      ? findGraphNodeViewById(nodeViews, pulse.nodeId)
      : null;
    const pulseCenterX = pulseNodeView?.x ?? activeCenterX;
    const pulseCenterY = pulseNodeView?.y ?? activeCenterY;
    const color = PULSE_COLOR_PALETTE[Math.abs(pulse.colorIndex) % PULSE_COLOR_PALETTE.length] ?? "132, 236, 255";

    ctx.beginPath();
    ctx.arc(pulseCenterX, pulseCenterY, (pulseNodeView?.radius ?? selectedView?.radius ?? layout.centerRadius) + 5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${color}, ${pulseStrength * 0.55})`;
    ctx.lineWidth = 5;
    ctx.shadowColor = `rgba(${color}, ${pulseStrength * 0.5})`;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
  });

  {
    const sequence = graphSequence(state.graph);

    sequence.forEach((node) => {
    const from = findGraphNodeViewById(nodeViews, node.id);
    const to = findGraphNodeViewById(nodeViews, node.nextId);
    if (!from || !to) {
      return;
    }

    const fromStyle = graphNodeTypeConfig(from.type).renderStyle;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) {
      const loop = selfLoopPosition(from, layout);
      const loopRadius = loop.radius;
      const loopCenterX = loop.x;
      const loopCenterY = loop.y;
      const loopStart = Math.PI * 0.15;
      const loopEnd = Math.PI * 1.7;
      ctx.beginPath();
      ctx.arc(loopCenterX, loopCenterY, loopRadius, loopStart, loopEnd);
      ctx.strokeStyle = fromStyle.edgeStroke;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const endAngle = loopEnd;
      const endX = loopCenterX + Math.cos(endAngle) * loopRadius;
      const endY = loopCenterY + Math.sin(endAngle) * loopRadius;
      const tx = -Math.sin(endAngle);
      const ty = Math.cos(endAngle);
      const head = 5.5;
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - tx * head + ty * head * 0.56, endY - ty * head - tx * head * 0.56);
      ctx.lineTo(endX - tx * head - ty * head * 0.56, endY - ty * head + tx * head * 0.56);
      ctx.closePath();
      ctx.fillStyle = fromStyle.edgeArrowFill;
      ctx.fill();
      return;
    }

    const curved = node.nextId !== node.id && state.graph.nodes[node.nextId]?.nextId === node.id;
    const path = edgePath(from, to, curved, sceneZoom);
    if (!path) return;

    ctx.beginPath();
    ctx.moveTo(path.start.x, path.start.y);
    if (path.control) ctx.quadraticCurveTo(path.control.x, path.control.y, path.end.x, path.end.y);
    else ctx.lineTo(path.end.x, path.end.y);
    ctx.strokeStyle = fromStyle.edgeStroke;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    const head = 8;
    const tangentStart = path.control ?? path.start;
    const tangentLength = Math.hypot(path.end.x - tangentStart.x, path.end.y - tangentStart.y);
    if (tangentLength < 0.001) return;
    const ux = (path.end.x - tangentStart.x) / tangentLength;
    const uy = (path.end.y - tangentStart.y) / tangentLength;
    const nx = -uy;
    const ny = ux;
    ctx.beginPath();
    ctx.moveTo(path.end.x, path.end.y);
    ctx.lineTo(path.end.x - ux * head + nx * head * 0.58, path.end.y - uy * head + ny * head * 0.58);
    ctx.lineTo(path.end.x - ux * head - nx * head * 0.58, path.end.y - uy * head - ny * head * 0.58);
    ctx.closePath();
    ctx.fillStyle = fromStyle.edgeArrowFill;
    ctx.fill();
    });

    if (!reducedMotion) {
      Object.values(performTracks).forEach((track) => {
        const transition = track.transition;
        if (!transition) return;
        const progress = (pulseNow - transition.startMs) / EDGE_TRANSITION_MS;
        if (progress < 0 || progress >= 1) return;
        const from = findGraphNodeViewById(nodeViews, transition.fromId);
        const to = findGraphNodeViewById(nodeViews, transition.toId);
        if (!from || !to) return;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy);
        const curved = transition.fromId !== transition.toId && state.graph.nodes[transition.toId]?.nextId === transition.fromId
          && state.graph.nodes[transition.fromId]?.nextId === transition.toId;
        if (!curved && length <= from.radius + to.radius) return;
        const path = edgePath(from, to, curved, sceneZoom);
        if (!path) return;
        const point = edgePoint(path, progress);
        ctx.beginPath();
        ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 206, 138, ${Math.sin(progress * Math.PI) * 0.9})`;
        ctx.fill();
      });
    }

    const drawNode = (view: GraphNodeView): void => {
    const isHead = initialNodeIds.has(view.nodeId);
    ctx.beginPath();
    ctx.arc(view.x, view.y, view.radius, 0, Math.PI * 2);
    ctx.fillStyle = "#1c303f";
    ctx.fill();
    ctx.strokeStyle = "#a8c4d2";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (view.isSelected) {
      ctx.beginPath();
      ctx.arc(view.x, view.y, view.radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = "#9bd6ff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (playingNodeIds.has(view.nodeId)) {
      ctx.beginPath();
      const markerX = view.x + view.radius * 0.6;
      const markerY = view.y - view.radius * 0.6;
      ctx.moveTo(markerX - 4, markerY - 6);
      ctx.lineTo(markerX + 6, markerY);
      ctx.lineTo(markerX - 4, markerY + 6);
      ctx.closePath();
      ctx.fillStyle = "#ffce8a";
      ctx.fill();
    }

    const centerFontPx = Math.max(16, Math.min(28, view.radius * 0.7));
    ctx.fillStyle = "#f5f7f5";
    ctx.font = `700 ${centerFontPx}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(view.displayChordLabel, view.x, view.y - view.radius * 0.18, view.radius * 1.6);
    if (isHead) {
      ctx.fillStyle = "#ffce8a";
      ctx.font = `600 ${Math.max(6, Math.min(9, view.radius * 0.25))}px system-ui, sans-serif`;
      ctx.fillText("START", view.x, view.y - view.radius * 0.62);
    }
    ctx.save();
    if (!loopModeEdit) ctx.globalAlpha = 0.55;
    const controls = nodeControls(view);
    for (const [kind, control] of Object.entries(controls)) {
      ctx.beginPath();
      ctx.arc(control.x, control.y, control.radius, 0, Math.PI * 2);
      ctx.fillStyle = !loopModeEdit ? "#26343d" : kind === "add" ? "#17425b" : "#513640";
      ctx.fill();
      ctx.strokeStyle = !loopModeEdit ? "#a3afb7" : kind === "add" ? "#9bd6ff" : "#ffc0b5";
      ctx.lineWidth = 1.3;
      ctx.stroke();
      const size = control.radius * 0.43;
      ctx.beginPath();
      if (kind === "add") {
        ctx.moveTo(control.x - size, control.y);
        ctx.lineTo(control.x + size, control.y);
        ctx.moveTo(control.x, control.y - size);
        ctx.lineTo(control.x, control.y + size);
      } else {
        ctx.moveTo(control.x - size, control.y - size);
        ctx.lineTo(control.x + size, control.y + size);
        ctx.moveTo(control.x + size, control.y - size);
        ctx.lineTo(control.x - size, control.y + size);
      }
      ctx.lineWidth = Math.max(1.2, control.radius * 0.16);
      ctx.stroke();
    }
    ctx.restore();
    };
    nodeViews.forEach(drawNode);

    if (selectedView && geometry.familySegments.length > 0) {
      ctx.fillStyle = "rgba(4, 10, 18, 0.48)";
      ctx.fillRect(0, 0, layout.width, layout.height);
      drawNode(selectedView);
    }
  }

  if (selectedView && geometry.familySegments.length > 0) {
    const drawSegments = (segments: Segment[], labels: string[], selectedIndex: number, kind: "family" | "chord", openIndex = -1): void => {
      segments.forEach((segment, index) => {
        const active = index === selectedIndex;
        const open = index === openIndex;
        ctx.beginPath();
        ctx.arc(selectedView.x, selectedView.y, segment.outer, segment.start, segment.end);
        ctx.arc(selectedView.x, selectedView.y, segment.inner, segment.end, segment.start, true);
        ctx.closePath();
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = active
          ? "#59432c"
          : open ? "#315971"
          : (kind === "family" ? "#263e4d" : "#304451");
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = active ? "#ffce8a" : open ? "#9bd6ff" : "#a8c4d2";
        ctx.lineWidth = active || open ? 3 : 1;
        ctx.setLineDash(active || open ? [6, 3] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        const angle = (segment.start + segment.end) / 2;
        const radius = (segment.inner + segment.outer) / 2;
        const arcWidth = radius * (segment.end - segment.start) * 0.85;
        ctx.save();
        ctx.translate(selectedView.x + Math.cos(angle) * radius, selectedView.y + Math.sin(angle) * radius);
        const rotation = angle + Math.PI / 2;
        ctx.rotate(rotation + (Math.sin(angle) > 0 ? Math.PI : 0));
        ctx.fillStyle = "#f5f7f5";
        ctx.font = "600 12px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(labels[index], 0, 0, arcWidth);
        ctx.restore();
      });
    };
    const selectedNode = state.graph.nodes[selectedView.nodeId];
    const currentChord = selectedNode && selectedNode.customChordEnabled !== true
      ? findChordInCatalog(state.catalog, selectedNode.chordName, selectedNode.chordId)
      : null;
    const currentChordInFamily = selectedNode && selectedNode.customChordEnabled !== true
      ? findChordInCatalog({ families: [getSelectedChordFamily(state)] }, selectedNode.chordName, selectedNode.chordId)
      : null;
    drawSegments(
      geometry.familySegments,
      geometry.familyIndices.map((index) => state.catalog.families[index].name),
      currentChord ? geometry.familyIndices.indexOf(currentChord.familyIndex) : -1,
      "family",
      state.chordFanVisible ? geometry.selectedFamilySegmentIndex : -1,
    );
    drawSegments(
      geometry.chordSegments,
      getSelectedChordFamily(state).chords.map((chord) => chord.full_name),
      currentChordInFamily?.chordIndex ?? -1,
      "chord",
    );
  }
  return activeNodePulses;
}
