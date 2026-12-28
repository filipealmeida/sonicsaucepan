import type { AppState, GraphNode } from "./app-state";
import type { ChordFamily } from "./chord-catalog";

export function getSelectedChordFamily(state: AppState): ChordFamily {
  const family = state.catalog.families[state.selectedFamilyIndex];
  return family?.styleId === state.activeStyleId ? family : { name: "Unavailable", chords: [] };
}


export function selectedGraphNode(state: AppState): GraphNode | null {
  return state.graph.nodes[state.graph.selectedNodeId] ?? null;
}

export function visibleFamilyIndices(state: AppState): number[] {
  return state.catalog.families.flatMap((family, index) => family.styleId === state.activeStyleId ? [index] : []);
}
