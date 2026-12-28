import type { StoreApi } from "zustand/vanilla";
import type { AppState } from "./app-state";
import { pointerToCanvas, hitTest, type HitZone } from "./graph-scene";

type Viewport = { x: number; y: number; zoom: number };

type GestureContext = {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  gestureHandled: boolean;
  longPressTimer: number | null;
  mode: "tap" | "drag-node" | "pan";
  targetNodeId: number | null;
  startedOnCenter: boolean;
  lastX: number;
  lastY: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createCanvasInteractions({
  store, isEditing, getHitZones, viewport, nodes, redraw, saveInteractionState,
  openNodeDetails, cycleSelectedNode, selectGraphNode, selectFamily, selectChord, addNode, removeNode,
}: {
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  isEditing: () => boolean;
  getHitZones: () => HitZone[];
  viewport: { current: () => Viewport; target: () => Viewport; animate: (value: Viewport) => void; cancel: () => void; set: (value: Viewport) => void };
  nodes: { move: (id: number, dx: number, dy: number) => void; unpin: () => void; finish: (id: number) => void };
  redraw: (canvas: HTMLCanvasElement) => void;
  saveInteractionState: () => void;
  openNodeDetails: (id: number) => void;
  cycleSelectedNode: () => void;
  selectGraphNode: (id: number, expandIfSelected?: boolean) => void;
  selectFamily: (index: number) => void;
  selectChord: (index: number) => void;
  addNode: (id?: number) => void;
  removeNode: (id?: number) => void;
}) {
  let pressContext: GestureContext | null = null;

  function bindCanvasInteractions(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const currentTarget = viewport.target();
      const oldZoom = currentTarget.zoom;
      const zoomDirection = event.deltaY > 0 ? -0.06 : 0.06;
      const newZoom = clamp(oldZoom + zoomDirection, 0.30, 1.85);
      if (newZoom === oldZoom) {
        return;
      }

      // Keep the content under the cursor stable while zooming.
      const centerX = rect.width * 0.5 + currentTarget.x;
      const centerY = rect.height * 0.5 + currentTarget.y;
      const ratio = newZoom / oldZoom;
      viewport.animate({
        x: currentTarget.x + (pointerX - centerX) * (1 - ratio),
        y: currentTarget.y + (pointerY - centerY) * (1 - ratio),
        zoom: newZoom,
      });
    }, { passive: false });

    const activePointers = new Map<number, { x: number; y: number }>();
    let prevPinchDist = 0;

    canvas.addEventListener("pointerdown", (event) => {
      viewport.cancel();
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (activePointers.size === 2) {
        // Second finger landed — start pinch, cancel any ongoing single-pointer gesture.
        const pts = [...activePointers.values()];
        prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (pressContext) {
          if (pressContext.longPressTimer !== null) window.clearTimeout(pressContext.longPressTimer);
          nodes.unpin();
          if (canvas.hasPointerCapture(pressContext.pointerId)) {
            canvas.releasePointerCapture(pressContext.pointerId);
          }
          pressContext = null;
        }
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      const point = pointerToCanvas(canvas, event);
      const hit = hitTest(getHitZones(), point);
      const startedOnCenter = hit?.kind === "center";
      const draggingGraphNode = isEditing() && (hit?.kind === "graph-node" || startedOnCenter);
      const panGesture = !hit;
      const state = store.getState();

      pressContext = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        gestureHandled: false,
        longPressTimer: null,
        mode: draggingGraphNode ? "drag-node" : panGesture ? "pan" : "tap",
        targetNodeId: hit?.kind === "graph-node"
          ? hit.nodeId
          : (startedOnCenter ? state.graph.selectedNodeId : null),
        startedOnCenter,
        lastX: event.clientX,
        lastY: event.clientY,
      };

      if (pressContext.mode === "drag-node" && pressContext.targetNodeId !== null) {
        const nodeId = pressContext.targetNodeId;
        pressContext.longPressTimer = window.setTimeout(() => {
          if (!pressContext || pressContext.moved) return;
          pressContext.longPressTimer = null;
          pressContext.gestureHandled = true;
          openNodeDetails(nodeId);
          if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
          pressContext = null;
        }, 550);
      }

      canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener("pointermove", (event) => {
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (activePointers.size >= 2) {
        const pts = [...activePointers.values()];
        const newDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (prevPinchDist > 0 && newDist > 0) {
          const factor = newDist / prevPinchDist;
          const current = viewport.current();
          const newZoom = clamp(current.zoom * factor, 0.30, 1.85);
          const rect = canvas.getBoundingClientRect();
          const midX = (pts[0].x + pts[1].x) * 0.5 - rect.left;
          const midY = (pts[0].y + pts[1].y) * 0.5 - rect.top;
          const centerX = rect.width * 0.5 + current.x;
          const centerY = rect.height * 0.5 + current.y;
          const ratio = newZoom / current.zoom;
          viewport.set({ x: current.x + (midX - centerX) * (1 - ratio), y: current.y + (midY - centerY) * (1 - ratio), zoom: newZoom });
          redraw(canvas);
        }
        prevPinchDist = newDist;
        return;
      }

      if (!pressContext || pressContext.pointerId !== event.pointerId) {
        return;
      }
      const dx = event.clientX - pressContext.startX;
      const dy = event.clientY - pressContext.startY;
      if (Math.hypot(dx, dy) > 10) {
        pressContext.moved = true;
      }

      if (pressContext.moved && pressContext.longPressTimer !== null) {
        window.clearTimeout(pressContext.longPressTimer);
        pressContext.longPressTimer = null;
      }

      if (pressContext.mode === "drag-node" && pressContext.targetNodeId !== null) {
        const nodeId = pressContext.targetNodeId;
        const deltaX = event.clientX - pressContext.lastX;
        const deltaY = event.clientY - pressContext.lastY;
        nodes.move(nodeId, deltaX, deltaY);
        pressContext.lastX = event.clientX;
        pressContext.lastY = event.clientY;
        redraw(canvas);
      } else if (pressContext.mode === "pan") {
        const deltaX = event.clientX - pressContext.lastX;
        const deltaY = event.clientY - pressContext.lastY;
        const current = viewport.current();
        viewport.set({ ...current, x: current.x + deltaX, y: current.y + deltaY });
        pressContext.lastX = event.clientX;
        pressContext.lastY = event.clientY;
        redraw(canvas);
      }
    });

    canvas.addEventListener("pointerup", (event) => {
      activePointers.delete(event.pointerId);
      if (activePointers.size < 2) {
        prevPinchDist = 0;
      }
      if (activePointers.size >= 1) {
        return;
      }
      if (!pressContext || pressContext.pointerId !== event.pointerId) {
        return;
      }

      if (pressContext.longPressTimer !== null) {
        window.clearTimeout(pressContext.longPressTimer);
        pressContext.longPressTimer = null;
      }
      if (pressContext.gestureHandled) {
        pressContext = null;
        return;
      }
      const point = pointerToCanvas(canvas, event);
      if (pressContext.mode === "drag-node") {
        nodes.unpin();
        redraw(canvas);
        const draggedNodeId = pressContext.targetNodeId;
        if (draggedNodeId !== null && pressContext.moved) {
          nodes.finish(draggedNodeId);
        }
        if (draggedNodeId !== null && !pressContext.moved) {
          if (pressContext.startedOnCenter) {
            cycleSelectedNode();
            if (canvas.hasPointerCapture(event.pointerId)) {
              canvas.releasePointerCapture(event.pointerId);
            }
            pressContext = null;
            return;
          }
          selectGraphNode(draggedNodeId, true);
        }
      } else if (!pressContext.moved) {
        const hit = hitTest(getHitZones(), point);
        if (hit?.kind === "family") {
          if (isEditing()) selectFamily(hit.index);
        } else if (hit?.kind === "chord") {
          if (isEditing()) selectChord(hit.index);
        } else if (hit?.kind === "add") {
          if (isEditing()) addNode(hit.nodeId);
        } else if (hit?.kind === "remove") {
          if (isEditing()) removeNode(hit.nodeId);
        } else if (hit?.kind === "center") {
          if (isEditing()) cycleSelectedNode();
        } else if (hit?.kind === "graph-node") {
          selectGraphNode(hit.nodeId, true);
        } else if (!hit) {
          store.setState({ expandedNodeId: null, chordFanVisible: false });
        }
      }
      if (pressContext.mode === "pan" && pressContext.moved) {
        saveInteractionState();
      }
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      pressContext = null;
    });

    canvas.addEventListener("pointercancel", (event) => {
      activePointers.delete(event.pointerId);
      if (activePointers.size < 2) prevPinchDist = 0;
      if (!pressContext || pressContext.pointerId !== event.pointerId) {
        return;
      }
      if (pressContext.longPressTimer !== null) window.clearTimeout(pressContext.longPressTimer);
      nodes.unpin();
      redraw(canvas);
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      pressContext = null;
    });
  }

  return bindCanvasInteractions;
}
