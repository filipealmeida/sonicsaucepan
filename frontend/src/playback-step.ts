import type { AppState, LoopGraph } from "./app-state";
import { findChordInCatalog } from "./chord-catalog";
import { computeBassNotes, computeBassNotesFromRootMidi, resolveNodeCustomPlaybackData } from "./chord-playback";
import { graphHeadIds } from "./loop-graph";
import { effectiveBassPresetForNode, effectiveBeatsPerChordForNode } from "./settings-logic";
import { computeAccent } from "./synth-audio";

export type PerformTrackState = {
  headId: number;
  pulseColorIndex: number;
  cursorNodeId: number | null;
  stepCount: number;
  beatWithinChord: number;
  currentChordSteps: number;
  timerId: number | null;
  transition: { fromId: number; toId: number; startMs: number } | null;
};
type PerformStepOptions = {
  updatePlayingSteps: () => void;
  syncSelectionToNode: (nodeId: number, status: string, options?: {
    updateSelection?: boolean; sustainMs?: number; velocity?: number; humanize?: boolean;
    humanizeAmount?: number; layerWidth?: number; playbackGraph?: LoopGraph;
    pulseNodeId?: number; pulseColorIndex?: number;
    arpeggiate?: boolean;
  }) => void;
  playBassNotes: (notes: number[], beatMs: number, options?: {
    velocity?: number; humanize?: boolean; accent?: number; humanizeAmount?: number;
  }) => void;
  reportBassVoicing?: (notes: number[], unshifted: number[], nodeId: number) => void;
  reducedMotion: boolean;
  now: () => number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function currentPerformStepMs(track: PerformTrackState, state: AppState): number {
  const { bpm, swing } = state.settings;
  const bpc = effectiveBeatsPerChordForNode(state, track.cursorNodeId);
  // For sub-beat values the timer fires every bpc beats; for whole beats it fires every 1 beat.
  const stepBeats = bpc < 1 ? bpc : 1;
  const beatMs = 60000 / clamp(bpm, 40, 240);
  const stepMs = beatMs * stepBeats;
  if (swing <= 0 || stepBeats < 1) {
    return stepMs;
  }
  const swingRatio = clamp(swing / 100, 0, 0.75);
  const isOddStep = track.stepCount % 2 === 1;
  const multiplier = isOddStep ? 1 - swingRatio * 0.5 : 1 + swingRatio * 0.5;
  return stepMs * multiplier;
}

export function performStep(track: PerformTrackState, state: AppState, options: PerformStepOptions): void {
  const { updatePlayingSteps, syncSelectionToNode, playBassNotes } = options;
  const graph = state.graph;
  const isChordBoundary = track.beatWithinChord === 0;
  const previousNodeId = track.cursorNodeId;
  if (!graph.nodes[track.headId]) {
    const fallbackHead = graphHeadIds(graph)[0];
    if (fallbackHead === undefined) {
      return;
    }
    track.headId = fallbackHead;
  }
  if (track.cursorNodeId === null || !graph.nodes[track.cursorNodeId]) {
    track.cursorNodeId = track.headId;
  } else if (isChordBoundary && track.stepCount > 0) {
    track.cursorNodeId = graph.nodes[track.cursorNodeId]?.nextId ?? track.headId;
  }

  if (track.cursorNodeId === null) {
    return;
  }

  if (isChordBoundary && previousNodeId !== null && previousNodeId !== track.cursorNodeId && !options.reducedMotion) {
    track.transition = { fromId: previousNodeId, toId: track.cursorNodeId, startMs: options.now() };
  }
  updatePlayingSteps();
  const nodeBeatsPerChord = effectiveBeatsPerChordForNode(state, track.cursorNodeId);
  // Sub-beat: every step is a chord boundary. Whole-beat: boundary every N beats.
  const stepsPerChord = nodeBeatsPerChord < 1 ? 1 : nodeBeatsPerChord;
  track.currentChordSteps = stepsPerChord;

  if (isChordBoundary) {
    const chordName = graph.nodes[track.cursorNodeId]?.chordName ?? "state";
    const { bpm, accentStrength, humanizeAmount, layerWidth } = state.settings;
    const beatMs = 60000 / clamp(bpm, 40, 240);
    const sustainMs = nodeBeatsPerChord * beatMs * 0.92;
    const chordAccent = computeAccent(0, stepsPerChord, accentStrength);
    const humanizeDepth = clamp(humanizeAmount / 100, 0, 1);
    syncSelectionToNode(track.cursorNodeId, `Performing ${chordName}`, {
      updateSelection: false,
      sustainMs,
      velocity: chordAccent,
      humanize: true,
      humanizeAmount: humanizeDepth,
      layerWidth,
      arpeggiate: state.settings.chordPlaybackStyle === "arpeggio",
      pulseNodeId: track.cursorNodeId,
      pulseColorIndex: track.pulseColorIndex,
    });
    const node = graph.nodes[track.cursorNodeId];
    const nodeMuted = node?.muted === true;
    const bassPreset = node ? effectiveBassPresetForNode(state, node) : "off";
    const catalog = state.catalog;
    const customPlayback = node ? resolveNodeCustomPlaybackData(state, node) : null;
    const match = node && !customPlayback ? findChordInCatalog(catalog, node.chordName, node.chordId) : null;
    const chordEntry = match ? catalog.families[match.familyIndex]?.chords[match.chordIndex] : null;
    if (!nodeMuted && chordEntry) {
      const bassNotes = computeBassNotes(chordEntry, bassPreset, 0, stepsPerChord, state.settings.bassVoicing);
      options.reportBassVoicing?.(bassNotes, computeBassNotes(chordEntry, bassPreset, 0, stepsPerChord), track.cursorNodeId);
      playBassNotes(bassNotes, beatMs, {
        velocity: chordAccent,
        accent: chordAccent,
        humanize: true,
        humanizeAmount: humanizeDepth,
      });
    } else if (!nodeMuted && customPlayback && customPlayback.midiNotes.length > 0) {
      const bassNotes = computeBassNotesFromRootMidi(customPlayback.midiNotes[0], bassPreset, 0, stepsPerChord, state.settings.bassVoicing);
      options.reportBassVoicing?.(bassNotes, computeBassNotesFromRootMidi(customPlayback.midiNotes[0], bassPreset, 0, stepsPerChord), track.cursorNodeId);
      playBassNotes(bassNotes, beatMs, {
        velocity: chordAccent,
        accent: chordAccent,
        humanize: true,
        humanizeAmount: humanizeDepth,
      });
    }
  } else {
    // On non-boundary beats, handle beat-aware bass patterns (oom-pah, stride).
    const { bpm, accentStrength, humanizeAmount } = state.settings;
    const beatMs = 60000 / clamp(bpm, 40, 240);
    const beatWithinChord = track.beatWithinChord;
    const node = track.cursorNodeId !== null ? graph.nodes[track.cursorNodeId] : null;
    const nodeMuted = node?.muted === true;
    const bassPreset = node ? effectiveBassPresetForNode(state, node) : "off";
    const customPlayback = node ? resolveNodeCustomPlaybackData(state, node) : null;
    const match = node && !customPlayback ? findChordInCatalog(state.catalog, node.chordName, node.chordId) : null;
    const chordEntry = match ? state.catalog.families[match.familyIndex]?.chords[match.chordIndex] : null;
    if (!nodeMuted && chordEntry) {
      const bassNotes = computeBassNotes(chordEntry, bassPreset, beatWithinChord, stepsPerChord, state.settings.bassVoicing);
      options.reportBassVoicing?.(bassNotes, computeBassNotes(chordEntry, bassPreset, beatWithinChord, stepsPerChord), track.cursorNodeId);
      const beatAccent = computeAccent(beatWithinChord, stepsPerChord, accentStrength);
      const humanizeDepth = clamp(humanizeAmount / 100, 0, 1);
      playBassNotes(bassNotes, beatMs, {
        velocity: beatAccent,
        accent: beatAccent,
        humanize: true,
        humanizeAmount: humanizeDepth,
      });
    } else if (!nodeMuted && customPlayback && customPlayback.midiNotes.length > 0) {
      const bassNotes = computeBassNotesFromRootMidi(customPlayback.midiNotes[0], bassPreset, beatWithinChord, stepsPerChord, state.settings.bassVoicing);
      options.reportBassVoicing?.(bassNotes, computeBassNotesFromRootMidi(customPlayback.midiNotes[0], bassPreset, beatWithinChord, stepsPerChord), track.cursorNodeId);
      const beatAccent = computeAccent(beatWithinChord, stepsPerChord, accentStrength);
      const humanizeDepth = clamp(humanizeAmount / 100, 0, 1);
      playBassNotes(bassNotes, beatMs, {
        velocity: beatAccent,
        accent: beatAccent,
        humanize: true,
        humanizeAmount: humanizeDepth,
      });
    }
  }

  if (track.beatWithinChord + 1 >= track.currentChordSteps) {
    track.beatWithinChord = 0;
  } else {
    track.beatWithinChord += 1;
  }
}
