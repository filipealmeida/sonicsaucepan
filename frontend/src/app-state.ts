import type { ChordCatalog } from "./chord-catalog";

export type GraphNodeType = "chord-selection";

export type CustomChordInputKind = "tones" | "midi";

export type GraphNodeAction = "add-after" | "remove-selected" | "cycle-selection";

export type GraphNodeRenderStyle = {
  edgeStroke: string;
  edgeArrowFill: string;
  returnStroke: string;
  returnArrowFill: string;
  nodeStroke: string;
  headNodeStroke: string;
  nodeTextFill: string;
};

export type GraphNodeTypeConfig = {
  label: string;
  icon: string;
  allowedActions: GraphNodeAction[];
  actionSymbols: {
    add: string;
    remove: string;
  };
  renderStyle: GraphNodeRenderStyle;
};

export type GraphNode = {
  id: number;
  type: GraphNodeType;
  chordName: string;
  chordId?: string;
  beatsPerChordOverride?: number | null;
  muted?: boolean;
  waveformOverride?: WaveformOption | null;
  effectsOverride?: EffectOption | null;
  bassPresetOverride?: BassPresetOption | null;
  customChordEnabled?: boolean;
  customChordInputKind?: CustomChordInputKind;
  customChordRawInput?: string;
  customChordTransposeWithCentralTone?: boolean;
  nextId: number;
};

export type LoopGraph = {
  headId: number;
  headIds?: number[];
  selectedNodeId: number;
  nextNodeId: number;
  nodes: Record<number, GraphNode>;
};

export type GraphHistoryEntry = {
  graph: LoopGraph;
  nodeOffsets: Record<number, { x: number; y: number }>;
  reflowedNodeIds?: number[];
  centralTone?: string;
  bpm?: number;
};

export type SavedLoopRecord = {
  id: string;
  name: string;
  activeStyleId?: string;
  graph: LoopGraph;
  selectedFamilyIndex: number;
  selectedChordIndex: number;
  chordFanVisible: boolean;
  sceneZoom: number;
  scenePan: { x: number; y: number };
  nodeOffsets: Record<number, { x: number; y: number }>;
  settings: {
    centralTone: string;
    bpm: number;
    timeSignature: TimeSignatureOption;
    beatsPerChord: number;
    swing: number;
    humanizeAmount: number;
    accentStrength: number;
    layerWidth: number;
    waveform: WaveformOption;
    effects: EffectOption;
    effectRack: EffectRack;
    equalizer: EqualizerSettings;
    chordPlaybackStyle?: ChordPlaybackStyle;
    bassPreset: BassPresetOption;
    chordVoicing?: VoicingSettings;
    bassVoicing?: VoicingSettings;
    bassEnabled?: boolean;
    metronomeEnabled?: boolean;
    metronomeBeat?: MetronomeBeatOption;
    metronomeSound?: MetronomeSoundOption;
    midiEnabled: boolean;
    midiPortId: string;
    midiChannel: number;
    progressionMidiChannel?: number;
    performMidiChannel?: number;
    drumsMidiChannel?: number;
    bassMidiChannel?: number;
    debugFooterEnabled: boolean;
  };
  updatedAt: string;
};

export type AppState = {
  catalog: ChordCatalog;
  activeStyleId: string;
  selectedFamilyIndex: number;
  selectedChordIndex: number;
  chordFanVisible: boolean;
  showSelectedRomanNumeral: boolean;
  expandedNodeId: number | null;
  graphFullView: boolean;
  graphLoopOnly: boolean;
  nodeTimingModalNodeId: number | null;
  graph: LoopGraph;
  settings: AppSettings;
  savedLoops: SavedLoopRecord[];
  savedLoopDraft: string;
  savedLoopSelectedId: string | null;
  savedLoopsPage: number;
  debugInput: string;
  debugLogs: string[];
  status: string;
  midiConnection: MidiConnection;
  chordPickerMode: "change" | "add-layer";
};

export type WaveformOption = "sine" | "square" | "sawtooth" | "triangle";

export type TimeSignatureOption = "4/4" | "3/4" | "6/8";

export type EffectOption = "none" | "delay" | "chorus";

export type ChordPlaybackStyle = "block" | "arpeggio";

export type EffectRack = {
  chorusEnabled: boolean;
  chorusDepth: number;
  delayEnabled: boolean;
  delayTime: number;
  delayFeedback: number;
  delayMix: number;
};

export type EqualizerSettings = { low: number; mid: number; high: number };

export type BassPresetOption = "off" | "root" | "root-octave" | "root-fifth" | "oom-pah" | "stride";

export type VoicingSettings = {
  mode: "octave" | "note";
  octaves: number;
  pointer: number;
};

export type MetronomeBeatOption = "quarter" | "eighth";

export type MetronomeSoundOption = "click" | "backbeat" | "four-on-floor" | "half-time" | "funk" | "latin";

export type MidiPortOption = {
  id: string;
  name: string;
};

export type MidiConnectionStatus =
  | "off"
  | "permission-pending"
  | "permission-denied"
  | "unavailable"
  | "no-outputs"
  | "disconnected"
  | "connected";

export type MidiConnection = {
  status: MidiConnectionStatus;
  message: string;
};

export type AppSettings = {
  showPanel: boolean;
  showAppMenuPanel: boolean;
  showPerformPanel: boolean;
  showEffectsPanel: boolean;
  showEqualizerPanel: boolean;
  showSavedLoopsPanel: boolean;
  showNodeTimingPanel: boolean;
  debugFooterEnabled: boolean;
  debugFooterCollapsed: boolean;
  alwaysPlayChords: boolean;
  showContextHelp: boolean;
  centralTone: string;
  bpm: number;
  timeSignature: TimeSignatureOption;
  beatsPerChord: number;
  swing: number;
  humanizeAmount: number;
  accentStrength: number;
  layerWidth: number;
  waveform: WaveformOption;
  effects: EffectOption;
  effectRack: EffectRack;
  equalizer: EqualizerSettings;
  chordPlaybackStyle: ChordPlaybackStyle;
  bassPreset: BassPresetOption;
  chordVoicing: VoicingSettings;
  bassVoicing: VoicingSettings;
  bassEnabled: boolean;
  metronomeEnabled: boolean;
  metronomeBeat: MetronomeBeatOption;
  metronomeSound: MetronomeSoundOption;
  midiEnabled: boolean;
  midiPortId: string;
  midiChannel: number;
  progressionMidiChannel: number;
  performMidiChannel: number;
  drumsMidiChannel: number;
  bassMidiChannel: number;
  midiPorts: MidiPortOption[];
};

export type PersistedInteractionState = {
  activeStyleId?: string;
  selectedFamilyIndex?: number;
  selectedChordIndex?: number;
  chordFanVisible?: boolean;
  sceneZoom?: number;
  scenePan?: { x?: number; y?: number };
  nodeOffsets?: Record<string, { x?: number; y?: number }>;
  savedLoopSelectedId?: string | null;
  savedLoopDraft?: string;
  savedLoopsPage?: number;
};
