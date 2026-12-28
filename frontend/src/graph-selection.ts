import type { StoreApi } from "zustand/vanilla";
import type { AppState, GraphNode, LoopGraph } from "./app-state";
import { effectiveNodeChordLabel } from "./chord-playback";
import { diagramNotes } from "./chord-sheet";

export function createGraphSelection({
  store, isEditing, saveGraph, findPickerChord, syncSelectionToNode, wrapIndex, styleName, expandNode,
}: {
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  isEditing: () => boolean;
  saveGraph: (graph: LoopGraph) => void;
  findPickerChord: (state: AppState, node: GraphNode | undefined) => { familyIndex: number; chordIndex: number } | null;
  syncSelectionToNode: (id: number, status: string, options: { updateSelection: boolean; sustainMs: number; velocity: number; humanize: boolean }) => void;
  wrapIndex: (index: number, length: number) => number;
  styleName: (id: string) => string;
  expandNode: (id: number) => void;
}) {
  function selectGraphNode(nodeId: number, expandIfSelected = false, fromEditor = false): void {
    const state = store.getState();
    const node = state.graph.nodes[nodeId];
    if (!node) return;
    if (!isEditing() && !fromEditor) {
      const label = effectiveNodeChordLabel(state, node);
      const notesAvailable = diagramNotes(state, node).notes.length > 0;
      const status = node.muted ? `${label} is muted.` : !notesAvailable ? `${label} is unavailable or unplayable.` : `Playing ${label}`;
      if (!node.muted && notesAvailable) {
        syncSelectionToNode(nodeId, `Audition ${label}`, {
          updateSelection: false,
          sustainMs: 1100,
          velocity: 1,
          humanize: false,
        });
      }
      const match = findPickerChord(state, node);
      store.setState({
        graph: { ...state.graph, selectedNodeId: nodeId },
        selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
        selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
        expandedNodeId: null,
        chordFanVisible: false,
        status,
      });
      return;
    }
    const expand = expandIfSelected && nodeId === state.graph.selectedNodeId && state.expandedNodeId !== nodeId;
    const graph = { ...state.graph, selectedNodeId: nodeId };
    const match = findPickerChord(state, node);
    saveGraph(graph);
    store.setState({
      graph,
      chordPickerMode: "change",
      expandedNodeId: expand ? nodeId : null,
      selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
      selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
      chordFanVisible: false,
      status: expand ? "Choose a chord group" : `Selected ${effectiveNodeChordLabel(state, node)}`,
    });
    if (expand) expandNode(nodeId);
  }

  function selectFamily(index: number): void {
    const state = store.getState();
    const next = wrapIndex(index, state.catalog.families.length);
    if (state.catalog.families[next]?.styleId !== state.activeStyleId) return;
    store.setState({
      selectedFamilyIndex: next,
      selectedChordIndex: 0,
      chordFanVisible: true,
      status: `Browsing ${state.catalog.families[next].name} chords`,
    });
  }

  function selectStyle(styleId: string): void {
    const state = store.getState();
    const index = state.catalog.families.findIndex((family) => family.styleId === styleId);
    if (index < 0) {
      store.setState({ status: "That chord style is unavailable." });
      return;
    }
    store.setState({
      activeStyleId: styleId,
      selectedFamilyIndex: index,
      selectedChordIndex: 0,
      chordFanVisible: true,
      status: `Browsing ${styleName(styleId)} chords`,
    });
  }

  return { selectNode: selectGraphNode, selectFamily, selectStyle };
}
