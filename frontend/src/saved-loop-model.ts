import type { AppState, LoopGraph, SavedLoopRecord } from "./app-state";
import { normalizeGraphHeads } from "./loop-graph";

type LoopScene = {
  sceneZoom: number;
  scenePan: { x: number; y: number };
  nodeOffsets: Record<number, { x: number; y: number }>;
};

export function randomLoopName(): string {
  const adjectives = [
    "agile",
    "bold",
    "brisk",
    "calm",
    "daring",
    "eager",
    "fuzzy",
    "lively",
    "mellow",
    "nimble",
    "plucky",
    "quiet",
    "rapid",
    "steady",
    "vivid",
    "witty",
  ];
  const names = [
    "archimedes",
    "babbage",
    "curie",
    "davinci",
    "einstein",
    "galileo",
    "hopper",
    "lovelace",
    "newton",
    "tesla",
    "turing",
    "noether",
    "fermi",
    "bohr",
    "kepler",
    "franklin",
  ];
  const a = adjectives[Math.floor(Math.random() * adjectives.length)];
  const b = names[Math.floor(Math.random() * names.length)];
  return `${a}_${b}`;
}

function loopNameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

export function findSavedLoopByName(
  loops: SavedLoopRecord[],
  name: string,
  excludedId?: string | null,
): SavedLoopRecord | null {
  const key = loopNameKey(name);
  if (!key) {
    return null;
  }

  return loops.find((loop) => loop.id !== excludedId && loopNameKey(loop.name) === key) ?? null;
}

export function nextGeneratedLoopName(loops: SavedLoopRecord[], excludedId?: string | null): string {
  for (let attempt = 0; attempt < 128; attempt += 1) {
    const candidate = randomLoopName();
    if (!findSavedLoopByName(loops, candidate, excludedId)) {
      return candidate;
    }
  }

  const baseName = randomLoopName();
  for (let suffix = 2; suffix < 10000; suffix += 1) {
    const candidate = `${baseName}_${suffix}`;
    if (!findSavedLoopByName(loops, candidate, excludedId)) {
      return candidate;
    }
  }

  return `${baseName}_${Date.now()}`;
}

export function cloneGraph(graph: LoopGraph): LoopGraph {
  return JSON.parse(JSON.stringify(graph)) as LoopGraph;
}

export function currentLoopStateSignature(state: AppState, { sceneZoom, scenePan, nodeOffsets }: LoopScene): string {
  return JSON.stringify({
    activeStyleId: state.activeStyleId,
    graph: state.graph,
    selectedFamilyIndex: state.selectedFamilyIndex,
    selectedChordIndex: state.selectedChordIndex,
    chordFanVisible: state.chordFanVisible,
    sceneZoom,
    scenePan,
    nodeOffsets,
    settings: {
      centralTone: state.settings.centralTone,
      bpm: state.settings.bpm,
      timeSignature: state.settings.timeSignature,
      beatsPerChord: state.settings.beatsPerChord,
      swing: state.settings.swing,
      humanizeAmount: state.settings.humanizeAmount,
      accentStrength: state.settings.accentStrength,
      layerWidth: state.settings.layerWidth,
      waveform: state.settings.waveform,
      effects: state.settings.effects,
      effectRack: state.settings.effectRack,
      equalizer: state.settings.equalizer,
      chordPlaybackStyle: state.settings.chordPlaybackStyle,
      bassPreset: state.settings.bassPreset,
      chordVoicing: state.settings.chordVoicing,
      bassVoicing: state.settings.bassVoicing,
      bassEnabled: state.settings.bassEnabled,
      metronomeEnabled: state.settings.metronomeEnabled,
      metronomeBeat: state.settings.metronomeBeat,
      metronomeSound: state.settings.metronomeSound,
      midiEnabled: state.settings.midiEnabled,
      midiPortId: state.settings.midiPortId,
      midiChannel: state.settings.midiChannel,
      progressionMidiChannel: state.settings.progressionMidiChannel,
      performMidiChannel: state.settings.performMidiChannel,
      drumsMidiChannel: state.settings.drumsMidiChannel,
      bassMidiChannel: state.settings.bassMidiChannel,
      debugFooterEnabled: state.settings.debugFooterEnabled,
    },
  });
}

export function buildSavedLoopRecord(state: AppState, id: string, name: string, { sceneZoom, scenePan, nodeOffsets }: LoopScene): SavedLoopRecord {
  const offsets: Record<number, { x: number; y: number }> = {};
  for (const [nodeIdText, offset] of Object.entries(nodeOffsets)) {
    const nodeId = Number(nodeIdText);
    if (!Number.isFinite(nodeId)) {
      continue;
    }
    offsets[nodeId] = { x: offset.x, y: offset.y };
  }

  return {
    id,
    name,
    activeStyleId: state.activeStyleId,
    graph: normalizeGraphHeads(cloneGraph(state.graph)),
    selectedFamilyIndex: state.selectedFamilyIndex,
    selectedChordIndex: state.selectedChordIndex,
    chordFanVisible: state.chordFanVisible,
    sceneZoom,
    scenePan: { ...scenePan },
    nodeOffsets: offsets,
    settings: {
      centralTone: state.settings.centralTone,
      bpm: state.settings.bpm,
      timeSignature: state.settings.timeSignature,
      beatsPerChord: state.settings.beatsPerChord,
      swing: state.settings.swing,
      humanizeAmount: state.settings.humanizeAmount,
      accentStrength: state.settings.accentStrength,
      layerWidth: state.settings.layerWidth,
      waveform: state.settings.waveform,
      effects: state.settings.effects,
      effectRack: { ...state.settings.effectRack },
      equalizer: { ...state.settings.equalizer },
      chordPlaybackStyle: state.settings.chordPlaybackStyle,
      bassPreset: state.settings.bassPreset,
      chordVoicing: { ...state.settings.chordVoicing },
      bassVoicing: { ...state.settings.bassVoicing },
      bassEnabled: state.settings.bassEnabled,
      metronomeEnabled: state.settings.metronomeEnabled,
      metronomeBeat: state.settings.metronomeBeat,
      metronomeSound: state.settings.metronomeSound,
      midiEnabled: state.settings.midiEnabled,
      midiPortId: state.settings.midiPortId,
      midiChannel: state.settings.midiChannel,
      progressionMidiChannel: state.settings.progressionMidiChannel,
      performMidiChannel: state.settings.performMidiChannel,
      drumsMidiChannel: state.settings.drumsMidiChannel,
      bassMidiChannel: state.settings.bassMidiChannel,
      debugFooterEnabled: state.settings.debugFooterEnabled,
    },
    updatedAt: new Date().toISOString(),
  };
}
