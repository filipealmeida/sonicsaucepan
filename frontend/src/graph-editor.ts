import type { StoreApi } from "zustand/vanilla";
import type { AppState, GraphHistoryEntry, GraphNode, LoopGraph } from "./app-state";
import { styleAvailabilityMessage, type ChordEntry } from "./chord-catalog";
import { effectiveNodeChordLabel } from "./chord-playback";
import { getSelectedChordFamily } from "./catalog-selection";
import { insertionPositions } from "./graph-placement";
import { addAfterSelected, graphHeadIds, graphSequence, nextNodeIdAfter, nextSelected, normalizeGraphHeads, removeSelected } from "./loop-graph";

export function createGraphEditor({
  root, store, isEditing, nodeOffsets, nodeVelocities, saveGraph, findPickerChord, getSelectedChord,
  initMissingNodeOffsets, trimNodeOffsets, graphHistoryEntry, setPendingHistory, stopPlayback, centerGraph, appendDebugLog,
}: {
  root: HTMLElement;
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  isEditing: () => boolean;
  nodeOffsets: Record<number, { x: number; y: number }>;
  nodeVelocities: Record<number, { vx: number; vy: number }>;
  saveGraph: (graph: LoopGraph) => void;
  findPickerChord: (state: AppState, node: GraphNode | undefined) => { familyIndex: number; chordIndex: number } | null;
  getSelectedChord: (state: AppState) => ChordEntry;
  initMissingNodeOffsets: () => void;
  trimNodeOffsets: (graph: LoopGraph) => void;
  graphHistoryEntry: (graph: LoopGraph) => GraphHistoryEntry;
  setPendingHistory: (entry: GraphHistoryEntry) => void;
  stopPlayback: () => void;
  centerGraph: () => void;
  appendDebugLog: (message: string) => void;
}) {
  function addNode(nodeId = store.getState().graph.selectedNodeId, fromEditor = false): void {
    if (!isEditing() && !fromEditor) {
      store.setState({ status: "Turn Edit on to add or remove chords." });
      return;
    }
    const state = store.getState();
    const sourceNode = state.graph.nodes[nodeId];
    if (!sourceNode) {
      store.setState({ status: "Select a chord to copy." });
      return;
    }
    const sourceChordName = sourceNode.chordName;
    const sourceLabel = effectiveNodeChordLabel(state, sourceNode);
    const previousSelectedId = sourceNode.id;
    const previousCount = graphSequence(state.graph).length;
    const insertedNodeId = state.graph.nextNodeId;
    const graph = addAfterSelected({ ...state.graph, selectedNodeId: nodeId }, sourceChordName);
    initMissingNodeOffsets();
    const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
    const rect = canvas?.getBoundingClientRect();
    const nodeRadius = rect ? Math.max(28, Math.min(rect.width, rect.height) * 0.14 * 0.95) : 50;
    const positions = insertionPositions(
      graphSequence(state.graph), nodeOffsets, previousSelectedId, insertedNodeId, Math.max(120, nodeRadius * 2.4),
    );
    const reflowedNodeIds = Object.keys(positions).map(Number).filter((id) => id !== insertedNodeId);
    if (reflowedNodeIds.length) {
      setPendingHistory({ ...graphHistoryEntry(state.graph), reflowedNodeIds });
    }
    for (const [id, position] of Object.entries(positions)) {
      nodeOffsets[Number(id)] = position;
      nodeVelocities[Number(id)] = { vx: 0, vy: 0 };
    }
    trimNodeOffsets(graph);
    saveGraph(graph);
    const nextCount = graphSequence(graph).length;
    const match = findPickerChord(state, sourceNode);
    store.setState({
      graph,
      chordPickerMode: "change",
      expandedNodeId: null,
      chordFanVisible: true,
      selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
      selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
      status: `Copied ${sourceLabel}. Choose a chord to change the new step.`,
    });
    appendDebugLog(
      `[ui] add node id=${insertedNodeId} after=${previousSelectedId} chord="${sourceChordName}" count ${previousCount}->${nextCount}`,
    );

    if (canvas) {
      centerGraph();
    }
  }

  function addInitialNode(chosenChord?: ChordEntry, fromEditor = false): void {
    if (!isEditing() && !fromEditor) return;
    const state = store.getState();
    const isFirst = graphSequence(state.graph).length === 0;
    const sourceNode = state.graph.nodes[state.graph.selectedNodeId];
    if (!chosenChord && !sourceNode && !getSelectedChordFamily(state).chords.length) {
      store.setState({ status: styleAvailabilityMessage(state.catalog, state.activeStyleId) });
      return;
    }
    const chordName = chosenChord?.full_name ?? sourceNode?.chordName ?? getSelectedChord(state).full_name;
    const chordId = chosenChord ? chosenChord.id : sourceNode?.chordId ?? getSelectedChord(state).id;
    const nodeId = state.graph.nextNodeId;
    const nextNode: GraphNode = {
      id: nodeId,
      type: "chord-selection",
      chordName,
      chordId,
      beatsPerChordOverride: sourceNode?.beatsPerChordOverride ?? null,
      muted: sourceNode?.muted === true,
      waveformOverride: sourceNode?.waveformOverride ?? null,
      effectsOverride: sourceNode?.effectsOverride ?? null,
      bassPresetOverride: sourceNode?.bassPresetOverride ?? null,
      customChordEnabled: !chosenChord && sourceNode?.customChordEnabled === true,
      customChordInputKind: sourceNode?.customChordInputKind === "midi" ? "midi" : "tones",
      customChordRawInput: sourceNode?.customChordRawInput ?? "",
      customChordTransposeWithCentralTone: sourceNode?.customChordTransposeWithCentralTone === true,
      nextId: nodeId,
    };

    const graph = normalizeGraphHeads({
      ...state.graph,
      selectedNodeId: nodeId,
      nextNodeId: nextNodeIdAfter({ ...state.graph.nodes, [nodeId]: nextNode }, nodeId),
      headIds: [...graphHeadIds(state.graph), nodeId],
      nodes: {
        ...state.graph.nodes,
        [nodeId]: nextNode,
      },
    });

    const prevOffset = nodeOffsets[state.graph.selectedNodeId] ?? { x: 0, y: 0 };
    nodeOffsets[nodeId] = {
      x: prevOffset.x + 140,
      y: prevOffset.y + 100,
    };
    nodeVelocities[nodeId] = { vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4 };

    saveGraph(graph);

    const match = findPickerChord(state, nextNode);
    store.setState({
      ...state,
      graph,
      chordPickerMode: "change",
      expandedNodeId: null,
      selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
      selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
      chordFanVisible: true,
      status: isFirst ? `Started loop with ${chordName}.` : `Parallel loop added with ${chordName}.`,
    });
    appendDebugLog(
      `[ui] add initial node id=${nodeId} chord="${chordName}" totalInitial=${graphHeadIds(graph).length}`,
    );

    const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
    if (canvas) {
      centerGraph();
    }
  }

  function removeNode(nodeId = store.getState().graph.selectedNodeId, fromEditor = false): void {
    if (!isEditing() && !fromEditor) {
      store.setState({ status: "Turn Edit on to add or remove chords." });
      return;
    }
    const state = store.getState();
    const nodeCount = graphSequence(state.graph).length;
    if (nodeCount === 0) return;
    const node = state.graph.nodes[nodeId];
    if (!node) {
      store.setState({ status: "Select a chord to remove." });
      return;
    }
    const label = effectiveNodeChordLabel(state, node);
    const removedNodeId = node.id;
    const previousCount = graphSequence(state.graph).length;
    const sourceGraph = { ...state.graph, selectedNodeId: nodeId };
    const graph = removeSelected(sourceGraph);
    if (graph === sourceGraph) return;
    setPendingHistory(graphHistoryEntry(state.graph));
    if (graphSequence(graph).length === 0) stopPlayback();
    trimNodeOffsets(graph);
    saveGraph(graph);
    const nextCount = graphSequence(graph).length;
    const selectedNode = graph.nodes[graph.selectedNodeId];
    const match = findPickerChord(state, selectedNode);
    store.setState({
      graph,
      chordPickerMode: "change",
      expandedNodeId: null,
      selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
      selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
      status: `Removed ${label} from the loop`,
    });
    appendDebugLog(
      `[ui] remove node id=${removedNodeId} chord="${label}" count ${previousCount}->${nextCount}`,
    );
  }

  function cycleSelectedNode(): void {
    const state = store.getState();
    const graph = nextSelected(state.graph);
    const selectedNode = graph.nodes[graph.selectedNodeId];
    const selectedChord = selectedNode?.chordName ?? "";
    const match = findPickerChord(state, selectedNode);
    trimNodeOffsets(graph);
    saveGraph(graph);
    store.setState({
      graph,
      expandedNodeId: null,
      chordFanVisible: true,
      selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
      selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
      status: `Selected ${selectedChord || "chord"}`,
    });
    appendDebugLog(
      `[ui] cycle selected node -> id=${graph.selectedNodeId} chord="${selectedChord || "node"}"`,
    );
  }

  return { addNode, addInitialNode, removeNode, cycleSelectedNode };
}
