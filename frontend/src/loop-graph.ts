import type { GraphNode, LoopGraph } from "./app-state";

export function createInitialGraph(initialChord: string): LoopGraph {
  return {
    headId: 0,
    headIds: [0],
    selectedNodeId: 0,
    nextNodeId: 1,
    nodes: {
      0: {
        id: 0,
        type: "chord-selection",
        chordName: initialChord,
        beatsPerChordOverride: null,
        muted: false,
        waveformOverride: null,
        effectsOverride: null,
        bassPresetOverride: null,
        customChordEnabled: false,
        customChordInputKind: "tones",
        customChordRawInput: "",
        customChordTransposeWithCentralTone: false,
        nextId: 0,
      },
    },
  };
}

export function createEmptyGraph(nextNodeId = 0): LoopGraph {
  return { headId: -1, headIds: [], selectedNodeId: -1, nextNodeId, nodes: {} };
}

export function nextAvailableNodeId(nodes: Record<number, GraphNode>, start: number): number {
  let id = start;
  while (nodes[id]) {
    id = id === Number.MAX_SAFE_INTEGER - 1 ? 0 : id + 1;
    if (id === start) throw new Error("No graph node IDs available.");
  }
  return id;
}

export function nextNodeIdAfter(nodes: Record<number, GraphNode>, id: number): number {
  return nextAvailableNodeId(nodes, id === Number.MAX_SAFE_INTEGER - 1 ? 0 : id + 1);
}

export function graphHeadIds(graph: LoopGraph): number[] {
  const heads: number[] = [];
  const seen = new Set<number>();
  const pushHead = (value: unknown): void => {
    const id = Number(value);
    if (!Number.isFinite(id) || seen.has(id) || !graph.nodes[id]) {
      return;
    }
    seen.add(id);
    heads.push(id);
  };

  if (Array.isArray(graph.headIds)) {
    graph.headIds.forEach((id) => pushHead(id));
  }
  pushHead(graph.headId);

  if (heads.length === 0) {
    const fallback = Object.keys(graph.nodes)
      .map((value) => Number(value))
      .find((id) => Number.isFinite(id) && !!graph.nodes[id]);
    if (fallback !== undefined) {
      heads.push(fallback);
    }
  }

  return heads;
}

export function normalizeGraphHeads(graph: LoopGraph): LoopGraph {
  const heads = graphHeadIds(graph);
  return {
    ...graph,
    headId: heads[0] ?? graph.headId,
    headIds: heads,
  };
}

export function collectReachableNodeIds(graph: LoopGraph, startId: number, maxSteps = 2048): Set<number> {
  const reachable = new Set<number>();
  let cursor = startId;
  for (let step = 0; step < maxSteps; step += 1) {
    const node = graph.nodes[cursor];
    if (!node || reachable.has(node.id)) {
      break;
    }
    reachable.add(node.id);
    cursor = node.nextId;
  }
  return reachable;
}

export function setNodeAsGraphHead(graph: LoopGraph, nodeId: number): LoopGraph {
  if (!graph.nodes[nodeId]) {
    return graph;
  }

  const currentHeads = graphHeadIds(graph);
  const nextHeads: number[] = [];
  let replaced = false;

  currentHeads.forEach((headId) => {
    const reachable = collectReachableNodeIds(graph, headId);
    if (reachable.has(nodeId)) {
      if (!replaced) {
        nextHeads.push(nodeId);
        replaced = true;
      }
      return;
    }
    nextHeads.push(headId);
  });

  if (!replaced) {
    nextHeads.push(nodeId);
  }

  const normalizedHeads = Array.from(new Set(nextHeads)).filter((id) => !!graph.nodes[id]);
  const fallbackHead = normalizedHeads[0] ?? nodeId;

  return normalizeGraphHeads({
    ...graph,
    headId: fallbackHead,
    headIds: normalizedHeads.length > 0 ? normalizedHeads : [fallbackHead],
  });
}

export function graphSequence(graph: LoopGraph, maxSteps = 512): GraphNode[] {
  const output: GraphNode[] = [];
  const visited = new Set<number>();
  let safetySteps = 0;

  const walkFrom = (startId: number): void => {
    let cursor = startId;
    for (let step = 0; step < maxSteps; step += 1) {
      if (safetySteps >= maxSteps * 4) {
        return;
      }
      safetySteps += 1;
      const node = graph.nodes[cursor];
      if (!node || visited.has(node.id)) {
        return;
      }
      output.push(node);
      visited.add(node.id);
      cursor = node.nextId;
    }
  };

  graphHeadIds(graph).forEach((headId) => walkFrom(headId));
  Object.keys(graph.nodes).forEach((key) => {
    const nodeId = Number(key);
    if (!Number.isFinite(nodeId) || visited.has(nodeId)) {
      return;
    }
    walkFrom(nodeId);
  });

  return output;
}

export function progressionGroups(graph: LoopGraph): GraphNode[][] {
  const visited = new Set<number>();
  const groups: GraphNode[][] = [];
  for (const startId of [...graphHeadIds(graph), ...Object.keys(graph.nodes).map(Number)]) {
    const group: GraphNode[] = [];
    let node = graph.nodes[startId];
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      group.push(node);
      node = graph.nodes[node.nextId];
    }
    if (group.length) groups.push(group);
  }
  return groups;
}

export function findPredecessor(graph: LoopGraph, nodeId: number): GraphNode | null {
  for (const node of Object.values(graph.nodes)) {
    if (node.nextId === nodeId) {
      return node;
    }
  }
  return null;
}

export function addAfterSelected(graph: LoopGraph, chordName: string): LoopGraph {
  const selected = graph.nodes[graph.selectedNodeId];
  if (!selected) {
    return graph;
  }

  const newId = graph.nextNodeId;
  const nextGraph: LoopGraph = {
    ...graph,
    selectedNodeId: newId,
    nextNodeId: nextNodeIdAfter({ ...graph.nodes, [newId]: selected }, newId),
    nodes: {
      ...graph.nodes,
      [selected.id]: { ...selected, nextId: newId },
      [newId]: {
        id: newId,
        type: selected.type,
        chordName,
        chordId: selected.chordId,
        beatsPerChordOverride: selected.beatsPerChordOverride ?? null,
        muted: selected.muted === true,
        waveformOverride: selected.waveformOverride ?? null,
        effectsOverride: selected.effectsOverride ?? null,
        bassPresetOverride: selected.bassPresetOverride ?? null,
        customChordEnabled: selected.customChordEnabled === true,
        customChordInputKind: selected.customChordInputKind === "midi" ? "midi" : "tones",
        customChordRawInput: selected.customChordRawInput ?? "",
        customChordTransposeWithCentralTone: selected.customChordTransposeWithCentralTone === true,
        nextId: selected.nextId,
      },
    },
  };
  return normalizeGraphHeads(nextGraph);
}

export function removeSelected(graph: LoopGraph): LoopGraph {
  const target = graph.nodes[graph.selectedNodeId];
  if (!target) {
    return graph;
  }

  if (target.nextId === target.id) {
    const nodes = { ...graph.nodes };
    delete nodes[target.id];
    if (Object.keys(nodes).length === 0) return createEmptyGraph(graph.nextNodeId);
    const headIds = graphHeadIds(graph).filter((id) => id !== target.id && nodes[id]);
    const selectedNodeId = headIds[0] ?? Number(Object.keys(nodes)[0]);
    return normalizeGraphHeads({
      ...graph,
      nodes,
      headId: selectedNodeId,
      headIds: headIds.length ? headIds : [selectedNodeId],
      selectedNodeId,
    });
  }

  const predecessor = findPredecessor(graph, target.id);
  if (!predecessor) {
    return graph;
  }

  const updatedNodes = { ...graph.nodes };
  delete updatedNodes[target.id];
  updatedNodes[predecessor.id] = {
    ...predecessor,
    nextId: target.nextId,
  };

  const currentHeads = graphHeadIds(graph);
  const nextHeads = currentHeads.filter((id) => id !== target.id);
  if (currentHeads.includes(target.id)) {
    const replacementHead = target.nextId;
    if (updatedNodes[replacementHead] && !nextHeads.includes(replacementHead)) {
      nextHeads.push(replacementHead);
    }
  }
  const compactHeads = nextHeads.filter((id) => !!updatedNodes[id]);
  const fallbackHead = compactHeads[0] ?? Number(Object.keys(updatedNodes)[0] ?? 0);

  const nextGraph: LoopGraph = {
    ...graph,
    headId: fallbackHead,
    headIds: compactHeads.length > 0 ? compactHeads : [fallbackHead],
    selectedNodeId: predecessor.id,
    nodes: updatedNodes,
  };
  return normalizeGraphHeads(nextGraph);
}

export function nextSelected(graph: LoopGraph): LoopGraph {
  const selected = graph.nodes[graph.selectedNodeId];
  if (!selected) {
    return graph;
  }

  return {
    ...graph,
    selectedNodeId: selected.nextId,
  };
}
