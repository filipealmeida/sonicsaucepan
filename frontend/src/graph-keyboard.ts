import type { StoreApi } from "zustand/vanilla";
import type { AppState } from "./app-state";
import { selectedGraphNode } from "./catalog-selection";
import { graphSequence } from "./loop-graph";

export function createGraphKeyboard({
  root, store, isEditing, wrapIndex, selectGraphNode, selectFamily, selectChord, addNode, removeNode,
  centerGraph, revealNode, openNodeDetails, zoomBy, panBy, moveNode,
}: {
  root: HTMLElement;
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  isEditing: () => boolean;
  wrapIndex: (index: number, length: number) => number;
  selectGraphNode: (id: number, expandIfSelected?: boolean) => void;
  selectFamily: (index: number) => void;
  selectChord: (index: number) => void;
  addNode: () => void;
  removeNode: () => void;
  centerGraph: () => void;
  revealNode: (canvas: HTMLCanvasElement, id: number) => void;
  openNodeDetails: (id: number) => void;
  zoomBy: (delta: number) => void;
  panBy: (dx: number, dy: number) => void;
  moveNode: (id: number, dx: number, dy: number) => void;
}) {
  function bindGraphKeyboard(shell: HTMLElement): void {
    const disclosure = shell.querySelector<HTMLDetailsElement>(".graph-keyboard");
    if (!disclosure) return;
    const focusSelected = () => {
      const id = store.getState().graph.selectedNodeId;
      const target = root.querySelector<HTMLElement>(`[data-focus-key="graph-node-${id}"]`)
        ?? root.querySelector<HTMLElement>("[data-focus-key='graph-keyboard']");
      target?.focus();
    };
    const togglePicker = () => {
      const state = store.getState();
      if (!selectedGraphNode(state)) return;
      if (state.expandedNodeId !== null) {
        store.setState({ expandedNodeId: null, chordFanVisible: false, status: "Chord picker closed" });
      } else {
        selectGraphNode(state.graph.selectedNodeId, true);
      }
    };

    disclosure.querySelectorAll<HTMLButtonElement>("[data-graph-node]").forEach((button) => {
      button.addEventListener("click", () => {
        const id = Number(button.dataset.graphNode);
        selectGraphNode(id);
        const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
        if (canvas) revealNode(canvas, id);
      });
    });
    disclosure.querySelector<HTMLButtonElement>("[data-graph-picker]")?.addEventListener("click", togglePicker);
    disclosure.querySelectorAll<HTMLButtonElement>("[data-graph-family]").forEach((button) => {
      button.addEventListener("click", () => selectFamily(Number(button.dataset.graphFamily)));
    });
    disclosure.querySelectorAll<HTMLButtonElement>("[data-graph-chord]").forEach((button) => {
      button.addEventListener("click", () => selectChord(Number(button.dataset.graphChord)));
    });
    disclosure.addEventListener("keydown", (event) => {
      const target = event.target;
      if (!disclosure.open || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
        || (target instanceof HTMLElement && (target.isContentEditable || !!target.closest("input, textarea, select, [role='textbox']")))) return;
      const state = store.getState();
      const sequence = graphSequence(state.graph);
      const node = selectedGraphNode(state);
      const key = event.key.toLowerCase();
      if (key === "escape" && state.expandedNodeId !== null) {
        event.preventDefault();
        event.stopPropagation();
        togglePicker();
        root.querySelector<HTMLElement>("[data-focus-key='graph-picker']")?.focus({ preventScroll: true });
      } else if (!event.shiftKey && (key === "[" || key === "]") && sequence.length) {
        event.preventDefault();
        const index = sequence.findIndex((item) => item.id === state.graph.selectedNodeId);
        const next = sequence[wrapIndex(index + (key === "]" ? 1 : -1), sequence.length)];
        selectGraphNode(next.id);
        const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
        if (canvas) revealNode(canvas, next.id);
        focusSelected();
      } else if (isEditing() && !event.shiftKey && key === "c" && node) {
        event.preventDefault();
        addNode();
        focusSelected();
      } else if (isEditing() && !event.shiftKey && (key === "delete" || key === "backspace") && node) {
        event.preventDefault();
        removeNode();
        focusSelected();
      } else if (isEditing() && !event.shiftKey && key === "o" && node) {
        event.preventDefault();
        togglePicker();
        root.querySelector<HTMLElement>("[data-focus-key='graph-picker']")?.focus({ preventScroll: true });
      } else if (isEditing() && !event.shiftKey && key === "d" && node) {
        event.preventDefault();
        openNodeDetails(node.id);
      } else if (!event.shiftKey && key === "f") {
        event.preventDefault();
        centerGraph();
      } else if (key === "+" || key === "=" || key === "-" || key === "_") {
        event.preventDefault();
        zoomBy(key === "+" || key === "=" ? 0.1 : -0.1);
      } else if (["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key)) {
        if (event.shiftKey && (!node || !isEditing())) return;
        event.preventDefault();
        const dx = key === "arrowleft" ? -24 : key === "arrowright" ? 24 : 0;
        const dy = key === "arrowup" ? -24 : key === "arrowdown" ? 24 : 0;
        if (event.shiftKey && node) {
          moveNode(node.id, dx, dy);
        } else {
          panBy(dx, dy);
        }
      }
    });
  }

  return bindGraphKeyboard;
}
