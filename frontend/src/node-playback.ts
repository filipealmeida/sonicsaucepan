import type { StoreApi } from "zustand/vanilla";
import type { AppState, EffectOption, LoopGraph, WaveformOption } from "./app-state";
import { findChordInCatalog, type ChordEntry } from "./chord-catalog";
import { resolveNodeCustomPlaybackData } from "./chord-playback";
import { effectiveEffectsForNode, effectiveWaveformForNode } from "./settings-logic";

export function createNodePlayback({ store, saveGraph, playChordPreview, isPlaying }: {
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  saveGraph: (graph: LoopGraph) => void;
  isPlaying: () => boolean;
  playChordPreview: (chord: ChordEntry, options: {
    pulseNodeId?: number; pulseColorIndex?: number; sustainMs?: number; velocity?: number;
    humanize?: boolean; humanizeAmount?: number; layerWidth?: number; midiNotesOverride?: number[];
    tonesTextOverride?: string; labelOverride?: string; familyNameOverride?: string;
    waveformOverride?: WaveformOption; effectsOverride?: EffectOption; inheritEffects?: boolean;
    arpeggiate?: boolean;
    startTime?: number;
  }) => void;
}) {
  function syncSelectionToNode(
    nodeId: number,
    status: string,
    options?: {
      updateSelection?: boolean;
      sustainMs?: number;
      velocity?: number;
      humanize?: boolean;
      humanizeAmount?: number;
      layerWidth?: number;
      playbackGraph?: LoopGraph;
      pulseNodeId?: number;
      pulseColorIndex?: number;
      arpeggiate?: boolean;
      startTime?: number;
    },
  ): void {
    const state = store.getState();
    const playbackGraph = options?.playbackGraph ?? state.graph;
    const node = playbackGraph.nodes[nodeId];
    if (!node) {
      return;
    }

    const updateSelection = options?.updateSelection ?? true;
    const nodeMuted = node.muted === true;

    const nodeWaveform = effectiveWaveformForNode(state, node);
    const nodeEffects = effectiveEffectsForNode(state, node);
    const customPlayback = resolveNodeCustomPlaybackData(state, node);
    const match = customPlayback ? null : findChordInCatalog(state.catalog, node.chordName, node.chordId);
    const updatedGraph = updateSelection
      ? {
        ...state.graph,
        selectedNodeId: nodeId,
      }
      : state.graph;

    if (!nodeMuted && customPlayback) {
      const skipSound = !state.settings.alwaysPlayChords && isPlaying() && updateSelection;
      if (!skipSound) {
        playChordPreview({ full_name: node.chordName || customPlayback.label }, {
          pulseNodeId: options?.pulseNodeId,
          pulseColorIndex: options?.pulseColorIndex,
          sustainMs: options?.sustainMs,
          velocity: options?.velocity,
          humanize: options?.humanize,
          humanizeAmount: options?.humanizeAmount,
          layerWidth: options?.layerWidth,
          arpeggiate: options?.arpeggiate,
          startTime: options?.startTime,
          midiNotesOverride: customPlayback.midiNotes,
          tonesTextOverride: customPlayback.tonesText,
          labelOverride: customPlayback.label,
          familyNameOverride: "Custom",
          waveformOverride: nodeWaveform,
          effectsOverride: nodeEffects,
          inheritEffects: node.effectsOverride == null,
        });
      }
    } else if (!nodeMuted && match) {
      const chord = state.catalog.families[match.familyIndex]?.chords[match.chordIndex];
      if (chord) {
        const skipSound = !state.settings.alwaysPlayChords && isPlaying() && updateSelection;
        if (!skipSound) {
          playChordPreview(chord, {
            pulseNodeId: options?.pulseNodeId,
            pulseColorIndex: options?.pulseColorIndex,
            sustainMs: options?.sustainMs,
            velocity: options?.velocity,
            humanize: options?.humanize,
            humanizeAmount: options?.humanizeAmount,
            layerWidth: options?.layerWidth,
            arpeggiate: options?.arpeggiate,
            startTime: options?.startTime,
            waveformOverride: nodeWaveform,
            effectsOverride: nodeEffects,
            inheritEffects: node.effectsOverride == null,
          });
        }
      }
    }

    if (updateSelection) {
      saveGraph(updatedGraph);
      const keepCatalogSelection = isPlaying() || !match || state.catalog.families[match.familyIndex].styleId !== state.activeStyleId;
      store.setState({
        ...state,
        graph: updatedGraph,
        selectedFamilyIndex: keepCatalogSelection
          ? state.selectedFamilyIndex
          : (match?.familyIndex ?? state.selectedFamilyIndex),
        selectedChordIndex: keepCatalogSelection
          ? state.selectedChordIndex
          : (match?.chordIndex ?? state.selectedChordIndex),
        // During perform playback, do not auto-expand/switch family fan.
        chordFanVisible: keepCatalogSelection ? state.chordFanVisible : true,
        status,
      });
    }
  }

  return syncSelectionToNode;
}
