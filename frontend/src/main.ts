import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { createStore } from "zustand/vanilla";
import catalogJson from "../../assets/chords/chord_strategy_A1.json";
import { NativeMidi } from "./plugins/native-midi";
import { bassPosition, chordDegree, compactPianoVoicing, fullChordShapes, guitarBarre, guitarDiagramStartFret, pianoVoicingRange, pitchClasses, threeNoteSubset, triadShapes, voiceLedPianoVoicing, type GuitarShape } from "./chord-diagrams";
import { edgePath, edgePoint } from "./graph-edges";
import { nodeControls } from "./node-controls";
import "./styles.css";

type ChordEntry = {
  numeral?: string;
  full_name: string;
  intervals?: Array<number | string>;
  root?: string | null;
  tones?: string[];
};

type ChordFamily = {
  name: string;
  chords: ChordEntry[];
};

type ChordCatalog = {
  families: ChordFamily[];
};

type GraphNodeType = "chord-selection";

type CustomChordInputKind = "tones" | "midi";

type GraphNodeAction = "add-after" | "remove-selected" | "cycle-selection";

type GraphNodeRenderStyle = {
  edgeStroke: string;
  edgeArrowFill: string;
  returnStroke: string;
  returnArrowFill: string;
  nodeStroke: string;
  headNodeStroke: string;
  nodeTextFill: string;
};

type GraphNodeTypeConfig = {
  label: string;
  icon: string;
  allowedActions: GraphNodeAction[];
  actionSymbols: {
    add: string;
    remove: string;
  };
  renderStyle: GraphNodeRenderStyle;
};

type GraphNode = {
  id: number;
  type: GraphNodeType;
  chordName: string;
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

type LoopGraph = {
  headId: number;
  headIds?: number[];
  selectedNodeId: number;
  nextNodeId: number;
  nodes: Record<number, GraphNode>;
};

type GraphHistoryEntry = {
  graph: LoopGraph;
  nodeOffsets: Record<number, { x: number; y: number }>;
};

type SavedLoopRecord = {
  id: string;
  name: string;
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
    bassPreset: BassPresetOption;
    bassEnabled?: boolean;
    metronomeEnabled?: boolean;
    metronomeBeat?: MetronomeBeatOption;
    metronomeSound?: MetronomeSoundOption;
    midiEnabled: boolean;
    midiPortId: string;
    midiChannel: number;
    progressionMidiChannel?: number;
    drumsMidiChannel?: number;
    bassMidiChannel?: number;
    debugFooterEnabled: boolean;
  };
  updatedAt: string;
};

type AppState = {
  catalog: ChordCatalog;
  selectedFamilyIndex: number;
  selectedChordIndex: number;
  chordFanVisible: boolean;
  showSelectedRomanNumeral: boolean;
  expandedNodeId: number | null;
  graphFullView: boolean;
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
  chordPickerMode: "change" | "add-layer";
};

type WaveformOption = "sine" | "square" | "sawtooth" | "triangle";

type TimeSignatureOption = "4/4" | "3/4" | "6/8";

type EffectOption = "none" | "delay" | "chorus";

type BassPresetOption = "off" | "root" | "root-octave" | "root-fifth" | "oom-pah" | "stride";

type MetronomeBeatOption = "quarter" | "eighth";

type MetronomeSoundOption = "click" | "backbeat" | "four-on-floor" | "half-time" | "funk" | "latin";

type MidiPortOption = {
  id: string;
  name: string;
};

type AppSettings = {
  showPanel: boolean;
  showPerformPanel: boolean;
  showSavedLoopsPanel: boolean;
  showNodeTimingPanel: boolean;
  debugFooterEnabled: boolean;
  debugFooterCollapsed: boolean;
  alwaysPlayChords: boolean;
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
  bassPreset: BassPresetOption;
  bassEnabled: boolean;
  metronomeEnabled: boolean;
  metronomeBeat: MetronomeBeatOption;
  metronomeSound: MetronomeSoundOption;
  midiEnabled: boolean;
  midiPortId: string;
  midiChannel: number;
  progressionMidiChannel: number;
  drumsMidiChannel: number;
  bassMidiChannel: number;
  midiPorts: MidiPortOption[];
};

type EnvelopeParams = {
  attackSec: number;
  decaySec: number;
  sustainLevel: number;
  releaseSec: number;
};

type StageLayout = {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  chordInner: number;
  chordOuter: number;
  majorInner: number;
  majorOuter: number;
  centerRadius: number;
  familyInner: number;
  familyOuter: number;
  addX: number;
  addY: number;
  removeX: number;
  removeY: number;
  actionRadius: number;
};

type HitZone =
  | { kind: "chord"; index: number; cx: number; cy: number; segment: Segment }
  | { kind: "family"; index: number; cx: number; cy: number; segment: Segment }
  | { kind: "graph-node"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "add"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "remove"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "center"; cx: number; cy: number; radius: number };

type Segment = {
  start: number;
  end: number;
  inner: number;
  outer: number;
};

type SceneGeometry = {
  chordSegments: Segment[];
  familySegments: Segment[];
  familyIndices: number[];
  selectedFamilySegmentIndex: number;
  majorBand: Segment;
};

const STORAGE_KEY = "sonic-saucepan-session-graph-v1";
const SETTINGS_STORAGE_KEY = "sonic-saucepan-settings-v1";
const INTERACTION_STORAGE_KEY = "sonic-saucepan-interaction-v1";
const SAVED_LOOPS_STORAGE_KEY = "sonic-saucepan-saved-loops-v1";
const SAVED_LOOPS_PAGE_SIZE = 8;
const MAX_SEGMENTS = 16;
const CATALOG_TEMPLATE = catalogJson as ChordCatalog;
const CENTRAL_TONES = [
  "A",
  "A#",
  "Bb",
  "B",
  "B#",
  "Cb",
  "C",
  "C#",
  "Db",
  "D",
  "D#",
  "Eb",
  "E",
  "E#",
  "Fb",
  "F",
  "F#",
  "Gb",
  "G",
  "G#",
  "Ab",
] as const;
const WAVEFORMS: WaveformOption[] = ["sine", "triangle", "sawtooth", "square"];
const TIME_SIGNATURES: TimeSignatureOption[] = ["4/4", "3/4", "6/8"];
const EFFECT_OPTIONS: EffectOption[] = ["none", "delay", "chorus"];
const BASS_PRESET_OPTIONS: BassPresetOption[] = ["off", "root", "root-octave", "root-fifth", "oom-pah", "stride"];
const BASS_PRESET_LABELS: Record<BassPresetOption, string> = {
  off: "Off",
  root: "Root",
  "root-octave": "Root + Octave",
  "root-fifth": "Root + Fifth",
  "oom-pah": "Oom-pah",
  stride: "Stride",
};
const MAX_DEBUG_LOGS = 220;
const CHORD_ENVELOPE: EnvelopeParams = {
  attackSec: 0.016,
  decaySec: 0.09,
  sustainLevel: 0.72,
  releaseSec: 0.11,
};
const BASS_ENVELOPE: EnvelopeParams = {
  attackSec: 0.008,
  decaySec: 0.08,
  sustainLevel: 0.64,
  releaseSec: 0.095,
};
const HUMANIZE_ONSET_SEC = 0.004;
const HUMANIZE_DETUNE_CENTS = 3.5;
const CHORD_UNISON_DETUNE_CENTS = 7;

type SynthLayer = {
  waveform: OscillatorType;
  gain: number;
  detuneCents: number;
};

const GRAPH_NODE_TYPE_REGISTRY: Record<GraphNodeType, GraphNodeTypeConfig> = {
  "chord-selection": {
    label: "Chord Selection",
    icon: "C",
    allowedActions: ["add-after", "remove-selected", "cycle-selection"],
    actionSymbols: {
      add: "+",
      remove: "-",
    },
    renderStyle: {
      edgeStroke: "rgba(155, 214, 255, 0.9)",
      edgeArrowFill: "rgba(190, 230, 255, 1)",
      returnStroke: "rgba(255, 210, 126, 0.96)",
      returnArrowFill: "rgba(255, 209, 130, 0.98)",
      nodeStroke: "rgba(106, 165, 255, 0.78)",
      headNodeStroke: "rgba(255, 210, 130, 0.9)",
      nodeTextFill: "rgba(149, 198, 255, 0.95)",
    },
  },
};

type MidiOutputLike = {
  id: string;
  name?: string | null;
  send: (data: number[]) => void;
};

type MidiAccessLike = {
  outputs?: {
    get?: (id: string) => MidiOutputLike | undefined;
    forEach?: (callback: (value: MidiOutputLike) => void) => void;
    values?: () => IterableIterator<MidiOutputLike>;
  };
  onstatechange: ((event: unknown) => void) | null;
};

type MidiRequestOptions = {
  sysex?: boolean;
};

type MidiBackend = "web" | "native";

const WEB_MIDI_UNAVAILABLE_STATUS = "MIDI is unavailable or permission was denied. Check your browser's MIDI support and permissions.";
const NATIVE_MIDI_UNAVAILABLE_STATUS = "Native Android MIDI unavailable on this device.";

function getAppRoot(): HTMLElement {
  const element = document.getElementById("app");
  if (!element) throw new Error("Expected #app container");
  return element;
}
const root = getAppRoot();

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function randomCentered(amount: number): number {
  return (Math.random() * 2 - 1) * amount;
}

function computeAccent(beatWithinChord: number, stepsPerChord: number, strengthPercent: number): number {
  let baseAccent = 1;
  if (beatWithinChord > 0) {
    const midpoint = Math.max(1, Math.floor(stepsPerChord / 2));
    baseAccent = stepsPerChord >= 4 && beatWithinChord === midpoint ? 0.86 : 0.76;
  }
  const strength = clamp(strengthPercent / 100, 0, 1.5);
  return 1 - (1 - baseAccent) * strength;
}

function scheduleAdsrEnvelope(
  gainParam: AudioParam,
  startTime: number,
  noteDurationSec: number,
  peak: number,
  envelope: EnvelopeParams,
): void {
  const duration = Math.max(0.04, noteDurationSec);
  const attackEnd = startTime + Math.min(envelope.attackSec, duration * 0.35);
  const decayEnd = Math.min(attackEnd + envelope.decaySec, startTime + duration * 0.72);
  const sustainValue = Math.max(0.0001, peak * clamp(envelope.sustainLevel, 0, 1));
  const releaseStart = Math.max(decayEnd, startTime + duration - envelope.releaseSec);
  const releaseEnd = startTime + duration;

  gainParam.setValueAtTime(0.0001, startTime);
  gainParam.linearRampToValueAtTime(Math.max(0.0002, peak), attackEnd);
  gainParam.linearRampToValueAtTime(sustainValue, decayEnd);
  gainParam.setValueAtTime(sustainValue, releaseStart);
  gainParam.exponentialRampToValueAtTime(0.0001, releaseEnd);
}

function chordLayersForWaveform(waveform: WaveformOption, chorusDepthCents: number, widthPercent: number): SynthLayer[] {
  const widthScale = clamp(widthPercent / 100, 0, 1.6);
  const base: SynthLayer = { waveform, gain: 0.56, detuneCents: 0 };
  return [
    base,
    { waveform, gain: 0.21, detuneCents: (CHORD_UNISON_DETUNE_CENTS + chorusDepthCents) * widthScale },
    { waveform, gain: 0.21, detuneCents: (-CHORD_UNISON_DETUNE_CENTS - chorusDepthCents) * widthScale },
    { waveform: "triangle", gain: 0.14, detuneCents: 0 },
  ];
}

function wrapIndex(index: number, length: number): number {
  if (length <= 0) {
    return 0;
  }
  const mod = index % length;
  return mod < 0 ? mod + length : mod;
}

function createInitialGraph(initialChord: string): LoopGraph {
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

function createEmptyGraph(nextNodeId = 0): LoopGraph {
  return { headId: -1, headIds: [], selectedNodeId: -1, nextNodeId, nodes: {} };
}

function graphNodeTypeConfig(type: GraphNodeType): GraphNodeTypeConfig {
  return GRAPH_NODE_TYPE_REGISTRY[type];
}

function selectedGraphNode(state: AppState): GraphNode | null {
  return state.graph.nodes[state.graph.selectedNodeId] ?? null;
}

function graphHeadIds(graph: LoopGraph): number[] {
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

function normalizeGraphHeads(graph: LoopGraph): LoopGraph {
  const heads = graphHeadIds(graph);
  return {
    ...graph,
    headId: heads[0] ?? graph.headId,
    headIds: heads,
  };
}

function collectReachableNodeIds(graph: LoopGraph, startId: number, maxSteps = 2048): Set<number> {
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

function setNodeAsGraphHead(graph: LoopGraph, nodeId: number): LoopGraph {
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

function sanitizeLoopGraph(graph: Partial<LoopGraph> | null | undefined): LoopGraph | null {
  if (!graph || !graph.nodes || typeof graph.nodes !== "object") {
    return null;
  }

  const normalizedNodes: Record<number, GraphNode> = {};
  let maxNodeId = -1;

  for (const [nodeIdText, rawNode] of Object.entries(graph.nodes)) {
    const nodeId = Number(nodeIdText);
    if (!Number.isFinite(nodeId)) {
      continue;
    }

    const sourceNode = rawNode as Partial<GraphNode> | undefined;
    const nextId = Number(sourceNode?.nextId);
    normalizedNodes[nodeId] = {
      id: nodeId,
      type: sourceNode?.type === "chord-selection" ? "chord-selection" : "chord-selection",
      chordName:
        typeof sourceNode?.chordName === "string" && sourceNode.chordName.trim().length > 0
          ? sourceNode.chordName
          : "Cmaj7add9",
      beatsPerChordOverride: sourceNode?.beatsPerChordOverride ?? null,
      muted: sourceNode?.muted === true,
      waveformOverride: sourceNode?.waveformOverride ?? null,
      effectsOverride: sourceNode?.effectsOverride ?? null,
      bassPresetOverride: sourceNode?.bassPresetOverride ?? null,
      customChordEnabled: sourceNode?.customChordEnabled === true,
      customChordInputKind: sourceNode?.customChordInputKind === "midi" ? "midi" : "tones",
      customChordRawInput: typeof sourceNode?.customChordRawInput === "string" ? sourceNode.customChordRawInput : "",
      customChordTransposeWithCentralTone: sourceNode?.customChordTransposeWithCentralTone === true,
      nextId: Number.isFinite(nextId) ? nextId : nodeId,
    };
    maxNodeId = Math.max(maxNodeId, nodeId);
  }

  const nodeIds = Object.keys(normalizedNodes).map((value) => Number(value)).filter((value) => Number.isFinite(value));
  if (nodeIds.length === 0) {
    if (Object.keys(graph.nodes).length !== 0) return null;
    const nextNodeId = Number(graph.nextNodeId);
    return createEmptyGraph(Number.isInteger(nextNodeId) && nextNodeId >= 0 ? nextNodeId : 0);
  }

  nodeIds.forEach((nodeId) => {
    const node = normalizedNodes[nodeId];
    if (!node) {
      return;
    }
    if (!normalizedNodes[node.nextId]) {
      node.nextId = node.id;
    }
  });

  const fallbackHead = nodeIds[0];
  const candidateHeadValues = Array.isArray(graph.headIds)
    ? [...graph.headIds, graph.headId]
    : [graph.headId];
  const headIds: number[] = [];
  const seenHeads = new Set<number>();
  candidateHeadValues.forEach((value) => {
    const headId = Number(value);
    if (!Number.isFinite(headId) || seenHeads.has(headId) || !normalizedNodes[headId]) {
      return;
    }
    seenHeads.add(headId);
    headIds.push(headId);
  });
  if (headIds.length === 0) {
    headIds.push(fallbackHead);
  }

  const selectedCandidate = Number(graph.selectedNodeId);
  const selectedNodeId = Number.isFinite(selectedCandidate) && normalizedNodes[selectedCandidate]
    ? selectedCandidate
    : headIds[0];
  const nextNodeCandidate = Number(graph.nextNodeId);
  const nextNodeId = Number.isFinite(nextNodeCandidate)
    ? Math.max(nextNodeCandidate, maxNodeId + 1)
    : maxNodeId + 1;

  return normalizeGraphHeads({
    headId: headIds[0],
    headIds,
    selectedNodeId,
    nextNodeId,
    nodes: normalizedNodes,
  });
}

function graphSequence(graph: LoopGraph, maxSteps = 512): GraphNode[] {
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

function progressionGroups(graph: LoopGraph): GraphNode[][] {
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

function findPredecessor(graph: LoopGraph, nodeId: number): GraphNode | null {
  for (const node of Object.values(graph.nodes)) {
    if (node.nextId === nodeId) {
      return node;
    }
  }
  return null;
}

function addAfterSelected(graph: LoopGraph, chordName: string): LoopGraph {
  const selected = graph.nodes[graph.selectedNodeId];
  if (!selected) {
    return graph;
  }

  const newId = graph.nextNodeId;
  const nextGraph: LoopGraph = {
    ...graph,
    selectedNodeId: newId,
    nextNodeId: newId + 1,
    nodes: {
      ...graph.nodes,
      [selected.id]: { ...selected, nextId: newId },
      [newId]: {
        id: newId,
        type: selected.type,
        chordName,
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

function removeSelected(graph: LoopGraph): LoopGraph {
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

function nextSelected(graph: LoopGraph): LoopGraph {
  const selected = graph.nodes[graph.selectedNodeId];
  if (!selected) {
    return graph;
  }

  return {
    ...graph,
    selectedNodeId: selected.nextId,
  };
}

function normalizeAngle(angle: number): number {
  const twoPi = Math.PI * 2;
  let current = angle % twoPi;
  if (current < 0) {
    current += twoPi;
  }
  return current;
}

function angleInRange(angle: number, start: number, end: number): boolean {
  const a = normalizeAngle(angle);
  const s = normalizeAngle(start);
  const e = normalizeAngle(end);
  if (s <= e) {
    return a >= s && a <= e;
  }
  return a >= s || a <= e;
}

function pointInRingSegment(point: { x: number; y: number }, zone: { cx: number; cy: number; segment: Segment }): boolean {
  const dx = point.x - zone.cx;
  const dy = point.y - zone.cy;
  const radius = Math.hypot(dx, dy);
  if (radius < zone.segment.inner || radius > zone.segment.outer) {
    return false;
  }
  const angle = Math.atan2(dy, dx);
  return angleInRange(angle, zone.segment.start, zone.segment.end);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function chordLabel(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : "I";
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function initialChordName(catalog: ChordCatalog): string {
  return catalog.families[0]?.chords[0]?.full_name ?? "Cmaj7add9";
}

function findChordInCatalog(
  catalog: ChordCatalog,
  chordName: string,
): { familyIndex: number; chordIndex: number } | null {
  const target = chordName.trim().toLowerCase();
  if (!target) {
    return null;
  }

  for (let familyIndex = 0; familyIndex < catalog.families.length; familyIndex += 1) {
    const family = catalog.families[familyIndex];
    for (let chordIndex = 0; chordIndex < family.chords.length; chordIndex += 1) {
      const chord = family.chords[chordIndex];
      if (chord.full_name.trim().toLowerCase() === target) {
        return { familyIndex, chordIndex };
      }
    }
  }

  return null;
}

function loadSavedGraph(): LoopGraph | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<LoopGraph>;
    const sanitizedGraph = sanitizeLoopGraph(parsed);
    if (!sanitizedGraph) {
      return null;
    }
    const normalizedNodes: Record<number, GraphNode> = {};
    for (const [nodeIdText, node] of Object.entries(sanitizedGraph.nodes)) {
      const nodeId = Number(nodeIdText);
      if (!Number.isFinite(nodeId)) {
        continue;
      }
      normalizedNodes[nodeId] = {
        ...node,
        beatsPerChordOverride: normalizeNodeBeatsOverride(node.beatsPerChordOverride),
        muted: node.muted === true,
        waveformOverride: node.waveformOverride == null ? null : normalizeWaveform(node.waveformOverride),
        effectsOverride: node.effectsOverride == null ? null : normalizeEffects(node.effectsOverride),
        bassPresetOverride: node.bassPresetOverride == null ? null : normalizeBassPreset(node.bassPresetOverride),
        customChordEnabled: node.customChordEnabled === true,
        customChordInputKind: node.customChordInputKind === "midi" ? "midi" : "tones",
        customChordRawInput: typeof node.customChordRawInput === "string" ? node.customChordRawInput : "",
        customChordTransposeWithCentralTone: node.customChordTransposeWithCentralTone === true,
      };
    }
    const nextNodeId = Math.max(
      sanitizedGraph.nextNodeId,
      Math.max(...Object.keys(normalizedNodes).map((value) => Number(value))) + 1,
    );
    const normalizedGraph: LoopGraph = {
      ...sanitizedGraph,
      nextNodeId,
      nodes: normalizedNodes,
    };
    return normalizeGraphHeads(normalizedGraph);
  } catch {
    return null;
  }
}

function saveGraph(graph: LoopGraph): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(graph));
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(graph));
  } catch {
    // ignore storage errors
  }
}

type PersistedInteractionState = {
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

function loadInteractionState(): PersistedInteractionState {
  try {
    const raw = localStorage.getItem(INTERACTION_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as PersistedInteractionState;
    return parsed ?? {};
  } catch {
    return {};
  }
}

function loadSavedLoops(): SavedLoopRecord[] {
  try {
    const raw = localStorage.getItem(SAVED_LOOPS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as Partial<SavedLoopRecord>[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    const loops: SavedLoopRecord[] = [];
    parsed.forEach((loop) => {
      if (!loop || typeof loop.id !== "string" || typeof loop.name !== "string") {
        return;
      }
      const graph = sanitizeLoopGraph(loop.graph as Partial<LoopGraph> | undefined);
      if (!graph) {
        return;
      }
      loops.push({
        ...(loop as SavedLoopRecord),
        graph,
      });
    });
    return loops;
  } catch {
    return [];
  }
}

function saveSavedLoops(loops: SavedLoopRecord[]): void {
  try {
    localStorage.setItem(SAVED_LOOPS_STORAGE_KEY, JSON.stringify(loops));
  } catch {
    // ignore storage errors
  }
}

function randomLoopName(): string {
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

function findSavedLoopByName(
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

function nextGeneratedLoopName(loops: SavedLoopRecord[], excludedId?: string | null): string {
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

function cloneGraph(graph: LoopGraph): LoopGraph {
  return JSON.parse(JSON.stringify(graph)) as LoopGraph;
}

function currentLoopStateSignature(state: AppState): string {
  return JSON.stringify({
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
      bassPreset: state.settings.bassPreset,
      bassEnabled: state.settings.bassEnabled,
      metronomeEnabled: state.settings.metronomeEnabled,
      metronomeBeat: state.settings.metronomeBeat,
      metronomeSound: state.settings.metronomeSound,
      midiEnabled: state.settings.midiEnabled,
      midiPortId: state.settings.midiPortId,
      midiChannel: state.settings.midiChannel,
      progressionMidiChannel: state.settings.progressionMidiChannel,
      drumsMidiChannel: state.settings.drumsMidiChannel,
      bassMidiChannel: state.settings.bassMidiChannel,
      debugFooterEnabled: state.settings.debugFooterEnabled,
    },
  });
}

let activeSavedLoopId: string | null = null;
let activeSavedLoopSignature = "";
let restoreSavedLoopNameFocus = false;
let savedLoopNameCursor = 0;

function shouldPromptToSaveCurrent(state: AppState): boolean {
  if (graphSequence(state.graph).length <= 1) {
    return false;
  }
  const signature = currentLoopStateSignature(state);
  return signature !== activeSavedLoopSignature;
}

function defaultSettings(): AppSettings {
  return {
    showPanel: false,
    showPerformPanel: false,
    showSavedLoopsPanel: false,
    showNodeTimingPanel: false,
    debugFooterEnabled: false,
    debugFooterCollapsed: false,
    alwaysPlayChords: true,
    centralTone: "C",
    bpm: 96,
    timeSignature: "4/4",
    beatsPerChord: 4,
    swing: 0,
    humanizeAmount: 34,
    accentStrength: 100,
    layerWidth: 58,
    waveform: "triangle",
    effects: "none",
    bassPreset: "root",
    bassEnabled: true,
    metronomeEnabled: false,
    metronomeBeat: "quarter",
    metronomeSound: "click",
    midiEnabled: false,
    midiPortId: "",
    midiChannel: 1,
    progressionMidiChannel: 1,
    drumsMidiChannel: 10,
    bassMidiChannel: 2,
    midiPorts: [],
  };
}

function normalizeWaveform(value: unknown): WaveformOption {
  return WAVEFORMS.includes(value as WaveformOption) ? (value as WaveformOption) : "triangle";
}

function normalizeTimeSignature(value: unknown): TimeSignatureOption {
  return TIME_SIGNATURES.includes(value as TimeSignatureOption) ? (value as TimeSignatureOption) : "4/4";
}

function normalizeEffects(value: unknown): EffectOption {
  return EFFECT_OPTIONS.includes(value as EffectOption) ? (value as EffectOption) : "none";
}

function normalizeMetronomeSound(value: unknown): MetronomeSoundOption {
  return value === "backbeat" || value === "four-on-floor" || value === "half-time" || value === "funk" || value === "latin"
    ? value
    : "click";
}

function normalizeBassPreset(value: unknown): BassPresetOption {
  return BASS_PRESET_OPTIONS.includes(value as BassPresetOption) ? (value as BassPresetOption) : "root";
}

function normalizeBpm(value: unknown): number {
  return clamp(Number(value) || 96, 40, 240);
}

function normalizeSwing(value: unknown): number {
  return clamp(Number(value) || 0, 0, 75);
}

function normalizeHumanizeAmount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 100) : 34;
}

function normalizeAccentStrength(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 150) : 100;
}

function normalizeLayerWidth(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 100) : 58;
}

const BEATS_PER_CHORD_OPTIONS = [0.125, 0.25, 0.5, 1, 2, 3, 4, 8] as const;

function bpcLabel(v: number): string {
  return v < 1 ? `${v === 0.125 ? "1/8" : v === 0.25 ? "1/4" : "1/2"} beat` : `${v} beat${v === 1 ? "" : "s"}`;
}

function normalizeBeatsPerChord(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 4;
  return [...BEATS_PER_CHORD_OPTIONS].reduce((best, opt) =>
    Math.abs(opt - n) < Math.abs(best - n) ? opt : best
  );
}

function normalizeNodeBeatsOverride(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  return normalizeBeatsPerChord(value);
}

function nodeUsesCustomChord(node: GraphNode): boolean {
  return node.customChordEnabled === true && (node.customChordRawInput ?? "").trim().length > 0;
}

type ParsedNodeCustomChord = {
  kind: CustomChordInputKind;
  midiNotes: number[];
  tonesText: string;
};

type NodeCustomPlaybackData = {
  midiNotes: number[];
  tonesText: string;
  label: string;
};

function centralToneTransposeDelta(centralTone: string): number {
  const targetSemitone = noteToSemitone(normalizeCentralTone(centralTone));
  if (targetSemitone === null) {
    return 0;
  }
  return ((targetSemitone - noteToSemitone("C")!) % 12 + 12) % 12;
}

function parseCustomToneToken(token: string): string | null {
  const match = token.trim().match(/^([A-Ga-g])([#b]?)$/);
  if (!match) {
    return null;
  }
  const [, letter, accidental] = match;
  return `${letter.toUpperCase()}${accidental}`;
}

function parseNodeCustomChord(node: GraphNode, centralTone: string): ParsedNodeCustomChord | null {
  if (!nodeUsesCustomChord(node)) {
    return null;
  }

  const raw = (node.customChordRawInput ?? "").trim();
  if (!raw) {
    return null;
  }

  const parts = raw.split(/[\s,;|]+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    return null;
  }

  const allNumeric = parts.every((part) => /^-?\d+$/.test(part));
  const kind: CustomChordInputKind = allNumeric ? "midi" : "tones";
  const transposeDelta = node.customChordTransposeWithCentralTone === true
    ? centralToneTransposeDelta(centralTone)
    : 0;

  if (kind === "midi") {
    const midiNotes: number[] = [];
    for (const part of parts) {
      const n = Number(part);
      if (!Number.isInteger(n) || n < 0 || n > 127) {
        return null;
      }
      const transposed = clamp(n + transposeDelta, 0, 127);
      midiNotes.push(transposed);
    }
    if (midiNotes.length === 0) {
      return null;
    }
    return {
      kind,
      midiNotes,
      tonesText: midiNotes.join(" "),
    };
  }

  const preferFlats = normalizeCentralTone(centralTone).includes("b");
  const tones: string[] = [];
  for (const part of parts) {
    const token = parseCustomToneToken(part);
    if (!token) {
      return null;
    }
    const transposed = transposeDelta !== 0 ? transposeNoteName(token, transposeDelta, preferFlats) : token;
    tones.push(transposed);
  }
  const midiNotes = tonesToMidi(tones);
  if (midiNotes.length === 0) {
    return null;
  }
  return {
    kind,
    midiNotes,
    tonesText: tones.join(" "),
  };
}

function defaultCustomChordInputFromNode(state: AppState, node: GraphNode): string {
  const match = findChordInCatalog(state.catalog, node.chordName);
  if (!match) {
    return node.chordName;
  }
  const chord = state.catalog.families[match.familyIndex]?.chords[match.chordIndex];
  if (!chord) {
    return node.chordName;
  }
  const tones = chordTonesFromIntervals(chord, state.settings.centralTone);
  if (tones.length > 0) {
    return tones.join(" ");
  }
  return chord.full_name;
}

function resolveNodeCustomPlaybackData(state: AppState, node: GraphNode): NodeCustomPlaybackData | null {
  const parsed = parseNodeCustomChord(node, state.settings.centralTone);
  if (!parsed) {
    return null;
  }
  return {
    midiNotes: parsed.midiNotes,
    tonesText: parsed.tonesText,
    label: `Custom ${parsed.kind === "midi" ? "MIDI" : "tones"}`,
  };
}

function effectiveBeatsPerChordForNode(state: AppState, nodeId: number | null, graph: LoopGraph = state.graph): number {
  if (nodeId === null) {
    return normalizeBeatsPerChord(state.settings.beatsPerChord);
  }
  const node = graph.nodes[nodeId];
  if (!node) {
    return normalizeBeatsPerChord(state.settings.beatsPerChord);
  }
  return normalizeBeatsPerChord(node.beatsPerChordOverride ?? state.settings.beatsPerChord);
}

function effectiveWaveformForNode(state: AppState, node: GraphNode): WaveformOption {
  return node.waveformOverride ?? state.settings.waveform;
}

function effectiveEffectsForNode(state: AppState, node: GraphNode): EffectOption {
  return node.effectsOverride ?? state.settings.effects;
}

function effectiveBassPresetForNode(state: AppState, node: GraphNode): BassPresetOption {
  return state.settings.bassEnabled ? (node.bassPresetOverride ?? state.settings.bassPreset) : "off";
}

function normalizeCentralTone(value: unknown): string {
  const tone = `${value ?? ""}`.trim();
  return CENTRAL_TONES.includes(tone as (typeof CENTRAL_TONES)[number]) ? tone : "C";
}

function noteToSemitone(note: string): number | null {
  const normalized = note.trim();
  const semitones: Record<string, number> = {
    C: 0,
    "B#": 0,
    "C#": 1,
    Db: 1,
    D: 2,
    "D#": 3,
    Eb: 3,
    E: 4,
    Fb: 4,
    F: 5,
    "E#": 5,
    "F#": 6,
    Gb: 6,
    G: 7,
    "G#": 8,
    Ab: 8,
    A: 9,
    "A#": 10,
    Bb: 10,
    B: 11,
    Cb: 11,
  };
  return semitones[normalized] ?? null;
}

function semitoneToNote(semitone: number, preferFlats: boolean): string {
  const sharpNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const flatNames = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const index = ((semitone % 12) + 12) % 12;
  return preferFlats ? flatNames[index] : sharpNames[index];
}

function transposeNoteName(note: string, deltaSemitones: number, preferFlats: boolean): string {
  const source = noteToSemitone(note);
  if (source === null) {
    return note;
  }
  return semitoneToNote(source + deltaSemitones, preferFlats);
}

function transposeChordName(fullName: string, deltaSemitones: number, preferFlats: boolean): string {
  const match = fullName.match(/^([A-G](?:#|b)?)(.*)$/);
  if (!match) {
    return fullName;
  }
  const [, rootToken, suffix] = match;
  const nextRoot = transposeNoteName(rootToken, deltaSemitones, preferFlats);
  return `${nextRoot}${suffix}`;
}

function transposeCatalogForCentralTone(catalog: ChordCatalog, centralTone: string): ChordCatalog {
  const tone = normalizeCentralTone(centralTone);
  const targetSemitone = noteToSemitone(tone);
  if (targetSemitone === null) {
    return catalog;
  }

  const deltaSemitones = ((targetSemitone - noteToSemitone("C")!) % 12 + 12) % 12;
  const preferFlats = tone.includes("b");

  return {
    families: catalog.families.map((family) => ({
      ...family,
      chords: family.chords.map((chord) => {
        if (!chord.numeral) {
          return { ...chord };
        }

        const nextChord: ChordEntry = {
          ...chord,
          full_name: transposeChordName(chord.full_name, deltaSemitones, preferFlats),
        };

        if (typeof chord.root === "string") {
          nextChord.root = transposeNoteName(chord.root, deltaSemitones, preferFlats);
        } else if (chord.root === null) {
          nextChord.root = null;
        }

        return nextChord;
      }),
    })),
  };
}

function buildChordRenameMap(fromCatalog: ChordCatalog, toCatalog: ChordCatalog): Record<string, string> {
  const renameMap: Record<string, string> = {};
  const familyCount = Math.min(fromCatalog.families.length, toCatalog.families.length);

  for (let familyIndex = 0; familyIndex < familyCount; familyIndex += 1) {
    const sourceFamily = fromCatalog.families[familyIndex];
    const targetFamily = toCatalog.families[familyIndex];
    const chordCount = Math.min(sourceFamily.chords.length, targetFamily.chords.length);
    for (let chordIndex = 0; chordIndex < chordCount; chordIndex += 1) {
      const sourceChord = sourceFamily.chords[chordIndex];
      const targetChord = targetFamily.chords[chordIndex];
      if (!sourceChord.numeral) {
        continue;
      }

      const sourceName = sourceChord.full_name.trim();
      const targetName = targetChord.full_name.trim();
      if (!sourceName || !targetName || sourceName === targetName) {
        continue;
      }

      if (!renameMap[sourceName] || renameMap[sourceName] === targetName) {
        renameMap[sourceName] = targetName;
      }
    }
  }

  return renameMap;
}

function applyChordRenameMapToGraph(graph: LoopGraph, renameMap: Record<string, string>): LoopGraph {
  const keys = Object.keys(renameMap);
  if (keys.length === 0) {
    return graph;
  }

  let changed = false;
  const nodes: Record<number, GraphNode> = {};
  for (const [nodeIdText, node] of Object.entries(graph.nodes)) {
    const nextName = renameMap[node.chordName] ?? node.chordName;
    if (nextName !== node.chordName) {
      changed = true;
    }
    nodes[Number(nodeIdText)] = nextName === node.chordName ? node : { ...node, chordName: nextName };
  }

  if (!changed) {
    return graph;
  }

  return {
    ...graph,
    nodes,
  };
}

function loadSettings(): AppSettings {
  const defaults = defaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...defaults,
      debugFooterEnabled: parsed.debugFooterEnabled === true,
      debugFooterCollapsed: parsed.debugFooterCollapsed === true,
      alwaysPlayChords: parsed.alwaysPlayChords !== false,
      centralTone: normalizeCentralTone(parsed.centralTone),
      bpm: normalizeBpm(parsed.bpm),
      timeSignature: normalizeTimeSignature(parsed.timeSignature),
      beatsPerChord: normalizeBeatsPerChord(parsed.beatsPerChord),
      swing: normalizeSwing(parsed.swing),
      humanizeAmount: normalizeHumanizeAmount(parsed.humanizeAmount),
      accentStrength: normalizeAccentStrength(parsed.accentStrength),
      layerWidth: normalizeLayerWidth(parsed.layerWidth),
      waveform: normalizeWaveform(parsed.waveform),
      effects: normalizeEffects(parsed.effects),
      bassPreset: normalizeBassPreset(parsed.bassPreset),
      bassEnabled: parsed.bassEnabled !== false,
      metronomeEnabled: parsed.metronomeEnabled === true,
      metronomeBeat: parsed.metronomeBeat === "eighth" ? "eighth" : "quarter",
      metronomeSound: normalizeMetronomeSound(parsed.metronomeSound),
      midiEnabled: Boolean(parsed.midiEnabled),
      midiPortId: typeof parsed.midiPortId === "string" ? parsed.midiPortId : "",
      midiChannel: clamp(Number(parsed.midiChannel) || 1, 1, 16),
      progressionMidiChannel: clamp(Number(parsed.progressionMidiChannel) || Number(parsed.midiChannel) || 1, 1, 16),
      drumsMidiChannel: clamp(Number(parsed.drumsMidiChannel) || 10, 1, 16),
      bassMidiChannel: clamp(Number(parsed.bassMidiChannel) || 2, 1, 16),
      midiPorts: [],
      showPanel: false,
      showPerformPanel: false,
      showSavedLoopsPanel: false,
      showNodeTimingPanel: false,
    };
  } catch {
    return defaults;
  }
}

function saveSettings(settings: AppSettings): void {
  try {
    const persisted = {
      debugFooterEnabled: settings.debugFooterEnabled,
      debugFooterCollapsed: settings.debugFooterCollapsed,
      alwaysPlayChords: settings.alwaysPlayChords,
      centralTone: settings.centralTone,
      bpm: settings.bpm,
      timeSignature: settings.timeSignature,
      beatsPerChord: settings.beatsPerChord,
      swing: settings.swing,
      humanizeAmount: settings.humanizeAmount,
      accentStrength: settings.accentStrength,
      layerWidth: settings.layerWidth,
      waveform: settings.waveform,
      effects: settings.effects,
      bassPreset: settings.bassPreset,
      bassEnabled: settings.bassEnabled,
      metronomeEnabled: settings.metronomeEnabled,
      metronomeBeat: settings.metronomeBeat,
      metronomeSound: settings.metronomeSound,
      midiEnabled: settings.midiEnabled,
      midiPortId: settings.midiPortId,
      midiChannel: settings.midiChannel,
      progressionMidiChannel: settings.progressionMidiChannel,
      drumsMidiChannel: settings.drumsMidiChannel,
      bassMidiChannel: settings.bassMidiChannel,
    };
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // ignore storage errors
  }
}

function withSelectedNodeChord(graph: LoopGraph, chordName: string): LoopGraph {
  const selected = graph.nodes[graph.selectedNodeId];
  if (!selected) {
    return graph;
  }

  return {
    ...graph,
    nodes: {
      ...graph.nodes,
      [selected.id]: {
        ...selected,
        chordName,
        customChordEnabled: false,
      },
    },
  };
}

function normalizeRootToken(rootText: string): string {
  const trimmed = rootText.trim();
  if (!trimmed) {
    return "C";
  }
  const letter = trimmed[0]?.toUpperCase() ?? "C";
  const accidental = trimmed[1] === "#" || trimmed[1] === "b" ? trimmed[1] : "";
  return `${letter}${accidental}`;
}

function chordTonesFromIntervals(chord: ChordEntry, centralTone: string): string[] {
  if (Array.isArray(chord.tones) && chord.tones.length > 0) {
    return chord.tones;
  }
  const rootTokenRaw = typeof chord.root === "string" && chord.root.trim().length > 0
    ? chord.root
    : (chord.full_name.match(/^([A-Ga-g][#b]?)/)?.[1] ?? centralTone);
  const rootToken = normalizeRootToken(rootTokenRaw);
  const rootSemitone = noteToSemitone(rootToken);
  if (rootSemitone === null) {
    return [];
  }

  const preferFlats = rootToken.includes("b");
  const rawIntervals = Array.isArray(chord.intervals) ? chord.intervals : [];
  const semitoneSteps = rawIntervals
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 1)
    .map((value) => Math.floor(value) - 1);

  if (semitoneSteps.length === 0) {
    return [];
  }

  const unique = [...new Set(semitoneSteps)];
  return unique.map((step) => semitoneToNote(rootSemitone + step, preferFlats));
}

function tonesToMidi(tones: string[]): number[] {
  const result: number[] = [];
  const lastMidiPerSemitone: Record<number, number> = {};
  let prevMidi = -1;
  for (const tone of tones) {
    const semitone = noteToSemitone(normalizeRootToken(tone.trim()));
    if (semitone === null) continue;
    let midi: number;
    if (lastMidiPerSemitone[semitone] !== undefined) {
      // repetition: exactly one octave above its previous occurrence
      midi = lastMidiPerSemitone[semitone] + 12;
    } else {
      midi = 60 + semitone; // anchor at C4
      if (prevMidi >= 0 && midi <= prevMidi) midi += 12;
    }
    lastMidiPerSemitone[semitone] = midi;
    result.push(midi);
    prevMidi = midi;
  }
  return result;
}

function chordToMidi(chord: ChordEntry): number[] {
  if (Array.isArray(chord.tones) && chord.tones.length > 0) {
    return tonesToMidi(chord.tones);
  }

  // When root is an explicit tone and intervals are defined, use them directly.
  // interval 1 = root (0 semitones), interval N = N-1 semitones above root.
  if (typeof chord.root === "string" && chord.root.trim().length > 0 && Array.isArray(chord.intervals) && chord.intervals.length > 0) {
    const rootSemitone = noteToSemitone(normalizeRootToken(chord.root.trim()));
    if (rootSemitone !== null) {
      const steps = chord.intervals
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v) && v >= 1)
        .map((v) => Math.floor(v) - 1);
      const deduped = [...new Set(steps)].sort((a, b) => a - b);
      const rootMidi = 60 + rootSemitone;
      return deduped.map((step) => rootMidi + step);
    }
  }

  const rootToken = chord.root ?? chord.full_name;
  const rootMatch = rootToken.trim().match(/^([A-Ga-g])([#b]?)/);
  if (!rootMatch) {
    return [60, 64, 67];
  }

  const normalizedRoot = normalizeRootToken(`${rootMatch[1]}${rootMatch[2] ?? ""}`);
  const rootLetter = normalizedRoot[0] ?? "C";
  const accidental = normalizedRoot[1] ?? "";
  const rootSemitoneByNote: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };

  const baseSemitone = rootSemitoneByNote[rootLetter] ?? 0;
  const accidentalDelta = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  const normalizedSemitone = ((baseSemitone + accidentalDelta) % 12 + 12) % 12;
  const qualityText = chord.full_name.toLowerCase();

  let intervals = [0, 4, 7];
  if (qualityText.includes("dim")) {
    intervals = [0, 3, 6];
  } else if (qualityText.includes("aug") || qualityText.includes("+")) {
    intervals = [0, 4, 8];
  } else if (qualityText.includes("m") && !qualityText.includes("maj")) {
    intervals = [0, 3, 7];
  }

  if (qualityText.includes("sus2")) {
    intervals[1] = 2;
  } else if (qualityText.includes("sus4")) {
    intervals[1] = 5;
  }

  if (qualityText.includes("maj7")) {
    intervals.push(11);
  } else if (qualityText.includes("7")) {
    intervals.push(10);
  }

  if (qualityText.includes("add9") || qualityText.includes("9")) {
    intervals.push(14);
  }

  const intervalHints = chord.intervals ?? [];
  if (intervalHints.some((hint) => `${hint}`.includes("11"))) {
    intervals.push(17);
  }
  if (intervalHints.some((hint) => `${hint}`.includes("13"))) {
    intervals.push(21);
  }

  const rootMidi = 60 + normalizedSemitone;
  const deduped = [...new Set(intervals)].sort((a, b) => a - b);
  return deduped.map((interval) => rootMidi + interval);
}

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function toBassRegister(midi: number): number {
  // Target range E1–B2 (MIDI 28–47)
  let n = midi;
  while (n > 47) n -= 12;
  while (n < 28) n += 12;
  return n;
}

function computeBassNotes(chord: ChordEntry, preset: BassPresetOption, beatWithinChord: number, stepsPerChord: number): number[] {
  if (preset === "off") return [];
  const chordMidi = chordToMidi(chord);
  if (chordMidi.length === 0) return [];
  return computeBassNotesFromRootMidi(chordMidi[0], preset, beatWithinChord, stepsPerChord);
}

function computeBassNotesFromRootMidi(rootMidiInput: number, preset: BassPresetOption, beatWithinChord: number, stepsPerChord: number): number[] {
  if (preset === "off") return [];
  const root = toBassRegister(rootMidiInput);
  const fifth = root + 7;
  const midBeat = Math.max(1, Math.floor(stepsPerChord / 2));
  switch (preset) {
    case "root": return beatWithinChord === 0 ? [root] : [];
    case "root-octave": return beatWithinChord === 0 ? [root, root + 12] : [];
    case "root-fifth": return beatWithinChord === 0 ? [root, fifth] : [];
    case "oom-pah":
      if (beatWithinChord === 0) return [root];
      if (stepsPerChord >= 2 && beatWithinChord === midBeat) return [fifth];
      return [];
    case "stride":
      return beatWithinChord % 2 === 0 ? [root] : [root + 12];
    default: return [];
  }
}

function playBassNotes(
  midiNotes: number[],
  beatMs: number,
  options?: { velocity?: number; humanize?: boolean; accent?: number; humanizeAmount?: number },
): void {
  if (midiNotes.length === 0) return;
  const sustainMs = Math.max(100, (beatMs * 0.78));
  sendMidiTimedNotes(
    midiNotes.map((note) => clamp(note, 0, 127)),
    store.getState().settings.bassMidiChannel,
    sustainMs,
    clamp(Math.round((options?.velocity ?? 1) * 96), 1, 127),
    "Bass",
  );
  let context: AudioContext;
  try { context = getAudioContext(); } catch { return; }
  if (context.state === "suspended") void context.resume();

  const now = context.currentTime;
  const sustainSec = Math.max(0.07, (beatMs * 0.78) / 1000);
  const velocity = clamp(options?.velocity ?? 1, 0.2, 1.2);
  const accent = clamp(options?.accent ?? 1, 0.6, 1.15);
  const humanize = options?.humanize !== false;
  const humanizeDepth = clamp(options?.humanizeAmount ?? 1, 0, 1);
  const master = context.createGain();
  master.connect(context.destination);
  master.gain.setValueAtTime(clamp(0.9 * velocity * accent, 0.2, 1.15), now);

  midiNotes.forEach((midi, i) => {
    const baseFreq = midiToFrequency(midi);
    const onsetJitter = humanize ? randomCentered(HUMANIZE_ONSET_SEC * 0.75 * humanizeDepth) : 0;
    const startAt = Math.max(now, now + i * 0.004 + onsetJitter);
    const detuneJitter = humanize ? randomCentered(HUMANIZE_DETUNE_CENTS * humanizeDepth) : 0;
    const peak = (0.28 / Math.max(1, midiNotes.length)) * velocity * accent;

    const subOsc = context.createOscillator();
    const subGain = context.createGain();
    subOsc.type = "sine";
    subOsc.frequency.setValueAtTime(baseFreq, startAt);
    subOsc.detune.setValueAtTime(detuneJitter * 0.3, startAt);
    scheduleAdsrEnvelope(subGain.gain, startAt, sustainSec, peak, BASS_ENVELOPE);
    subOsc.connect(subGain);
    subGain.connect(master);

    const bodyOsc = context.createOscillator();
    const bodyGain = context.createGain();
    bodyOsc.type = "triangle";
    bodyOsc.frequency.setValueAtTime(baseFreq, startAt);
    bodyOsc.detune.setValueAtTime(5 + detuneJitter, startAt);
    scheduleAdsrEnvelope(bodyGain.gain, startAt, sustainSec, peak * 0.72, BASS_ENVELOPE);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(master);

    subOsc.start(startAt);
    bodyOsc.start(startAt + 0.0015);
    subOsc.stop(startAt + sustainSec + 0.06);
    bodyOsc.stop(startAt + sustainSec + 0.06);
  });
}

let audioContextRef: AudioContext | null = null;
let midiAccessRef: MidiAccessLike | null = null;
let midiBackendRef: MidiBackend | null = null;
let midiStateListenerBound = false;
let midiPortsListenerHandle: PluginListenerHandle | null = null;

function getAudioContext(): AudioContext {
  if (audioContextRef) {
    return audioContextRef;
  }

  const Ctx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) {
    throw new Error("Web Audio API is not supported in this browser");
  }

  audioContextRef = new Ctx();
  return audioContextRef;
}

function prefersNativeMidiBridge(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

function midiUnavailableStatusMessage(): string {
  return prefersNativeMidiBridge() ? NATIVE_MIDI_UNAVAILABLE_STATUS : WEB_MIDI_UNAVAILABLE_STATUS;
}

function normalizeMidiPortName(name: string | null | undefined, fallbackId: string): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  return trimmed.length > 0 ? trimmed : `MIDI ${fallbackId}`;
}

function collectWebMidiPorts(access: MidiAccessLike): MidiPortOption[] {
  const ports: MidiPortOption[] = [];
  const outputs = access.outputs;
  if (outputs?.forEach) {
    outputs.forEach((output) => {
      ports.push({ id: output.id, name: normalizeMidiPortName(output.name, output.id) });
    });
    return ports;
  }
  if (outputs?.values) {
    for (const output of outputs.values()) {
      ports.push({ id: output.id, name: normalizeMidiPortName(output.name, output.id) });
    }
  }
  return ports;
}

async function collectNativeMidiPorts(): Promise<MidiPortOption[]> {
  const response = await NativeMidi.listOutputs();
  return response.ports.map((port) => ({
    id: port.id,
    name: normalizeMidiPortName(port.name, port.id),
  }));
}

async function bindMidiStateListener(backend: MidiBackend, access?: MidiAccessLike): Promise<void> {
  if (midiStateListenerBound) {
    return;
  }

  if (backend === "native") {
    midiPortsListenerHandle = await NativeMidi.addListener("portsChanged", () => {
      void refreshMidiPorts();
    });
    midiStateListenerBound = true;
    return;
  }

  if (access) {
    access.onstatechange = () => {
      void refreshMidiPorts();
    };
    midiStateListenerBound = true;
  }
}

function resolveConfiguredMidiPortName(settings: AppSettings): string {
  return settings.midiPorts.find((port) => port.id === settings.midiPortId)?.name ?? settings.midiPortId;
}

async function sendMidiData(portId: string, data: number[]): Promise<void> {
  if (midiBackendRef === "native") {
    await NativeMidi.send({ portId, data });
    return;
  }

  const selectedOutput = resolveMidiOutput(portId);
  if (!selectedOutput) {
    throw new Error(`MIDI port not found: ${portId}`);
  }
  selectedOutput.send(data);
}

function resolveMidiOutput(portId: string): MidiOutputLike | null {
  const outputs = midiAccessRef?.outputs;
  if (!outputs) {
    return null;
  }
  if (outputs.get) {
    return outputs.get(portId) ?? null;
  }
  // forEach fallback for environments without .get()
  let found: MidiOutputLike | null = null;
  outputs.forEach?.((output) => {
    if (output.id === portId) {
      found = output;
    }
  });
  if (found) {
    return found;
  }
  if (outputs.values) {
    for (const output of outputs.values()) {
      if (output.id === portId) {
        return output;
      }
    }
  }
  return null;
}

function sendMidiTimedNotes(
  midiNotes: number[],
  channel: number,
  sustainMs: number,
  velocity = 96,
  label = "MIDI",
): void {
  const state = store.getState();
  const settings = state.settings;
  if (!settings.midiEnabled || !settings.midiPortId) {
    return;
  }

  if (!midiBackendRef || (midiBackendRef === "web" && !midiAccessRef)) {
    appendDebugLog("[midi] skipped - no MIDI access (enable MIDI in settings)");
    return;
  }

  if (midiBackendRef === "web" && !resolveMidiOutput(settings.midiPortId)) {
    appendDebugLog(`[midi] port not found: ${settings.midiPortId}`);
    return;
  }

  if (midiNotes.length === 0) {
    return;
  }
  const zeroBasedChannel = clamp(channel, 1, 16) - 1;
  const noteOn = 0x90 + zeroBasedChannel;
  const noteOff = 0x80 + zeroBasedChannel;
  const portName = resolveConfiguredMidiPortName(settings);

  appendDebugLog(`[midi] ch${zeroBasedChannel + 1} ${label} notes=[${midiNotes.join(',')}] port=${portName}`);

  midiNotes.forEach((note) => {
    void sendMidiData(settings.midiPortId, [noteOn, note, clamp(Math.round(velocity), 1, 127)]).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : String(error);
      appendDebugLog(`[midi] send failed: ${detail}`);
    });
  });

  window.setTimeout(() => {
    midiNotes.forEach((note) => {
      void sendMidiData(settings.midiPortId, [noteOff, note, 0]).catch((error: unknown) => {
        const detail = error instanceof Error ? error.message : String(error);
        appendDebugLog(`[midi] send failed: ${detail}`);
      });
    });
  }, Math.max(100, sustainMs - 80));
}

function sendMidiPreview(chord: ChordEntry, sustainMs = 920, midiNotesOverride?: number[], labelOverride?: string): void {
  const settings = store.getState().settings;
  const midiNotes = (midiNotesOverride ?? chordToMidi(chord)).map((note) => clamp(note, 0, 127));
  sendMidiTimedNotes(
    midiNotes,
    settings.progressionMidiChannel,
    sustainMs,
    96,
    labelOverride ?? chord.full_name,
  );
}

function playChordPreview(
  chord: ChordEntry,
  options?: {
    pulseNodeId?: number;
    pulseColorIndex?: number;
    sustainMs?: number;
    velocity?: number;
    humanize?: boolean;
    humanizeAmount?: number;
    layerWidth?: number;
    midiNotesOverride?: number[];
    tonesTextOverride?: string;
    labelOverride?: string;
    familyNameOverride?: string;
    waveformOverride?: WaveformOption;
    effectsOverride?: EffectOption;
  },
): void {
  triggerCenterPulse(options?.pulseNodeId, options?.pulseColorIndex ?? 0);

  const state = store.getState();
  const waveform = options?.waveformOverride ?? state.settings.waveform;
  const effects = options?.effectsOverride ?? state.settings.effects;
  const chordLabel = options?.labelOverride ?? chord.full_name;
  const match = findChordInCatalog(state.catalog, chord.full_name);
  const familyName = options?.familyNameOverride ?? (match ? state.catalog.families[match.familyIndex]?.name ?? "Unknown family" : "Unknown family");
  const tones = chordTonesFromIntervals(chord, state.settings.centralTone);
  const tonesText = options?.tonesTextOverride ?? (tones.length > 0 ? tones.join(" ") : "n/a");
  appendDebugLog(`[audio] ${familyName} | ${chordLabel} | tones: ${tonesText} | wave=${waveform} fx=${effects}`);

  sendMidiPreview(chord, options?.sustainMs, options?.midiNotesOverride, chordLabel);

  let context: AudioContext;
  try {
    context = getAudioContext();
  } catch {
    return;
  }

  if (context.state === "suspended") {
    void context.resume();
  }

  const midiNotes = options?.midiNotesOverride ?? chordToMidi(chord);
  if (midiNotes.length === 0) {
    return;
  }
  const frequencies = midiNotes.map(midiToFrequency);
  const now = context.currentTime;
  // sustain until just before the next chord; default to 1.1s for manual preview
  const sustainSec = options?.sustainMs !== undefined ? options.sustainMs / 1000 : 1.1;
  const velocity = clamp(options?.velocity ?? 1, 0.25, 1.25);
  const humanize = options?.humanize !== false;
  const humanizeDepth = clamp(options?.humanizeAmount ?? 1, 0, 1);
  const layerWidth = clamp(options?.layerWidth ?? 58, 0, 100);
  const master = context.createGain();
  const dryOutput = context.createGain();
  dryOutput.gain.setValueAtTime(1, now);
  master.connect(dryOutput);
  dryOutput.connect(context.destination);

  if (effects === "delay") {
    const delay = context.createDelay();
    const feedback = context.createGain();
    const wet = context.createGain();
    delay.delayTime.setValueAtTime(0.22, now);
    feedback.gain.setValueAtTime(0.32, now);
    wet.gain.setValueAtTime(0.24, now);
    master.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(context.destination);
  }

  master.gain.setValueAtTime(clamp(0.86 * velocity, 0.2, 1.25), now);

  const detuneSpread = effects === "chorus" ? 7 : 0;
  const layers = chordLayersForWaveform(waveform, detuneSpread, layerWidth);

  frequencies.forEach((frequency, index) => {
    const baseStart = now + index * 0.004 + (humanize ? randomCentered(HUMANIZE_ONSET_SEC * humanizeDepth) : 0);
    const startAt = Math.max(now, baseStart);
    const voicePeak = (0.24 / Math.max(1, frequencies.length)) * velocity;
    layers.forEach((layer, layerIndex) => {
      const oscillator = context.createOscillator();
      const voiceGain = context.createGain();
      const detuneJitter = humanize ? randomCentered(HUMANIZE_DETUNE_CENTS * humanizeDepth) : 0;
      oscillator.type = layer.waveform;
      oscillator.frequency.setValueAtTime(frequency, startAt);
      oscillator.detune.setValueAtTime(layer.detuneCents + detuneJitter, startAt);
      scheduleAdsrEnvelope(voiceGain.gain, startAt, sustainSec, voicePeak * layer.gain, CHORD_ENVELOPE);
      oscillator.connect(voiceGain);
      voiceGain.connect(master);
      oscillator.start(startAt + layerIndex * 0.0012);
      oscillator.stop(startAt + sustainSec + 0.06 + layerIndex * 0.0012);
    });
  });
}

async function ensureMidiAccess(): Promise<MidiAccessLike | null> {
  if (prefersNativeMidiBridge()) {
    if (midiBackendRef === "native") {
      return {} as MidiAccessLike;
    }

    try {
      const availability = await NativeMidi.isSupported();
      if (!availability.supported) {
        appendDebugLog("[midi] Native Android MIDI bridge is unavailable");
        return null;
      }
      midiBackendRef = "native";
      appendDebugLog("[midi] Native Android MIDI bridge ready");
      return {} as MidiAccessLike;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      appendDebugLog(`[midi] Native MIDI initialization failed: ${detail}`);
      return null;
    }
  }

  if (midiAccessRef) {
    midiBackendRef = "web";
    return midiAccessRef;
  }

  const nav = navigator as Navigator & {
    requestMIDIAccess?: (options?: MidiRequestOptions) => Promise<MidiAccessLike>;
  };
  if (!nav.requestMIDIAccess) {
    appendDebugLog("[midi] navigator.requestMIDIAccess is unavailable in this browser");
    return null;
  }

  try {
    // Some browsers are picky about options; prefer explicit non-sysex, then fallback.
    try {
      midiAccessRef = await nav.requestMIDIAccess({ sysex: false }) as unknown as MidiAccessLike;
    } catch {
      midiAccessRef = await nav.requestMIDIAccess() as unknown as MidiAccessLike;
    }
    midiBackendRef = "web";
    appendDebugLog("[midi] MIDI access granted");
    return midiAccessRef;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    appendDebugLog(`[midi] MIDI access failed: ${detail}`);
    return null;
  }
}

async function refreshMidiPorts(): Promise<void> {
  const access = await ensureMidiAccess();
  if (!access) {
    const state = store.getState();
    const settings = {
      ...state.settings,
      midiPorts: [],
      midiPortId: "",
    };
    saveSettings(settings);
    store.setState({
      ...state,
      settings,
      status: midiUnavailableStatusMessage(),
    });
    appendDebugLog(`[midi] ${midiUnavailableStatusMessage()}`);
    return;
  }

  const ports = midiBackendRef === "native"
    ? await collectNativeMidiPorts()
    : collectWebMidiPorts(access);

  const state = store.getState();
  const hasSelected = ports.some((port) => port.id === state.settings.midiPortId);
  const settings = {
    ...state.settings,
    midiPorts: ports,
    midiPortId: hasSelected
      ? state.settings.midiPortId
      : (ports[0]?.id ?? ""),
  };
  saveSettings(settings);
  store.setState({
    ...state,
    settings,
  });
  appendDebugLog(`[midi] Refreshed ${ports.length} MIDI output port${ports.length === 1 ? "" : "s"}`);

  if (ports.length === 0) {
    store.setState({
      ...store.getState(),
      status: "No MIDI outputs detected on this device.",
    });
    appendDebugLog("[midi] No MIDI output ports detected");
  }

  if (!midiStateListenerBound) {
    await bindMidiStateListener(midiBackendRef ?? "web", midiBackendRef === "web" ? access : undefined);
  }
}

const initialSettings = loadSettings();
const initialCatalog = transposeCatalogForCentralTone(CATALOG_TEMPLATE, initialSettings.centralTone);
const savedGraph = loadSavedGraph();
const startingGraph = normalizeGraphHeads(savedGraph ?? createEmptyGraph());
const persistedInteraction = loadInteractionState();
const initialSavedLoops = loadSavedLoops();
const initialSelectedNode =
  startingGraph.nodes[startingGraph.selectedNodeId] ??
  startingGraph.nodes[graphHeadIds(startingGraph)[0]];
const initialSelection = initialSelectedNode
  ? findChordInCatalog(initialCatalog, initialSelectedNode.chordName)
  : null;
const initialSelectedFamilyIndex = clamp(
  Number.isFinite(persistedInteraction.selectedFamilyIndex)
    ? Number(persistedInteraction.selectedFamilyIndex)
    : (initialSelection?.familyIndex ?? 0),
  0,
  Math.max(0, initialCatalog.families.length - 1),
);
const initialSelectedChordIndex = clamp(
  Number.isFinite(persistedInteraction.selectedChordIndex)
    ? Number(persistedInteraction.selectedChordIndex)
    : (initialSelection?.chordIndex ?? 0),
  0,
  Math.max(0, (initialCatalog.families[initialSelectedFamilyIndex]?.chords.length ?? 1) - 1),
);
const initialSceneZoom = clamp(Number(persistedInteraction.sceneZoom) || 1, 0.30, 1.85);
const initialScenePan = {
  x: Number(persistedInteraction.scenePan?.x) || 0,
  y: Number(persistedInteraction.scenePan?.y) || 0,
};
const initialNodeOffsets: Record<number, { x: number; y: number }> = {};
for (const [nodeIdText, offset] of Object.entries(persistedInteraction.nodeOffsets ?? {})) {
  const nodeId = Number(nodeIdText);
  if (!Number.isFinite(nodeId)) {
    continue;
  }
  initialNodeOffsets[nodeId] = {
    x: Number(offset?.x) || 0,
    y: Number(offset?.y) || 0,
  };
}
const persistedSavedLoopSelectedId =
  typeof persistedInteraction.savedLoopSelectedId === "string"
  && initialSavedLoops.some((loop) => loop.id === persistedInteraction.savedLoopSelectedId)
    ? persistedInteraction.savedLoopSelectedId
    : null;

const store = createStore<AppState>(() => ({
  catalog: initialCatalog,
  selectedFamilyIndex: initialSelectedFamilyIndex,
  selectedChordIndex: initialSelectedChordIndex,
  chordFanVisible: persistedInteraction.chordFanVisible === true,
  showSelectedRomanNumeral: false,
  expandedNodeId: null,
  graphFullView: false,
  nodeTimingModalNodeId: null,
  graph: startingGraph,
  settings: initialSettings,
  savedLoops: initialSavedLoops,
  savedLoopDraft: typeof persistedInteraction.savedLoopDraft === "string"
    ? persistedInteraction.savedLoopDraft
    : randomLoopName(),
  savedLoopSelectedId: persistedSavedLoopSelectedId,
  savedLoopsPage: clamp(
    Number(persistedInteraction.savedLoopsPage) || 0,
    0,
    Math.max(0, Math.ceil(initialSavedLoops.length / SAVED_LOOPS_PAGE_SIZE) - 1),
  ),
  debugInput: "",
  debugLogs: ["[system] Debug footer initialized"],
  status: initialSelectedNode ? "Ready to play." : "Your loop is empty.",
  chordPickerMode: "change",
}));

function appendDebugLog(message: string): void {
  const state = store.getState();
  const stamp = new Date().toISOString();
  const line = `${stamp} ${message}`;
  const merged = [...state.debugLogs, line];
  const nextLogs = merged.length > MAX_DEBUG_LOGS
    ? merged.slice(merged.length - MAX_DEBUG_LOGS)
    : merged;

  store.setState({
    ...state,
    debugLogs: nextLogs,
  });
}

function debugPanelMidiSummary(state: AppState): string[] {
  const preferredBackend = prefersNativeMidiBridge() ? "native-android" : "web-midi";
  const activeBackend = midiBackendRef ?? "inactive";
  const configuredPort = state.settings.midiPortId
    ? resolveConfiguredMidiPortName(state.settings)
    : "none";
  const portNames = state.settings.midiPorts.length > 0
    ? state.settings.midiPorts.map((port) => port.name).join(", ")
    : "none";
  const audioState = audioContextRef?.state ?? "not-created";

  return [
    `platform=${Capacitor.getPlatform()} native=${Capacitor.isNativePlatform() ? "yes" : "no"}`,
    `midi enabled=${state.settings.midiEnabled ? "yes" : "no"} preferred=${preferredBackend} active=${activeBackend}`,
    `midi channels=progression:${state.settings.progressionMidiChannel}, drums:${state.settings.drumsMidiChannel}, bass:${state.settings.bassMidiChannel} selected-port=${configuredPort}`,
    `midi outputs(${state.settings.midiPorts.length})=${portNames}`,
    `audio-context=${audioState} status=${state.status}`,
  ];
}

function saveInteractionState(): void {
  try {
    const state = store.getState();
    const payload: PersistedInteractionState = {
      selectedFamilyIndex: state.selectedFamilyIndex,
      selectedChordIndex: state.selectedChordIndex,
      chordFanVisible: state.chordFanVisible,
      sceneZoom,
      scenePan,
      nodeOffsets,
      savedLoopSelectedId: state.savedLoopSelectedId,
      savedLoopDraft: state.savedLoopDraft,
      savedLoopsPage: state.savedLoopsPage,
    };
    localStorage.setItem(INTERACTION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function updateSettings(patch: Partial<AppSettings>, status?: string): void {
  const state = store.getState();
  const settings = {
    ...state.settings,
    ...patch,
  };
  settings.centralTone = normalizeCentralTone(settings.centralTone);
  settings.humanizeAmount = normalizeHumanizeAmount(settings.humanizeAmount);
  settings.accentStrength = normalizeAccentStrength(settings.accentStrength);
  settings.layerWidth = normalizeLayerWidth(settings.layerWidth);

  let catalog = state.catalog;
  let graph = state.graph;
  if (settings.centralTone !== state.settings.centralTone) {
    catalog = transposeCatalogForCentralTone(CATALOG_TEMPLATE, settings.centralTone);
    const renameMap = buildChordRenameMap(state.catalog, catalog);
    graph = applyChordRenameMapToGraph(state.graph, renameMap);
    if (graph !== state.graph) {
      saveGraph(graph);
    }
  }

  saveSettings(settings);
  store.setState({
    ...state,
    catalog,
    graph,
    settings,
    status: status ?? state.status,
  });
}

function getSelectedChord(state: AppState): ChordEntry {
  const family = state.catalog.families[state.selectedFamilyIndex];
  return family.chords[state.selectedChordIndex] ?? family.chords[0] ?? { full_name: "Cmaj7add9", numeral: "I" };
}

function buildLayout(width: number, height: number): StageLayout {
  const minAxis = Math.min(width, height);
  const centerX = width * 0.5 + scenePan.x;
  const centerY = height * 0.5 + scenePan.y;
  const scale = sceneZoom;
  const centerRadius = minAxis * 0.14 * scale;
  const ringGap = minAxis * 0.012 * scale;
  const compactPicker = store.getState().expandedNodeId !== null && window.matchMedia("(max-width: 700px)").matches;
  const ringWidth = (compactPicker ? Math.max(minAxis * 0.11, Math.min(44, minAxis * 0.145)) : minAxis * 0.11) * scale;
  const familyInner = Math.max(28 * scale, centerRadius * 0.95) + ringGap;
  const familyOuter = familyInner + ringWidth;
  const chordInner = familyOuter + ringGap;

  return {
    width,
    height,
    centerX,
    centerY,
    chordInner,
    chordOuter: chordInner + ringWidth,
    majorInner: centerRadius + minAxis * 0.045 * scale,
    majorOuter: centerRadius + minAxis * 0.072 * scale,
    centerRadius,
    familyInner,
    familyOuter,
    addX: centerX + centerRadius * 0.48,
    addY: centerY + centerRadius * 0.45,
    removeX: centerX - centerRadius * 0.48,
    removeY: centerY + centerRadius * 0.45,
    actionRadius: Math.max(10, minAxis * 0.02 * scale),
  };
}

function makeSegments(
  count: number,
  startDeg: number,
  endDeg: number,
  inner: number,
  outer: number,
  gapDeg: number,
): Segment[] {
  if (count <= 0) {
    return [];
  }

  const start = (startDeg * Math.PI) / 180;
  const end = (endDeg * Math.PI) / 180;
  const total = end - start;
  const step = total / count;
  const gap = (gapDeg * Math.PI) / 180;

  const segments: Segment[] = [];
  for (let index = 0; index < count; index += 1) {
    const segStart = start + step * index + gap * 0.5;
    const segEnd = start + step * (index + 1) - gap * 0.5;
    segments.push({
      start: segStart,
      end: segEnd,
      inner,
      outer,
    });
  }
  return segments;
}

function buildSceneGeometry(state: AppState, layout: StageLayout): SceneGeometry {
  const expanded = state.expandedNodeId === state.graph.selectedNodeId
    && !!state.graph.nodes[state.expandedNodeId];
  const chordCount = expanded && state.chordFanVisible
    ? clamp(getSelectedChordFamily(state).chords.length, 1, MAX_SEGMENTS)
    : 0;
  const familyIndices = expanded
    ? visibleFamilyIndices(state, Math.min(state.catalog.families.length, MAX_SEGMENTS))
    : [];
  const familyCount = familyIndices.length;

  const familySegments = makeSegments(
    familyCount,
    -90,
    270,
    layout.familyInner,
    layout.familyOuter,
    1.2,
  );

  const selectedFamilySegmentIndex = familyIndices.indexOf(state.selectedFamilyIndex);

  let chordSegments: Segment[] = [];
  if (chordCount > 0 && selectedFamilySegmentIndex >= 0) {
    const selectedFamilySegment = familySegments[selectedFamilySegmentIndex];
    if (selectedFamilySegment) {
      const familyArc = selectedFamilySegment.end - selectedFamilySegment.start;
      const expandedArc = Math.min((240 * Math.PI) / 180, familyArc * 3.5);
      const centerAngle = (selectedFamilySegment.start + selectedFamilySegment.end) * 0.5;
      const expandedStart = centerAngle - expandedArc * 0.5;
      const gap = (2 * Math.PI) / 180;
      const step = expandedArc / chordCount;
      chordSegments = Array.from({ length: chordCount }, (_, index) => ({
        start: expandedStart + step * index + gap * 0.5,
        end: expandedStart + step * (index + 1) - gap * 0.5,
        inner: layout.chordInner,
        outer: layout.chordOuter,
      }));
    }
  }

  if (chordSegments.length === 0 && chordCount > 0) {
    chordSegments = makeSegments(
      chordCount,
      230,
      330,
      layout.chordInner,
      layout.chordOuter,
      2.4,
    );
  }

  return {
    chordSegments,
    familySegments,
    familyIndices,
    selectedFamilySegmentIndex,
    majorBand: {
      start: (224 * Math.PI) / 180,
      end: (316 * Math.PI) / 180,
      inner: layout.majorInner,
      outer: layout.majorOuter,
    },
  };
}

function getSelectedChordFamily(state: AppState): ChordFamily {
  return state.catalog.families[state.selectedFamilyIndex] ?? state.catalog.families[0] ?? { name: "MAJOR", chords: [] };
}

function visibleFamilyIndices(state: AppState, count: number): number[] {
  const length = state.catalog.families.length;
  const safeCount = clamp(count, 1, length);
  const out: number[] = [];
  for (let index = 0; index < safeCount; index += 1) {
    out.push(index);
  }
  return out;
}

class WebGlStage {
  private canvas: HTMLCanvasElement;

  private gl: WebGLRenderingContext;

  private program: WebGLProgram;

  private frame = 0;

  private currentLayout: StageLayout = buildLayout(1, 1);

  private currentGeometry: SceneGeometry = {
    chordSegments: [],
    familySegments: [],
    familyIndices: [],
    selectedFamilySegmentIndex: 0,
    majorBand: { start: 0, end: 0, inner: 0, outer: 0 },
  };

  private chordActive = 0;

  private familyActive = 0;

  private removeDisabled = 1;

  private uniforms: {
    resolution: WebGLUniformLocation;
    time: WebGLUniformLocation;
    center: WebGLUniformLocation;
    centerRadius: WebGLUniformLocation;
    majorBand: WebGLUniformLocation;
    chordCount: WebGLUniformLocation;
    chordSegments: WebGLUniformLocation;
    chordActive: WebGLUniformLocation;
    familyCount: WebGLUniformLocation;
    familySegments: WebGLUniformLocation;
    familyActive: WebGLUniformLocation;
    addCircle: WebGLUniformLocation;
    removeCircle: WebGLUniformLocation;
    removeDisabled: WebGLUniformLocation;
  };

  constructor(canvas: HTMLCanvasElement) {
    const gl =
      (canvas.getContext("webgl2", { antialias: true, alpha: false }) as unknown as WebGLRenderingContext | null) ??
      (canvas.getContext("webgl", { antialias: true, alpha: false }) as WebGLRenderingContext | null);
    if (!gl) {
      throw new Error("WebGL is not supported in this browser");
    }

    this.canvas = canvas;
    this.gl = gl;
    this.program = this.createProgram();

    this.uniforms = {
      resolution: this.getUniform("u_resolution"),
      time: this.getUniform("u_time"),
      center: this.getUniform("u_center"),
      centerRadius: this.getUniform("u_centerRadius"),
      majorBand: this.getUniform("u_majorBand"),
      chordCount: this.getUniform("u_chordCount"),
      chordSegments: this.getUniform("u_chordSegments"),
      chordActive: this.getUniform("u_chordActive"),
      familyCount: this.getUniform("u_familyCount"),
      familySegments: this.getUniform("u_familySegments"),
      familyActive: this.getUniform("u_familyActive"),
      addCircle: this.getUniform("u_addCircle"),
      removeCircle: this.getUniform("u_removeCircle"),
      removeDisabled: this.getUniform("u_removeDisabled"),
    };

    const vertices = new Float32Array([
      -1, -1,
      1, -1,
      -1, 1,
      -1, 1,
      1, -1,
      1, 1,
    ]);

    const vertexBuffer = gl.createBuffer();
    if (!vertexBuffer) {
      throw new Error("Failed to allocate vertex buffer");
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const positionLoc = gl.getAttribLocation(this.program, "a_position");
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);
  }

  private getUniform(name: string): WebGLUniformLocation {
    const location = this.gl.getUniformLocation(this.program, name);
    if (!location) {
      throw new Error(`Missing uniform ${name}`);
    }
    return location;
  }

  private createShader(type: number, source: string): WebGLShader {
    const shader = this.gl.createShader(type);
    if (!shader) {
      throw new Error("Failed to create shader");
    }
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      const info = this.gl.getShaderInfoLog(shader) ?? "";
      this.gl.deleteShader(shader);
      throw new Error(`Shader compilation error: ${info}`);
    }
    return shader;
  }

  private createProgram(): WebGLProgram {
    const vertexSource = `
      attribute vec2 a_position;
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `;

    const fragmentSource = `
      precision mediump float;

      const int MAX_SEGMENTS = ${MAX_SEGMENTS};

      uniform vec2 u_resolution;
      uniform float u_time;
      uniform vec2 u_center;
      uniform float u_centerRadius;
      uniform vec4 u_majorBand;
      uniform int u_chordCount;
      uniform vec4 u_chordSegments[MAX_SEGMENTS];
      uniform int u_chordActive;
      uniform int u_familyCount;
      uniform vec4 u_familySegments[MAX_SEGMENTS];
      uniform int u_familyActive;
      uniform vec3 u_addCircle;
      uniform vec3 u_removeCircle;
      uniform float u_removeDisabled;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float softCircle(vec2 p, vec2 center, float radius, float blur) {
        float d = distance(p, center) - radius;
        return 1.0 - smoothstep(-blur, blur, d);
      }

      bool angleInRange(float a, float s, float e) {
        float twoPi = 6.28318530718;
        float angle = mod(a + twoPi, twoPi);
        float start = mod(s + twoPi, twoPi);
        float end = mod(e + twoPi, twoPi);
        if (start <= end) {
          return angle >= start && angle <= end;
        }
        return angle >= start || angle <= end;
      }

      float ringSegment(vec2 p, vec2 center, vec4 seg) {
        vec2 d = p - center;
        float r = length(d);
        float a = atan(d.y, d.x);
        if (!angleInRange(a, seg.x, seg.y)) {
          return 0.0;
        }

        float radial = max(seg.z - r, r - seg.w);
        float fill = 1.0 - smoothstep(-1.2, 1.8, radial);
        return fill;
      }

      float ringBorder(vec2 p, vec2 center, vec4 seg, float thickness) {
        vec2 d = p - center;
        float r = length(d);
        float a = atan(d.y, d.x);
        if (!angleInRange(a, seg.x, seg.y)) {
          return 0.0;
        }
        float edge = min(abs(r - seg.z), abs(r - seg.w));
        return 1.0 - smoothstep(thickness, thickness + 2.2, edge);
      }

      void main() {
        vec2 uv = gl_FragCoord.xy;

        vec3 bg = vec3(0.04, 0.06, 0.11);
        float vignette = smoothstep(1.22, 0.22, length((uv - u_center) / vec2(u_resolution.x * 0.52, u_resolution.y * 0.65)));
        bg += vec3(0.03, 0.07, 0.16) * vignette;
        bg += vec3(0.04, 0.07, 0.12) * (hash(uv * 0.012 + u_time * 0.03) - 0.5) * 0.09;

        vec3 color = bg;

        float centerGlow = softCircle(uv, u_center, u_centerRadius + 28.0, 95.0);
        color += vec3(0.02, 0.1, 0.21) * centerGlow;

        float core = softCircle(uv, u_center, u_centerRadius, 2.0);
        color = mix(color, vec3(0.03, 0.06, 0.14), core * 0.92);

        float coreBorder = abs(distance(uv, u_center) - u_centerRadius);
        float coreStroke = 1.0 - smoothstep(0.8, 3.0, coreBorder);
        color += vec3(0.28, 0.48, 0.95) * coreStroke;

        float majorFill = ringSegment(uv, u_center, u_majorBand);
        float majorBorder = ringBorder(uv, u_center, u_majorBand, 0.9);
        color = mix(color, vec3(0.23, 0.13, 0.03), majorFill * 0.96);
        color += vec3(1.0, 0.72, 0.22) * majorBorder;

        for (int i = 0; i < MAX_SEGMENTS; i += 1) {
          if (i < u_chordCount) {
            vec4 seg = u_chordSegments[i];
            float fill = ringSegment(uv, u_center, seg);
            float border = ringBorder(uv, u_center, seg, 0.9);
            float active = float(i == u_chordActive);
            vec3 base = mix(vec3(0.03, 0.06, 0.14), vec3(0.07, 0.19, 0.28), active);
            vec3 line = mix(vec3(0.26, 0.43, 0.86), vec3(0.45, 0.87, 1.0), active);
            color = mix(color, base, fill * 0.94);
            color += line * border;
          }

          if (i < u_familyCount) {
            vec4 seg2 = u_familySegments[i];
            float fill2 = ringSegment(uv, u_center, seg2);
            float border2 = ringBorder(uv, u_center, seg2, 0.9);
            float active2 = float(i == u_familyActive);
            vec3 base2 = mix(vec3(0.03, 0.05, 0.12), vec3(0.08, 0.15, 0.26), active2);
            vec3 line2 = mix(vec3(0.24, 0.41, 0.84), vec3(0.53, 0.85, 1.0), active2);
            color = mix(color, base2, fill2 * 0.92);
            color += line2 * border2;
          }
        }

        float addFill = softCircle(uv, u_addCircle.xy, u_addCircle.z, 2.0);
        float addBorder = 1.0 - smoothstep(0.8, 3.0, abs(distance(uv, u_addCircle.xy) - u_addCircle.z));
        color = mix(color, vec3(0.04, 0.08, 0.16), addFill * 0.93);
        color += vec3(0.44, 0.78, 1.0) * addBorder;

        float remFill = softCircle(uv, u_removeCircle.xy, u_removeCircle.z, 2.0);
        float remBorder = 1.0 - smoothstep(0.8, 3.0, abs(distance(uv, u_removeCircle.xy) - u_removeCircle.z));
        vec3 remLine = mix(vec3(0.42, 0.47, 0.72), vec3(0.95, 0.82, 0.52), 1.0 - u_removeDisabled);
        color = mix(color, vec3(0.04, 0.08, 0.16), remFill * 0.93);
        color += remLine * remBorder;

        float spark = hash(uv * 0.032 + vec2(10.3, -6.2));
        color += vec3(0.35, 0.72, 1.0) * smoothstep(0.997, 1.0, spark) * 0.5;

        gl_FragColor = vec4(color, 1.0);
      }
    `;

    const vertexShader = this.createShader(this.gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = this.createShader(this.gl.FRAGMENT_SHADER, fragmentSource);

    const program = this.gl.createProgram();
    if (!program) {
      throw new Error("Failed to create program");
    }

    this.gl.attachShader(program, vertexShader);
    this.gl.attachShader(program, fragmentShader);
    this.gl.linkProgram(program);

    if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) {
      const info = this.gl.getProgramInfoLog(program) ?? "";
      throw new Error(`Program link error: ${info}`);
    }

    this.gl.useProgram(program);
    return program;
  }

  setScene(state: AppState, layout: StageLayout, geometry: SceneGeometry): void {
    this.currentLayout = layout;
    this.currentGeometry = geometry;
    this.chordActive = clamp(state.selectedChordIndex, 0, geometry.chordSegments.length - 1);
    this.familyActive = clamp(state.selectedFamilyIndex, 0, geometry.familySegments.length - 1);
    this.removeDisabled = graphSequence(state.graph).length <= 1 ? 1 : 0;
  }

  private resizeViewport(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(rect.width * dpr));
    const height = Math.max(1, Math.floor(rect.height * dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    this.gl.viewport(0, 0, width, height);
  }

  draw(nowMs: number): void {
    this.frame = nowMs * 0.001;
    this.resizeViewport();

    const gl = this.gl;
    gl.useProgram(this.program);

    const dpr = window.devicePixelRatio || 1;
    const resX = this.currentLayout.width * dpr;
    const resY = this.currentLayout.height * dpr;

    gl.uniform2f(this.uniforms.resolution, resX, resY);
    gl.uniform1f(this.uniforms.time, this.frame);
    gl.uniform2f(this.uniforms.center, this.currentLayout.centerX * dpr, this.currentLayout.centerY * dpr);
    gl.uniform1f(this.uniforms.centerRadius, this.currentLayout.centerRadius * dpr);

    const major = this.currentGeometry.majorBand;
    gl.uniform4f(
      this.uniforms.majorBand,
      major.start,
      major.end,
      major.inner * dpr,
      major.outer * dpr,
    );

    const chordData = new Float32Array(MAX_SEGMENTS * 4);
    for (let index = 0; index < this.currentGeometry.chordSegments.length; index += 1) {
      const seg = this.currentGeometry.chordSegments[index];
      const offset = index * 4;
      chordData[offset] = seg.start;
      chordData[offset + 1] = seg.end;
      chordData[offset + 2] = seg.inner * dpr;
      chordData[offset + 3] = seg.outer * dpr;
    }

    const familyData = new Float32Array(MAX_SEGMENTS * 4);
    for (let index = 0; index < this.currentGeometry.familySegments.length; index += 1) {
      const seg = this.currentGeometry.familySegments[index];
      const offset = index * 4;
      familyData[offset] = seg.start;
      familyData[offset + 1] = seg.end;
      familyData[offset + 2] = seg.inner * dpr;
      familyData[offset + 3] = seg.outer * dpr;
    }

    gl.uniform1i(this.uniforms.chordCount, this.currentGeometry.chordSegments.length);
    gl.uniform4fv(this.uniforms.chordSegments, chordData);
    gl.uniform1i(this.uniforms.chordActive, this.chordActive);

    gl.uniform1i(this.uniforms.familyCount, this.currentGeometry.familySegments.length);
    gl.uniform4fv(this.uniforms.familySegments, familyData);
    gl.uniform1i(this.uniforms.familyActive, this.familyActive);

    gl.uniform3f(
      this.uniforms.addCircle,
      this.currentLayout.addX * dpr,
      this.currentLayout.addY * dpr,
      this.currentLayout.actionRadius * dpr,
    );

    gl.uniform3f(
      this.uniforms.removeCircle,
      this.currentLayout.removeX * dpr,
      this.currentLayout.removeY * dpr,
      this.currentLayout.actionRadius * 0.88 * dpr,
    );

    gl.uniform1f(this.uniforms.removeDisabled, this.removeDisabled);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}

type DiagramView = "piano" | "guitar" | "triads";
type PianoView = "octave" | "compact" | "voice-leading";

const PANEL_STORAGE_KEY = "sonic-saucepan-chord-panels-v1";
let progressionOpen = true;
let chordNotesOpen = false;
let diagramView: DiagramView = "piano";
let pianoView: PianoView = "octave";
let triadInversion = 0;
let triadPosition = "";
let guitarShapeKey = "";
let guitarShapeIndex = 0;
let guitarShapes: GuitarShape[] = [];
try {
  const saved = JSON.parse(localStorage.getItem(PANEL_STORAGE_KEY) ?? "null");
  if (typeof saved?.progressionOpen === "boolean") progressionOpen = saved.progressionOpen;
  if (typeof saved?.chordNotesOpen === "boolean") chordNotesOpen = saved.chordNotesOpen;
} catch (error) {
  console.warn("Could not restore chord panel preferences", error);
}

function saveChordPanelPreferences(): void {
  try {
    localStorage.setItem(PANEL_STORAGE_KEY, JSON.stringify({ progressionOpen, chordNotesOpen }));
  } catch (error) {
    console.warn("Could not save chord panel preferences", error);
  }
}

function diagramNode(state: AppState): GraphNode | null {
  const selected = selectedGraphNode(state);
  if (!selected || !performPlaying) return selected;
  const group = progressionGroups(state.graph).find((nodes) => nodes.some((node) => node.id === selected.id));
  const track = group?.length ? performTracks[group[0].id] : undefined;
  return track?.cursorNodeId != null ? state.graph.nodes[track.cursorNodeId] ?? selected : selected;
}

function diagramNotes(state: AppState, node: GraphNode): { notes: number[]; names: string[]; root: number | null; midi: number[] } {
  const custom = resolveNodeCustomPlaybackData(state, node);
  const match = custom ? null : findChordInCatalog(state.catalog, node.chordName);
  const chord = match ? state.catalog.families[match.familyIndex]?.chords[match.chordIndex] : null;
  const midi = custom?.midiNotes ?? (chord ? chordToMidi(chord) : []);
  const notes = pitchClasses(midi);
  const sourceNames = !custom && chord
    ? chordTonesFromIntervals(chord, state.settings.centralTone)
    : custom?.tonesText.split(/\s+/) ?? [];
  const preferFlats = node.chordName.includes("b") || state.settings.centralTone.includes("b");
  const names = notes.map((note) => sourceNames.find((name) => noteToSemitone(name) === note) ?? semitoneToNote(note, preferFlats));
  const rootName = chord?.root || chord?.full_name.match(/^([A-Ga-g][#b]?)/)?.[1];
  const root = node.customChordEnabled === true || !rootName ? null : noteToSemitone(normalizeRootToken(rootName));
  return { notes, names, root, midi };
}

function precedingDiagramNode(state: AppState, node: GraphNode): GraphNode | null {
  const group = progressionGroups(state.graph).find((nodes) => nodes.some((entry) => entry.id === node.id));
  if (!group || group.length < 2) return null;
  const index = group.findIndex((entry) => entry.id === node.id);
  return group[(index - 1 + group.length) % group.length];
}

function pianoDiagram(notes: number[], names: string[], root: number | null): string {
  const white = [0, 2, 4, 5, 7, 9, 11];
  const black = [{ note: 1, left: 1 }, { note: 3, left: 2 }, { note: 6, left: 4 }, { note: 8, left: 5 }, { note: 10, left: 6 }];
  const label = (note: number) => names[notes.indexOf(note)] ?? semitoneToNote(note, false);
  const isRoot = (note: number) => note === root && notes.includes(note);
  const keyLabel = (note: number) => `${isRoot(note) ? '<small>root</small>' : ""}<span>${escapeHtml(label(note))}</span>`;
  const rootLabel = root !== null && notes.includes(root) ? `; root ${label(root)}` : "";
  return `<div class="piano-diagram" role="img" aria-label="Piano octave: ${escapeAttr(names.join(", ") + rootLabel)}">
    ${white.map((note) => `<div class="piano-white ${notes.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}">${keyLabel(note)}</div>`).join("")}
    ${black.map(({ note, left }) => `<div class="piano-black ${notes.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}" style="left: ${left * 100 / 7}%">${notes.includes(note) ? keyLabel(note) : ""}</div>`).join("")}
  </div>`;
}

function pianoVoicingDiagram(midi: number[], notes: number[], names: string[], root: number | null): string {
  const whiteClasses = [0, 2, 4, 5, 7, 9, 11];
  const isWhite = (note: number) => whiteClasses.includes(note % 12);
  const { first, last } = pianoVoicingRange(midi);
  const white = Array.from({ length: last - first + 1 }, (_, index) => first + index).filter(isWhite);
  const black = Array.from({ length: last - first + 1 }, (_, index) => first + index).filter((note) => !isWhite(note));
  const name = (note: number) => names[notes.indexOf(note % 12)] ?? semitoneToNote(note % 12, false);
  const label = (note: number) => `${name(note)}${Math.floor(note / 12) - 1}`;
  const isRoot = (note: number) => midi.includes(note) && note % 12 === root;
  const showKeyLabels = white.length <= 12;
  const keyLabel = (note: number) => showKeyLabels ? `${isRoot(note) ? '<small>root</small>' : ""}<span>${escapeHtml(midi.includes(note) ? label(note) : name(note))}</span>` : "";
  return `<div class="piano-range-scroll"><div class="piano-diagram" role="img" aria-label="Suggested piano voicing: ${escapeAttr(midi.map(label).join(", "))}">
    ${white.map((note) => `<div class="piano-white ${midi.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}">${keyLabel(note)}</div>`).join("")}
    ${black.map((note) => {
      const left = white.filter((value) => value < note).length * 100 / white.length;
      const transform = note === first ? "translateX(0)" : note === last ? "translateX(-100%)" : "translateX(-50%)";
      return `<div class="piano-black ${midi.includes(note) ? "active" : ""} ${isRoot(note) ? "root" : ""}" style="left:${left}%;width:${Math.min(9, 70 / white.length)}%;transform:${transform}">${midi.includes(note) ? keyLabel(note) : ""}</div>`;
    }).join("")}
  </div></div>${showKeyLabels ? "" : '<p class="diagram-message">Wide voicing; note names are shown below.</p>'}`;
}

function guitarDiagram(shape: GuitarShape, notes: number[], names: string[], showBarre = false): string {
  const tuning = [40, 45, 50, 55, 59, 64];
  const start = guitarDiagramStartFret(shape);
  const barre = showBarre ? guitarBarre(shape) : null;
  const strings = tuning.map((_, index) => {
    const x = 35 + index * 27;
    const fret = shape[index];
    const marker = fret === null ? "×" : fret === 0 ? "○" : "";
    const pitch = fret === null ? 0 : (tuning[index] + fret) % 12;
    const name = names[notes.indexOf(pitch)] ?? semitoneToNote(pitch, false);
    const y = 44 + ((fret ?? 0) - start + 0.5) * 32;
    return `<line x1="${x}" y1="44" x2="${x}" y2="204" class="guitar-string"/>
      <text x="${x}" y="32" class="guitar-marker">${marker}</text>
      ${fret !== null && fret > 0 ? `<circle cx="${x}" cy="${y}" r="10" class="guitar-dot"/><text x="${x}" y="${y + 4}" class="guitar-note">${escapeHtml(name)}</text>` : ""}
      <text x="${x}" y="225" class="guitar-string-label">${["E", "A", "D", "G", "B", "e"][index]}</text>`;
  }).join("");
  const barreDescription = barre ? `; barre at fret ${barre.fret}, strings ${6 - barre.from} to ${6 - barre.to}` : "";
  return `<svg class="guitar-diagram" viewBox="0 0 205 235" role="img" aria-label="Guitar shape, strings 6 to 1: ${shape.map((fret) => fret === null ? "muted" : fret === 0 ? "open" : `fret ${fret}`).join(", ")}${barreDescription}">
    ${Array.from({ length: 6 }, (_, index) => `<line x1="35" y1="${44 + index * 32}" x2="170" y2="${44 + index * 32}" class="guitar-fret ${index === 0 && start === 1 ? "guitar-nut" : ""}"/>`).join("")}
    ${start > 1 ? `<text x="10" y="65" class="guitar-string-label">${start}fr</text>` : ""}
    ${barre ? `<line x1="${35 + barre.from * 27}" x2="${35 + barre.to * 27}" y1="${44 + (barre.fret - start + 0.5) * 32}" y2="${44 + (barre.fret - start + 0.5) * 32}" class="guitar-barre"/>` : ""}${strings}
  </svg>`;
}

function buildChordNotes(state: AppState): string {
  const node = diagramNode(state);
  if (!node) return '<p class="diagram-message">Select a chord to see its notes.</p>';
  const { notes, names, root } = diagramNotes(state, node);
  if (!notes.length) return '<p class="diagram-message">Notes are unavailable for this chord.</p>';
  const noteName = (note: number) => names[notes.indexOf(note)] ?? semitoneToNote(note, false);
  let displayedNotes = notes;
  let displayedNames = names;
  let diagram = "";
  if (diagramView === "piano") {
    const previous = precedingDiagramNode(state, node);
    const previousNotes = previous ? diagramNotes(state, previous).midi : [];
    const voicing = pianoView === "voice-leading" && previousNotes.length
      ? voiceLedPianoVoicing(notes, previousNotes)
      : compactPianoVoicing(notes, root);
    if (pianoView !== "octave") {
      displayedNotes = voicing.map((note) => note % 12);
      displayedNames = voicing.map((note) => `${noteName(note % 12)}${Math.floor(note / 12) - 1}`);
    }
    const description = pianoView === "compact"
      ? "Suggested close-position voicing; playback is unchanged."
      : previous && previousNotes.length
        ? `Suggested voice leading from ${effectiveNodeChordLabel(state, previous)}; playback is unchanged.`
        : "No preceding chord available; showing a compact voicing. Playback is unchanged.";
    diagram = `<div class="piano-view-controls" role="group" aria-label="Piano view">
      ${(["octave", "compact", "voice-leading"] as const).map((view) => `<button type="button" data-piano-view="${view}" data-focus-key="piano-${view}" aria-pressed="${pianoView === view}">${view === "octave" ? "Octave" : view === "compact" ? "Compact" : "Voice leading"}</button>`).join("")}
      </div>${pianoView === "octave"
        ? pianoDiagram(notes, names, root)
        : `${pianoVoicingDiagram(voicing, notes, names, root)}<p class="diagram-message">${escapeHtml(description)}</p>`}`;
  } else if (diagramView === "guitar") {
    const key = `${node.id}:${notes.join(",")}`;
    if (guitarShapeKey !== key) {
      guitarShapeKey = key;
      guitarShapeIndex = 0;
      guitarShapes = fullChordShapes(notes);
    }
    const shape = guitarShapes[guitarShapeIndex];
    const barre = shape ? guitarBarre(shape) : null;
    diagram = shape ? `${guitarDiagram(shape, notes, names, true)}
      <div class="guitar-position-controls" role="group" aria-label="Guitar positions"><button type="button" data-guitar-prev data-focus-key="guitar-prev" aria-label="Previous guitar position" ${guitarShapes.length <= 1 ? "disabled" : ""}>Previous</button><span role="status">Position ${guitarShapeIndex + 1} of ${guitarShapes.length}</span><button type="button" data-guitar-next data-focus-key="guitar-next" aria-label="Next guitar position" ${guitarShapes.length <= 1 ? "disabled" : ""}>Next</button></div>
      ${barre ? `<p class="diagram-message">Barre fret ${barre.fret}, strings ${6 - barre.from}–${6 - barre.to}.</p>` : ""}
      <p class="diagram-message">Playable shape in standard tuning; voicing may differ from playback.</p>` : '<p class="diagram-message">No playable full chord shape found in standard tuning.</p>';
  } else {
    const subset = threeNoteSubset(notes);
    if (subset.length < 3) {
      diagram = '<p class="diagram-message">At least three distinct notes are needed for a three-note shape.</p>';
    } else {
      const shapes = triadShapes(subset, triadInversion);
      const positions = [...new Set(shapes.map((shape) => {
        const position = bassPosition(shape);
        return `${position.string}:${position.fret}`;
      }))].sort((a, b) => {
        const [as, af] = a.split(":").map(Number);
        const [bs, bf] = b.split(":").map(Number);
        return af - bf || bs - as;
      });
      const defaultPosition = positions[0] ?? "";
      positions.sort((a, b) => {
        const [as, af] = a.split(":").map(Number);
        const [bs, bf] = b.split(":").map(Number);
        return bs - as || af - bf;
      });
      if (!positions.includes(triadPosition)) triadPosition = defaultPosition;
      const shape = shapes.find((entry) => {
        const position = bassPosition(entry);
        return `${position.string}:${position.fret}` === triadPosition;
      });
      const omitted = notes.filter((note) => !subset.includes(note));
      const ordered = [...subset.slice(triadInversion), ...subset.slice(0, triadInversion)];
      const conventional = [3, 4].includes((subset[1] - subset[0] + 12) % 12) && [6, 7, 8].includes((subset[2] - subset[0] + 12) % 12);
      diagram = `<div class="diagram-controls">
        <div><span class="diagram-control-label">Inversion</span><div class="diagram-button-group" role="group" aria-label="Inversion">${[0, 1, 2].map((index) => `<button type="button" data-diagram-inversion="${index}" data-focus-key="diagram-inversion-${index}" aria-pressed="${index === triadInversion}">${["Root", "1st", "2nd"][index]} · ${escapeHtml(noteName(subset[index]))}</button>`).join("")}</div></div>
        <div><span class="diagram-control-label">Lowest note position · string / fret</span><div class="diagram-button-group" role="group" aria-label="Lowest note position">${positions.length ? positions.map((position) => {
          const [string, fret] = position.split(":");
          const fretLabel = fret === "0" ? "open" : `fret ${fret}`;
          return `<button type="button" data-diagram-position="${position}" data-focus-key="diagram-position-${position}" aria-label="String ${string} · ${fretLabel}" aria-pressed="${position === triadPosition}">${string} · ${fretLabel}</button>`;
        }).join("") : '<span class="diagram-message">No playable positions</span>'}</div></div>
      </div>
      ${shape ? guitarDiagram(shape, notes, names) : '<p class="diagram-message">No playable adjacent-string shape found for this inversion.</p>'}
      <p class="diagram-message">${conventional ? "Triad" : "Three-note subset"}: ${escapeHtml(ordered.map(noteName).join(" – "))}${omitted.length ? ` · Omitted: ${escapeHtml(omitted.map(noteName).join(" – "))}` : ""}. Standard tuning; voicing may differ from playback.</p>`;
    }
  }
  return `<div class="diagram-tabs" role="group" aria-label="Chord diagram view">
    ${(["piano", "guitar", "triads"] as const).map((view) => `<button type="button" data-diagram-view="${view}" data-focus-key="diagram-${view}" aria-pressed="${diagramView === view}">${view === "piano" ? "Piano" : view === "guitar" ? "Guitar" : "Triads"}</button>`).join("")}
    </div>${diagram}${diagramView !== "triads" && root !== null
      ? `<div class="chord-note-list chord-note-degrees" aria-label="Chord notes and degrees">${displayedNotes.map((note, index) => `<span><strong>${escapeHtml(displayedNames[index])}</strong><small>${escapeHtml(chordDegree(note, root, node.chordName))}</small></span>`).join("")}</div>`
      : `<p class="chord-note-list">${escapeHtml(displayedNames.join(" – "))}</p>${diagramView !== "triads" && node.customChordEnabled ? '<p class="diagram-message">Root and degrees are not assigned to custom chords.</p>' : ""}`}`;
}

function updateChordNotes(): void {
  const state = store.getState();
  const node = diagramNode(state);
  const panel = root.querySelector<HTMLElement>("[data-chord-notes-body]");
  const summary = root.querySelector<HTMLElement>("[data-chord-notes-summary]");
  const key = `${performPlaying}-${node?.id ?? "none"}`;
  if (summary) summary.textContent = node ? `${performPlaying ? "Playing" : "Selected"} · ${effectiveNodeChordLabel(state, node)}${node.muted ? " · muted" : ""}` : "No chord selected";
  if (!panel || panel.dataset.chordKey === key) return;
  const focusKey = document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)
    ? document.activeElement.dataset.focusKey
    : undefined;
  panel.dataset.chordKey = key;
  panel.innerHTML = buildChordNotes(state);
  bindChordNotes(panel);
  if (focusKey) {
    const target = panel.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)
      ?? panel.querySelector<HTMLElement>("[data-diagram-position][aria-pressed='true']")
      ?? panel.querySelector<HTMLElement>("[data-diagram-inversion][aria-pressed='true']")
      ?? panel.querySelector<HTMLElement>("[data-diagram-view][aria-pressed='true']");
    target?.focus({ preventScroll: true });
  }
}

function bindChordNotes(panel: HTMLElement): void {
  const refresh = (focusKey: string) => {
    panel.innerHTML = buildChordNotes(store.getState());
    bindChordNotes(panel);
    panel.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)?.focus({ preventScroll: true });
  };
  panel.querySelectorAll<HTMLButtonElement>("[data-diagram-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const view = button.dataset.diagramView;
      if (view !== "piano" && view !== "guitar" && view !== "triads") return;
      diagramView = view;
      refresh(`diagram-${view}`);
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-piano-view]").forEach((button) => {
      button.addEventListener("click", () => {
        const view = button.dataset.pianoView;
        if (view !== "octave" && view !== "compact" && view !== "voice-leading") return;
        pianoView = view;
        refresh(`piano-${view}`);
      });
    });
  });
  panel.querySelectorAll<HTMLButtonElement>("[data-diagram-inversion]").forEach((button) => {
    button.addEventListener("click", () => {
      triadInversion = Number(button.dataset.diagramInversion);
      triadPosition = "";
      refresh(`diagram-inversion-${triadInversion}`);
    });
  });
  panel.querySelectorAll<HTMLButtonElement>("[data-diagram-position]").forEach((button) => {
    button.addEventListener("click", () => {
      triadPosition = button.dataset.diagramPosition ?? "";
      refresh(`diagram-position-${triadPosition}`);
    });
  });
  panel.querySelector<HTMLButtonElement>("[data-guitar-next]")?.addEventListener("click", () => {
    guitarShapeIndex = (guitarShapeIndex + 1) % guitarShapes.length;
    refresh("guitar-next");
  });
  panel.querySelector<HTMLButtonElement>("[data-guitar-prev]")?.addEventListener("click", () => {
    guitarShapeIndex = (guitarShapeIndex - 1 + guitarShapes.length) % guitarShapes.length;
    refresh("guitar-prev");
  });
}

function overlay(rootEl: HTMLElement, state: AppState, layout: StageLayout, geometry: SceneGeometry): void {
  const activeNodeTimingInput = document.activeElement instanceof HTMLInputElement && document.activeElement.matches("input[data-node-timing-input='custom-chord']")
    ? document.activeElement
    : null;
  if (activeNodeTimingInput) {
    restoreNodeTimingChordInputFocus = true;
    nodeTimingChordInputCursor = activeNodeTimingInput.selectionStart ?? activeNodeTimingInput.value.length;
    nodeTimingChordInputSelectionEnd = activeNodeTimingInput.selectionEnd ?? nodeTimingChordInputCursor;
    nodeTimingChordInputSelectionDirection = activeNodeTimingInput.selectionDirection ?? "none";
  }

  const activeDebugInput = document.activeElement instanceof HTMLInputElement && document.activeElement.matches("input[data-debug-input]")
    ? document.activeElement
    : null;
  if (activeDebugInput) {
    debugFooterDraft = activeDebugInput.value;
    restoreDebugInputFocus = true;
  }

  const family = getSelectedChordFamily(state);
  const selectedNode = selectedGraphNode(state);
  const sequence = graphSequence(state.graph);
  const groups = progressionGroups(state.graph);
  const selectedLabel = selectedNode ? effectiveNodeChordLabel(state, selectedNode) : "chord";
  const isAdding = state.chordPickerMode === "add-layer";
  const firstChordName = initialChordName(state.catalog);
  const progressionName = state.savedLoopDraft.trim() || "untitled_loop";
  const status = escapeHtml(state.status);
  const initialIds = new Set(graphHeadIds(state.graph));
  const midiPort = state.settings.midiPorts.find((port) => port.id === state.settings.midiPortId);
  const midiReady = state.settings.midiEnabled && midiBackendRef !== null && !!midiPort;
  const midiLabel = midiReady ? midiPort.name : state.settings.midiEnabled ? "Reconnect MIDI" : "Connect MIDI";

  rootEl.innerHTML = `
    <div class="stage-shell ${state.graphFullView ? "graph-full-view" : ""} ${state.expandedNodeId !== null ? "picker-expanded" : ""}">
      <header class="app-header">
        <div class="brand"><span class="brand-mark" aria-hidden="true">✳</span><div><span class="brand-name">sonic saucepan</span><span class="brand-subtitle">your little loop lab</span></div></div>
        <div class="header-actions">
          <button class="header-button midi-button ${midiReady ? "connected" : ""}" data-action="settings" data-focus-key="midi" type="button" aria-label="${escapeAttr(midiLabel)}" title="${escapeAttr(midiLabel)}"><span class="midi-dot"></span><span class="midi-label-full">${escapeHtml(midiLabel)}</span><span class="midi-label-short" aria-hidden="true">MIDI</span></button>
          <button class="header-button" data-action="saved-loops" data-focus-key="saved" type="button">Loops</button>
        </div>
      </header>
      <main class="workspace">
        <section class="graph-panel" aria-label="Chord graph">
          <div class="graph-heading">
            <div><span class="eyebrow">YOUR LOOP</span><h1>${escapeHtml(progressionName.replaceAll("_", " "))}</h1></div>
            <button class="key-pill" data-action="settings" data-focus-key="key" type="button" aria-label="Change central tone, currently ${escapeAttr(state.settings.centralTone)}"><span class="key-pill-label">Central tone</span><strong>${escapeHtml(state.settings.centralTone)}</strong><span class="key-pill-arrow" aria-hidden="true"></span></button>
          </div>
          <div class="graph-canvas-wrap">
            <canvas class="webgl-stage" aria-label="Chord graph. Select a node and use the graph controls to copy or remove it."></canvas>
            <div class="overlay" aria-hidden="true"></div>
            ${sequence.length === 0 ? `<div class="canvas-empty-state"><span>Start your loop</span><button class="canvas-empty-add" data-action="start-loop" data-focus-key="empty-add" type="button">+ Add ${escapeHtml(firstChordName)}</button>${state.graphFullView ? "" : "<small>Or choose another chord in the progression</small>"}</div>` : `<div class="canvas-hint">${state.expandedNodeId !== null ? "Choose a group, then a chord <span>·</span> Tap node to close" : "+ copies a chord <span>·</span> × removes it <span>·</span> Tap a node to explore"}</div>`}
            ${state.graphFullView ? `<span class="sr-only" role="status">${status}</span>` : ""}
            <div class="canvas-tools" role="group" aria-label="Graph view controls">
              <button data-action="recenter" data-focus-key="recenter" type="button" aria-label="Fit loop" title="Fit loop">${graphIcon("fit")}</button>
              <button data-action="full-view" data-focus-key="full-view" type="button" aria-pressed="${state.graphFullView}" aria-label="${state.graphFullView ? "Exit full view" : "Full view"}" title="${state.graphFullView ? "Exit full view" : "Full view"}">${graphIcon(state.graphFullView ? "collapse" : "expand")}</button>
              <button data-action="undo" data-focus-key="graph-undo" type="button" aria-label="Undo graph edit" title="Undo graph edit" ${undoGraphHistory.length === 0 ? "disabled" : ""}>${graphIcon("undo")}</button>
              <button data-action="redo" data-focus-key="graph-redo" type="button" aria-label="Redo graph edit" title="Redo graph edit" ${redoGraphHistory.length === 0 ? "disabled" : ""}>${graphIcon("redo")}</button>
              ${state.graphFullView ? `<button data-action="perform-options" data-focus-key="graph-sound" type="button" aria-label="Sound" title="Sound">${graphIcon("sound")}</button>` : ""}
              <button data-action="${sequence.length === 0 ? "start-loop" : "add"}" data-focus-key="graph-add" type="button" aria-label="${sequence.length === 0 ? `Add ${escapeAttr(firstChordName)}` : `Copy ${escapeAttr(selectedLabel)} after itself`}" title="${sequence.length === 0 ? `Add ${escapeAttr(firstChordName)}` : `Copy ${escapeAttr(selectedLabel)} after itself`}">${graphIcon("add")}</button>
              <button data-action="remove" data-focus-key="graph-remove" type="button" aria-label="Remove selected chord" title="Remove selected chord" ${sequence.length === 0 ? "disabled" : ""}>${graphIcon("remove")}</button>
            </div>
          </div>
        </section>
        <section class="composer-panel" aria-label="Loop editor">
          <div class="collapsible-heading">
            <button class="section-toggle" data-panel-toggle="progression" data-focus-key="toggle-progression" type="button" aria-expanded="${progressionOpen}" aria-controls="progression-content"><span><span class="eyebrow">THE PROGRESSION · ${sequence.length} CHORD${sequence.length === 1 ? "" : "S"}</span><small>${selectedNode ? `${escapeHtml(selectedLabel)} selected` : "Empty workspace"}</small></span><span aria-hidden="true">${progressionOpen ? "−" : "+"}</span></button>
          </div>
          <div id="progression-content" class="progression-content" ${progressionOpen ? "" : "hidden"}>
          <div class="progression-groups">
          ${groups.map((group, groupIndex) => `<div class="progression-group">${groups.length > 1 ? `<span class="loop-group-label">Loop ${groupIndex + 1} · plays in parallel</span>` : ""}<div class="steps-scroll" aria-label="Loop ${groupIndex + 1} chord steps">
            ${group.map((node, index) => `<button class="step-chip ${node.id === state.graph.selectedNodeId ? "selected" : ""} ${Object.values(performTracks).some((track) => track.cursorNodeId === node.id) ? "is-playing" : ""}" data-node-id="${node.id}" data-focus-key="node-${node.id}" aria-pressed="${node.id === state.graph.selectedNodeId}" type="button"><span class="step-number">${initialIds.has(node.id) ? "↻ " : ""}${index + 1}</span><span class="playing-indicator" role="img" aria-label="Playing"></span><strong>${escapeHtml(effectiveNodeChordLabel(state, node))}</strong>${node.muted ? '<span class="step-muted">muted</span>' : ""}</button>`).join("")}
          </div></div>`).join("")}
          </div>
          <div class="picker-heading">
            <div class="picker-choice-row"><span>${isAdding ? "First chord of new loop" : !selectedNode ? "Choose your first chord" : "Choose a chord"}</span>${isAdding ? '<button class="picker-cancel" data-action="cancel-add" data-focus-key="cancel-add" type="button">Cancel</button>' : ""}<label class="family-picker"><span class="sr-only">Chord family</span><select data-action="family" data-focus-key="family">${state.catalog.families.map((entry, index) => `<option value="${index}" ${index === state.selectedFamilyIndex ? "selected" : ""}>${escapeHtml(entry.name)}</option>`).join("")}</select></label></div>
          </div>
          <div class="chords-scroll" aria-label="Choose a chord">
            ${family.chords.map((chord, index) => `<button class="chord-chip ${!isAdding && selectedNode?.customChordEnabled !== true && selectedNode?.chordName === chord.full_name ? "selected" : ""}" data-chord-index="${index}" data-focus-key="chord-${index}" aria-pressed="${!isAdding && selectedNode?.customChordEnabled !== true && selectedNode?.chordName === chord.full_name}" type="button"><strong>${escapeHtml(chord.full_name)}</strong><span>${escapeHtml(chord.numeral ?? "chord")}</span></button>`).join("")}
          </div>
          <div class="editor-actions">
            <button data-action="edit-node" data-focus-key="edit-node" type="button" aria-label="Edit selected chord" ${!selectedNode ? "disabled" : ""}>Chord details</button>
            <button data-action="remove" data-focus-key="remove" type="button" ${!selectedNode ? "disabled" : ""}>Remove</button>
            <details class="loop-actions"><summary>Loop actions</summary><div class="loop-actions-menu"><button data-action="add-initial" data-focus-key="add-initial" type="button" ${!selectedNode ? "disabled" : ""}>Add parallel loop</button><button data-action="clear-workspace" type="button" ${!selectedNode ? "disabled" : ""}>Clear workspace</button></div></details>
          </div>
          </div>
          <section class="chord-notes-section" aria-label="Chord notes">
            <button class="section-toggle" data-panel-toggle="notes" data-focus-key="toggle-notes" type="button" aria-expanded="${chordNotesOpen}" aria-controls="chord-notes-content"><span><span class="eyebrow">CHORD NOTES</span><small data-chord-notes-summary></small></span><span aria-hidden="true">${chordNotesOpen ? "−" : "+"}</span></button>
            <div id="chord-notes-content" ${chordNotesOpen ? "" : "hidden"}><div data-chord-notes-body></div></div>
          </section>
        </section>
      </main>
      ${buildDebugFooter(state)}
      <footer class="transport" aria-label="Playback controls">
        <button class="transport-play perform ${performPlaying ? "playing" : "paused"}" data-action="perform" data-focus-key="play" type="button" aria-label="${performPlaying ? "Pause loop" : "Play loop"}" ${sequence.length === 0 ? "disabled" : ""}><span aria-hidden="true">${performPlaying ? "Ⅱ" : "▶"}</span></button>
        <div class="transport-copy"><strong>${performPlaying ? "Playing loop" : sequence.length === 0 ? "Add a chord to play" : "Ready to play"}</strong><span>${state.settings.bpm} BPM <span class="transport-separator">·</span> ${state.settings.timeSignature} time</span></div>
        ${state.settings.debugFooterEnabled ? "" : '<button class="debug-enable-button" data-debug-action="enable" type="button" aria-label="Enable debug console">Debug</button>'}
        <button class="sound-button" data-action="perform-options" data-focus-key="sound" type="button"><span aria-hidden="true">☷</span> Sound <span class="sound-arrow" aria-hidden="true">↗</span></button>
      </footer>
      ${buildSettingsPanel(state)}
      ${buildPerformPanel(state)}
      ${buildNodeTimingPanel(state)}
      ${buildSavedLoopsPanel(state)}
    </div>
  `;
}

function graphIcon(icon: "fit" | "expand" | "collapse" | "sound" | "add" | "remove" | "undo" | "redo"): string {
  const paths = {
    fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="3"/>',
    expand: '<path d="M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6"/>',
    collapse: '<path d="M14 4v6h6M20 4l-6 6M10 20v-6H4M4 20l6-6"/>',
    sound: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    remove: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    undo: '<path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6"/>',
    redo: '<path d="m15 7 5 5-5 5M20 12H10a6 6 0 0 0-6 6"/>',
  };
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon]}</svg>`;
}

function buildDebugFooter(state: AppState): string {
  if (!state.settings.debugFooterEnabled) {
    return "";
  }

  const summaryRows = debugPanelMidiSummary(state)
    .map((line) => `<div class="debug-summary-line">${escapeHtml(line)}</div>`)
    .join("");
  const rows = state.debugLogs
    .map((line) => `<div class="debug-log-line">${escapeHtml(line)}</div>`)
    .join("");
  const collapsed = state.settings.debugFooterCollapsed;

  return `
    <section class="debug-footer ${collapsed ? "collapsed" : ""}" aria-label="Debug console">
      <header class="debug-header">
        <strong>Debug console</strong>
        <div class="debug-header-actions">
          <button type="button" data-debug-action="collapse" aria-label="${collapsed ? "Expand debug console" : "Collapse debug console"}">${collapsed ? "Expand" : "Collapse"}</button>
          <button type="button" data-debug-action="disable" aria-label="Disable debug console">Disable</button>
        </div>
      </header>
      ${collapsed ? "" : `
        <div class="debug-summary" data-debug-summary>${summaryRows}</div>
        <div class="debug-log" data-debug-log>${rows}</div>
        <form class="debug-input-row" data-debug-form>
          <span class="debug-prompt">&gt;</span>
          <input
            type="text"
            data-debug-input
            value="${escapeAttr(debugFooterDraft)}"
            placeholder="type debug note and press Enter"
            aria-label="Debug input"
            autocomplete="off"
          />
        </form>
      `}
    </section>
  `;
}

function buildSettingsPanel(state: AppState): string {
  const settings = state.settings;
  const toneOptions = CENTRAL_TONES
    .map((tone) => `<option value="${escapeAttr(tone)}" ${tone === settings.centralTone ? "selected" : ""}>${escapeHtml(tone)}</option>`)
    .join("");
  const progressionChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.progressionMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const drumsChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.drumsMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const bassChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.bassMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const midiPortOptions = settings.midiPorts.length > 0
    ? settings.midiPorts
      .map((port) => `<option value="${escapeAttr(port.id)}" ${port.id === settings.midiPortId ? "selected" : ""}>${escapeHtml(port.name)}</option>`)
      .join("")
    : `<option value="">No MIDI outputs found</option>`;

  return `
    <div class="settings-modal ${settings.showPanel ? "open" : ""}" aria-hidden="${settings.showPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-settings-action="close" aria-label="Close settings"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Key and MIDI">
        <header class="settings-header">
          <h2>Key & MIDI</h2>
          <button class="settings-close" data-settings-action="close" aria-label="Close settings">×</button>
        </header>
        <div class="settings-fields">
          <p class="panel-intro">Choose your key and send your loop to a MIDI instrument or app.</p>
          <label class="settings-field">
            <span>Central Tone</span>
            <select data-setting="central-tone">${toneOptions}</select>
          </label>
          <label class="settings-field inline">
            <span>MIDI</span>
            <input type="checkbox" data-setting="midi-enabled" ${settings.midiEnabled ? "checked" : ""} />
          </label>
          <label class="settings-field inline">
            <span>Always Play Chords</span>
            <input type="checkbox" data-setting="always-play-chords" ${settings.alwaysPlayChords ? "checked" : ""} />
          </label>
          <label class="settings-field inline">
            <span>Debug Footer</span>
            <input type="checkbox" data-setting="debug-footer-enabled" ${settings.debugFooterEnabled ? "checked" : ""} />
          </label>
          <label class="settings-field">
            <span>MIDI Port</span>
            <select data-setting="midi-port" ${settings.midiEnabled ? "" : "disabled"}>${midiPortOptions}</select>
          </label>
          <label class="settings-field">
            <span>Progression MIDI Channel</span>
            <select data-setting="progression-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${progressionChannelOptions}</select>
          </label>
          <label class="settings-field">
            <span>Drums / Metronome MIDI Channel</span>
            <select data-setting="drums-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${drumsChannelOptions}</select>
          </label>
          <label class="settings-field">
            <span>Bass MIDI Channel</span>
            <select data-setting="bass-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${bassChannelOptions}</select>
          </label>
          <p class="panel-feedback" data-settings-feedback role="status">${escapeHtml(state.status)}</p>
        </div>
      </section>
    </div>
  `;
}

function buildPerformPanel(state: AppState): string {
  const settings = state.settings;
  const toneOptions = CENTRAL_TONES
    .map((tone) => `<option value="${escapeAttr(tone)}" ${tone === settings.centralTone ? "selected" : ""}>${escapeHtml(tone)}</option>`)
    .join("");
  const waveformOptions = WAVEFORMS
    .map((wave) => `<option value="${wave}" ${wave === settings.waveform ? "selected" : ""}>${escapeHtml(wave[0].toUpperCase() + wave.slice(1))}</option>`)
    .join("");
  const timeSignatureOptions = TIME_SIGNATURES
    .map((signature) => `<option value="${signature}" ${signature === settings.timeSignature ? "selected" : ""}>${escapeHtml(signature)}</option>`)
    .join("");
  const beatsPerChordOptions = BEATS_PER_CHORD_OPTIONS
    .map((v) => `<option value="${v}" ${v === settings.beatsPerChord ? "selected" : ""}>${escapeHtml(bpcLabel(v))}</option>`)
    .join("");
  const bassPresetOptions = BASS_PRESET_OPTIONS
    .map((p) => `<option value="${p}" ${p === settings.bassPreset ? "selected" : ""}>${escapeHtml(BASS_PRESET_LABELS[p])}</option>`)
    .join("");
  const effectsOptions = EFFECT_OPTIONS
    .map((effect) => `<option value="${effect}" ${effect === settings.effects ? "selected" : ""}>${escapeHtml(effect[0].toUpperCase() + effect.slice(1))}</option>`)
    .join("");

  return `
    <div class="settings-modal perform-modal ${settings.showPerformPanel ? "open" : ""}" aria-hidden="${settings.showPerformPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-perform-action="close" aria-label="Close perform options"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Sound and rhythm">
        <header class="settings-header">
          <h2>Sound & rhythm</h2>
          <button class="settings-close" data-perform-action="close" aria-label="Close perform options">×</button>
        </header>
        <div class="settings-fields">
          <label class="settings-field">
            <span>Central Tone</span>
            <select data-perform-setting="central-tone">${toneOptions}</select>
          </label>
          <label class="settings-field">
            <span data-live-label="bpm">BPM (${settings.bpm})</span>
            <input type="range" min="60" max="240" step="1" value="${settings.bpm}" data-perform-setting="bpm" />
          </label>
          <label class="settings-field">
            <span>Time Signature</span>
            <select data-perform-setting="time-signature">${timeSignatureOptions}</select>
          </label>
          <label class="settings-field">
            <span>Beats Per Chord</span>
            <select data-perform-setting="beats-per-chord">${beatsPerChordOptions}</select>
          </label>
          <label class="settings-field">
            <span data-live-label="swing">Swing (${settings.swing}%)</span>
            <input type="range" min="0" max="75" step="1" value="${settings.swing}" data-perform-setting="swing" />
          </label>
          <label class="settings-field">
            <span data-live-label="humanize-amount">Humanize (${settings.humanizeAmount}%)</span>
            <input type="range" min="0" max="100" step="1" value="${settings.humanizeAmount}" data-perform-setting="humanize-amount" />
          </label>
          <label class="settings-field">
            <span data-live-label="accent-strength">Accent Strength (${settings.accentStrength}%)</span>
            <input type="range" min="0" max="150" step="1" value="${settings.accentStrength}" data-perform-setting="accent-strength" />
          </label>
          <label class="settings-field">
            <span data-live-label="layer-width">Layer Width (${settings.layerWidth}%)</span>
            <input type="range" min="0" max="100" step="1" value="${settings.layerWidth}" data-perform-setting="layer-width" />
          </label>
          <label class="settings-field">
            <span>Waveform</span>
            <select data-perform-setting="waveform">${waveformOptions}</select>
          </label>
          <label class="settings-field">
            <span>Global Effects</span>
            <select data-perform-setting="effects">${effectsOptions}</select>
          </label>
          <div class="settings-field inline">
            <span>Global Bass</span>
            <button type="button" class="settings-toggle" data-perform-action="toggle-bass" aria-pressed="${settings.bassEnabled}">Bass ${settings.bassEnabled ? "on" : "off"}</button>
          </div>
          <label class="settings-field">
            <span>Global Bass Pattern</span>
            <select data-perform-setting="bass-preset">${bassPresetOptions}</select>
          </label>
          <div class="settings-field inline">
            <span>Metronome</span>
            <button type="button" class="settings-toggle" data-perform-action="toggle-metronome" aria-pressed="${settings.metronomeEnabled}">Metronome ${settings.metronomeEnabled ? "on" : "off"}</button>
          </div>
          <label class="settings-field">
            <span>Metronome Sound</span>
            <select data-perform-setting="metronome-sound">
              <option value="click" ${settings.metronomeSound === "click" ? "selected" : ""}>Click</option>
              <option value="backbeat" ${settings.metronomeSound === "backbeat" ? "selected" : ""}>Drums: Backbeat</option>
              <option value="four-on-floor" ${settings.metronomeSound === "four-on-floor" ? "selected" : ""}>Drums: Four on the floor</option>
              <option value="half-time" ${settings.metronomeSound === "half-time" ? "selected" : ""}>Drums: Half-time</option>
              <option value="funk" ${settings.metronomeSound === "funk" ? "selected" : ""}>Drums: Funk</option>
              <option value="latin" ${settings.metronomeSound === "latin" ? "selected" : ""}>Drums: Latin-inspired</option>
            </select>
          </label>
          <label class="settings-field">
            <span>Metronome Beats</span>
            <select data-perform-setting="metronome-beat">
              <option value="quarter" ${settings.metronomeBeat === "quarter" ? "selected" : ""}>Quarter notes</option>
              <option value="eighth" ${settings.metronomeBeat === "eighth" ? "selected" : ""}>Eighth notes</option>
            </select>
          </label>
          <p class="panel-intro">The metronome plays with the loop. Beats control click or hi-hat spacing; drum patterns follow the time signature. BPM counts quarter notes.</p>
          <p class="panel-feedback" data-perform-feedback role="status">${escapeHtml(state.status)}</p>
        </div>
      </section>
    </div>
  `;
}

function buildNodeTimingPanel(state: AppState): string {
  const settings = state.settings;
  const sequence = graphSequence(state.graph);
  const initialIds = graphHeadIds(state.graph);
  const activeNodeId = state.nodeTimingModalNodeId ?? state.graph.selectedNodeId;
  const activeNode = state.graph.nodes[activeNodeId] ?? null;
  const nodeOptions = sequence
    .map((node, index) => {
      const label = `${index + 1}. ${node.chordName}${initialIds.includes(node.id) ? " (Initial)" : ""}`;
      return `<option value="${node.id}" ${node.id === activeNodeId ? "selected" : ""}>${escapeHtml(label)}</option>`;
    })
    .join("");
  const overrideOptions = BEATS_PER_CHORD_OPTIONS
    .map((value) => `<option value="${value}" ${activeNode?.beatsPerChordOverride === value ? "selected" : ""}>${escapeHtml(bpcLabel(value))}</option>`)
    .join("");
  const effective = activeNode
    ? bpcLabel(effectiveBeatsPerChordForNode(state, activeNode.id))
    : bpcLabel(normalizeBeatsPerChord(state.settings.beatsPerChord));
  const initialNames = initialIds
    .map((id) => state.graph.nodes[id]?.chordName)
    .filter((name): name is string => !!name);
  const isActiveNodeHead = !!activeNode && initialIds.includes(activeNode.id);
  const customEnabled = activeNode?.customChordEnabled === true;
  const muted = activeNode?.muted === true;
  const customRaw = activeNode?.customChordRawInput ?? "";
  const customInputValue = activeNode ? nodeTimingDraftInputValue(state, activeNode) : customRaw;
  const customTranspose = activeNode?.customChordTransposeWithCentralTone === true;
  const parsedCustom = activeNode
    ? parseNodeCustomChord(
      {
        ...activeNode,
        customChordRawInput: customInputValue,
      },
      state.settings.centralTone,
    )
    : null;
  const customSourcePreview = customEnabled
    ? (parsedCustom?.tonesText ?? "invalid")
    : "catalog chord";
  const waveformOptions = WAVEFORMS
    .map((value) => {
      const selected = activeNode?.waveformOverride === value;
      return `<option value="${value}" ${selected ? "selected" : ""}>${escapeHtml(value[0].toUpperCase() + value.slice(1))}</option>`;
    })
    .join("");
  const effectsOptions = EFFECT_OPTIONS
    .map((value) => {
      const selected = activeNode?.effectsOverride === value;
      return `<option value="${value}" ${selected ? "selected" : ""}>${escapeHtml(value[0].toUpperCase() + value.slice(1))}</option>`;
    })
    .join("");
  const bassOptions = BASS_PRESET_OPTIONS
    .map((value) => {
      const selected = activeNode?.bassPresetOverride === value;
      return `<option value="${value}" ${selected ? "selected" : ""}>${escapeHtml(BASS_PRESET_LABELS[value])}</option>`;
    })
    .join("");
  const effectiveWaveform = activeNode ? effectiveWaveformForNode(state, activeNode) : state.settings.waveform;
  const effectiveEffects = activeNode ? effectiveEffectsForNode(state, activeNode) : state.settings.effects;
  const effectiveBass = activeNode ? effectiveBassPresetForNode(state, activeNode) : state.settings.bassPreset;

  return `
    <div class="settings-modal node-timing-modal ${settings.showNodeTimingPanel ? "open" : ""}" aria-hidden="${settings.showNodeTimingPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-node-timing-action="close" aria-label="Close chord details"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Chord details">
        <header class="settings-header">
          <h2>Chord details</h2>
          <button class="settings-close" data-node-timing-action="close" aria-label="Close chord details">×</button>
        </header>
        <div class="settings-fields">
          <label class="settings-field">
            <span>Editing chord</span>
            <select data-node-timing-setting="node-id">${nodeOptions}</select>
          </label>
          <label class="settings-field">
            <span>Duration</span>
            <select data-node-timing-setting="beats-override">
              <option value="inherit" ${(activeNode?.beatsPerChordOverride ?? null) === null ? "selected" : ""}>Inherit Global (${escapeHtml(bpcLabel(state.settings.beatsPerChord))})</option>
              ${overrideOptions}
            </select>
          </label>
          <div class="settings-field inline node-timing-info">
            <span>Effective duration</span>
            <strong data-node-timing-effective-duration>${escapeHtml(effective)}</strong>
          </div>
          <label class="settings-field inline">
            <span>Mute Node</span>
            <input type="checkbox" data-node-timing-setting="muted" ${muted ? "checked" : ""} />
          </label>
          <label class="settings-field">
            <span>Waveform</span>
            <select data-node-timing-setting="waveform-override">
              <option value="inherit" ${activeNode?.waveformOverride == null ? "selected" : ""}>Inherit Global (${escapeHtml(state.settings.waveform)})</option>
              ${waveformOptions}
            </select>
          </label>
          <label class="settings-field">
            <span>Effects</span>
            <select data-node-timing-setting="effects-override">
              <option value="inherit" ${activeNode?.effectsOverride == null ? "selected" : ""}>Inherit Global (${escapeHtml(state.settings.effects)})</option>
              ${effectsOptions}
            </select>
          </label>
          <label class="settings-field">
            <span>Bass</span>
            <select data-node-timing-setting="bass-override">
              <option value="inherit" ${activeNode?.bassPresetOverride == null ? "selected" : ""}>Inherit Global (${escapeHtml(BASS_PRESET_LABELS[state.settings.bassPreset])})</option>
              ${bassOptions}
            </select>
          </label>
          <details class="advanced-chord" ${customEnabled ? "open" : ""}>
          <summary>Advanced · custom notes & loop start</summary>
          <div class="settings-fields">
          <div class="settings-field inline node-timing-info">
            <span>Loop starts</span>
            <strong>${escapeHtml(initialNames.join(" · ") || "node")}</strong>
          </div>
          <button class="saved-loop-save-btn node-timing-head-btn" data-node-timing-action="make-head" type="button" ${isActiveNodeHead ? "disabled" : ""}>${isActiveNodeHead ? "Already the loop start" : "Start loop here"}</button>
          <label class="settings-field">
            <span>Chord Source</span>
            <select data-node-timing-setting="chord-source">
              <option value="catalog" ${customEnabled ? "" : "selected"}>Catalog chord (${escapeHtml(activeNode?.chordName ?? "")})</option>
              <option value="custom" ${customEnabled ? "selected" : ""}>Custom chord</option>
            </select>
          </label>
          <label class="settings-field inline">
            <span>Transpose With Central Tone</span>
            <input type="checkbox" data-node-timing-setting="custom-transpose" ${customTranspose ? "checked" : ""} ${customEnabled ? "" : "disabled"} />
          </label>
          <label class="settings-field">
            <span>Custom Notes</span>
            <input type="text" value="${escapeAttr(customInputValue)}" data-node-timing-input="custom-chord" placeholder="C E G Bb or 60 64 67" ${customEnabled ? "" : "disabled"} />
          </label>
          <div class="settings-field inline node-timing-info">
            <span>Custom Preview</span>
            <strong data-node-timing-custom-preview>${escapeHtml(customSourcePreview)}</strong>
          </div>
          <button class="saved-loop-save-btn" data-node-timing-action="test-chord" type="button">Test Chord</button>
          </div>
          </details>
          <div class="settings-field inline node-timing-info">
            <span>Effective Sound</span>
            <strong data-node-timing-effective-sound>${escapeHtml(`${effectiveWaveform} · ${effectiveEffects} · ${BASS_PRESET_LABELS[effectiveBass]}`)}</strong>
          </div>
        </div>
      </section>
    </div>
  `;
}

function buildSavedLoopsPanel(state: AppState): string {
  const settings = state.settings;
  const pageCount = Math.max(1, Math.ceil(state.savedLoops.length / SAVED_LOOPS_PAGE_SIZE));
  const page = clamp(state.savedLoopsPage, 0, pageCount - 1);
  const pageStart = page * SAVED_LOOPS_PAGE_SIZE;
  const pageLoops = state.savedLoops.slice(pageStart, pageStart + SAVED_LOOPS_PAGE_SIZE);
  const rows = pageLoops
    .map((loop, pageOffset) => {
      const index = pageStart + pageOffset;
      const selected = loop.id === state.savedLoopSelectedId;
      return `
        <li>
          <button class="saved-loop-item ${selected ? "active" : ""}" data-saved-loop-id="${escapeAttr(loop.id)}" type="button" aria-pressed="${selected ? "true" : "false"}">
            <span class="saved-loop-position">${index + 1}</span>
            <span class="saved-loop-name">${escapeHtml(loop.name)}</span>
          </button>
        </li>
      `;
    })
    .join("");

  return `
    <div class="settings-modal saved-loops-modal ${settings.showSavedLoopsPanel ? "open" : ""}" aria-hidden="${settings.showSavedLoopsPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-saved-loops-action="close" aria-label="Close saved loops"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Saved loops">
        <header class="settings-header">
          <h2>Saved Loops</h2>
          <button class="settings-close" data-saved-loops-action="close" aria-label="Close saved loops">×</button>
        </header>
        <div class="settings-fields">
          <label class="settings-field">
            <span>Loop Name</span>
            <input type="text" value="${escapeAttr(state.savedLoopDraft)}" placeholder="Type loop name" data-saved-loop-input="name" />
          </label>
          <div class="saved-loop-actions">
            <button class="saved-loop-save-btn" data-saved-loops-action="save" type="button">Save Current State</button>
            <button class="saved-loop-reset-btn" data-saved-loops-action="reset-state" type="button" ${graphSequence(state.graph).length === 0 ? "disabled" : ""}>Clear Workspace</button>
          </div>
          <div class="saved-loop-list-wrap">
            <span class="saved-loop-label">Saved Progressions</span>
            <ol class="saved-loop-list">${rows || `<li class="saved-loop-empty">No saved loops yet</li>`}</ol>
          </div>
          <div class="saved-loop-pages" aria-label="Saved loops pages">
            ${Array.from({ length: pageCount }, (_, index) => {
              const active = index === page;
              return `<button class="saved-loop-page-btn ${active ? "active" : ""}" data-saved-loops-page="${index}" type="button" aria-pressed="${active ? "true" : "false"}">${index + 1}</button>`;
            }).join("")}
          </div>
          <div class="saved-loop-index">${state.savedLoops.length} saved loop${state.savedLoops.length === 1 ? "" : "s"} · page ${page + 1} / ${pageCount}</div>
        </div>
      </section>
    </div>
  `;
}

type GraphNodeView = {
  nodeId: number;
  type: GraphNodeType;
  x: number;
  y: number;
  radius: number;
  isSelected: boolean;
  chordName: string;
  displayChordLabel: string;
};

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

let sceneZoom = initialSceneZoom;
let scenePan = { ...initialScenePan };
let performPlaying = false;
type PerformTrackState = {
  headId: number;
  pulseColorIndex: number;
  cursorNodeId: number | null;
  stepCount: number;
  beatWithinChord: number;
  currentChordSteps: number;
  timerId: number | null;
  transition: { fromId: number; toId: number; startMs: number } | null;
};
const performTracks: Record<number, PerformTrackState> = {};
let metronomeTimerId: number | null = null;
let metronomeEighth = 0;
let debugFooterDraft = "";
let restoreDebugInputFocus = false;
let restoreNodeTimingChordInputFocus = false;
let nodeTimingChordInputCursor = 0;
let nodeTimingChordInputSelectionEnd = 0;
let nodeTimingChordInputSelectionDirection: "forward" | "backward" | "none" = "none";
const nodeTimingCustomChordDrafts: Record<number, string> = {};
const nodeOffsets: Record<number, { x: number; y: number }> = { ...initialNodeOffsets };
const nodeVelocities: Record<number, { vx: number; vy: number }> = {};
const undoGraphHistory: GraphHistoryEntry[] = [];
const redoGraphHistory: GraphHistoryEntry[] = [];
let pendingGraphHistoryEntry: GraphHistoryEntry | null = null;
let restoringGraphHistory = false;
let resetGraphHistory = false;

function graphHistoryEntry(graph: LoopGraph): GraphHistoryEntry {
  const offsets: GraphHistoryEntry["nodeOffsets"] = {};
  for (const id of Object.keys(graph.nodes)) {
    const offset = nodeOffsets[Number(id)];
    if (offset) offsets[Number(id)] = { ...offset };
  }
  return { graph: cloneGraph(graph), nodeOffsets: offsets };
}

function graphContentSignature(graph: LoopGraph): string {
  return JSON.stringify([graph.headId, graph.headIds, graph.nextNodeId, graph.nodes]);
}

function restoreGraphHistory(direction: "undo" | "redo"): void {
  const source = direction === "undo" ? undoGraphHistory : redoGraphHistory;
  const destination = direction === "undo" ? redoGraphHistory : undoGraphHistory;
  const entry = source.pop();
  if (!entry) return;

  const state = store.getState();
  destination.push(graphHistoryEntry(state.graph));
  if (graphSequence(entry.graph).length === 0) stopPerformLoop();
  trimNodeOffsets(entry.graph);
  for (const [id, offset] of Object.entries(entry.nodeOffsets)) {
    if (!nodeOffsets[Number(id)]) nodeOffsets[Number(id)] = { ...offset };
  }
  const selectedNode = entry.graph.nodes[entry.graph.selectedNodeId];
  const match = selectedNode ? findChordInCatalog(state.catalog, selectedNode.chordName) : null;
  saveGraph(entry.graph);
  restoringGraphHistory = true;
  try {
    store.setState({
      graph: entry.graph,
      chordPickerMode: "change",
      expandedNodeId: null,
      selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
      selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
      status: direction === "undo" ? "Graph edit undone" : "Graph edit redone",
    });
  } finally {
    restoringGraphHistory = false;
  }
}

let forcePinnedNodeId: number | null = null;
let forceRafId = 0;
let forceSettled = false;
let sceneFrameTime = performance.now();

const FORCE_SPRING_K = 0.035;
const FORCE_REPULSION = 6000;
const FORCE_CENTER = 0.006;
const FORCE_DAMPING = 0.80;
const NODE_FLOAT_PIXELS = 2;

function initMissingNodeOffsets(): void {
  const sequence = graphSequence(store.getState().graph);
  const count = sequence.length;
  sequence.forEach((node, i) => {
    if (!nodeOffsets[node.id]) {
      const angle = count > 1 ? (i / count) * Math.PI * 2 - Math.PI * 0.5 : 0;
      const r = count > 1 ? clamp(count * 55, 80, 300) : 0;
      nodeOffsets[node.id] = {
        x: Math.cos(angle) * r + (Math.random() - 0.5) * 30,
        y: Math.sin(angle) * r + (Math.random() - 0.5) * 30,
      };
    }
  });
}

function stepForceSimulation(layout: StageLayout): number {
  const cx = layout.centerX;
  const cy = layout.centerY;
  const linkDist = Math.max(100, layout.centerRadius / sceneZoom * 2.8);
  const sequence = graphSequence(store.getState().graph);
  if (sequence.length === 0) return 0;

  const pos: Record<number, { x: number; y: number }> = {};
  for (const node of sequence) {
    if (!nodeOffsets[node.id]) nodeOffsets[node.id] = { x: (Math.random() - 0.5) * 60, y: (Math.random() - 0.5) * 60 };
    const o = nodeOffsets[node.id];
    pos[node.id] = { x: cx + o.x, y: cy + o.y };
    if (!nodeVelocities[node.id]) nodeVelocities[node.id] = { vx: 0, vy: 0 };
  }

  const fx: Record<number, number> = {};
  const fy: Record<number, number> = {};
  for (const node of sequence) { fx[node.id] = 0; fy[node.id] = 0; }

  // spring forces along each directed edge
  for (const node of sequence) {
    if (node.nextId === node.id) continue; // skip self-loop
    const a = pos[node.id];
    const b = pos[node.nextId];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 0.01;
    const delta = dist - linkDist;
    const f = delta * FORCE_SPRING_K;
    const ffx = (dx / dist) * f;
    const ffy = (dy / dist) * f;
    fx[node.id] += ffx;
    fy[node.id] += ffy;
    if (fx[node.nextId] !== undefined) { fx[node.nextId] -= ffx; fy[node.nextId] -= ffy; }
  }

  // repulsion between all pairs
  for (let i = 0; i < sequence.length; i++) {
    for (let j = i + 1; j < sequence.length; j++) {
      const a = pos[sequence[i].id];
      const b = pos[sequence[j].id];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist2 = Math.max(dx * dx + dy * dy, 1);
      const dist = Math.sqrt(dist2);
      const f = FORCE_REPULSION / dist2;
      fx[sequence[i].id] -= (dx / dist) * f;
      fy[sequence[i].id] -= (dy / dist) * f;
      fx[sequence[j].id] += (dx / dist) * f;
      fy[sequence[j].id] += (dy / dist) * f;
    }
  }

  // centering toward centroid
  let sumX = 0;
  let sumY = 0;
  for (const node of sequence) { sumX += pos[node.id].x; sumY += pos[node.id].y; }
  const centX = sumX / sequence.length;
  const centY = sumY / sequence.length;
  for (const node of sequence) {
    fx[node.id] += (cx - centX) * FORCE_CENTER;
    fy[node.id] += (cy - centY) * FORCE_CENTER;
  }

  // integrate velocities and positions; return total kinetic energy
  let totalKE = 0;
  for (const node of sequence) {
    if (node.id === forcePinnedNodeId) { nodeVelocities[node.id] = { vx: 0, vy: 0 }; continue; }
    const vel = nodeVelocities[node.id]!;
    vel.vx = (vel.vx + fx[node.id]) * FORCE_DAMPING;
    vel.vy = (vel.vy + fy[node.id]) * FORCE_DAMPING;
    totalKE += vel.vx * vel.vx + vel.vy * vel.vy;
    const o = nodeOffsets[node.id]!;
    o.x += vel.vx;
    o.y += vel.vy;
  }
  return totalKE;
}

function runForceLoop(): void {
  forceRafId = 0;
  const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  const rect = canvas?.getBoundingClientRect();
  if (canvas && rect && rect.width >= 1 && rect.height >= 1) {
    const layout = buildLayout(rect.width, rect.height);
    const now = performance.now();
    const simulate = !forceSettled && !performPlaying && !reducedMotion.matches && store.getState().expandedNodeId === null;
    const ke = simulate
      ? stepForceSimulation(layout) : 0;
    if (simulate && ke <= 0.05) forceSettled = true;
    if (panAnimation) {
      const t = clamp((now - panAnimation.startMs) / 220, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      scenePan.x = panAnimation.from.x + (panAnimation.to.x - panAnimation.from.x) * eased;
      scenePan.y = panAnimation.from.y + (panAnimation.to.y - panAnimation.from.y) * eased;
      if (t === 1) {
        panAnimation = null;
        saveInteractionState();
      }
    }
    paintScene(canvas);
    if (!reducedMotion.matches || ke > 0.05 || hasActivePulses(now) || hasActiveTransitions(now) || panAnimation) requestSceneFrame();
  }
}

function requestSceneFrame(): void {
  if (!forceRafId) forceRafId = window.requestAnimationFrame(runForceLoop);
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
reducedMotion.addEventListener("change", () => {
  forceSettled = false;
  requestSceneFrame();
});
activeSavedLoopId = store.getState().savedLoopSelectedId;
activeSavedLoopSignature = currentLoopStateSignature(store.getState());

const CENTER_PULSE_MS = 620;
const EDGE_TRANSITION_MS = 500;
type ActiveNodePulse = {
  nodeId: number | null;
  colorIndex: number;
  startMs: number;
};
let activeNodePulses: ActiveNodePulse[] = [];

const PULSE_COLOR_PALETTE = [
  "132, 236, 255",
  "160, 248, 198",
  "255, 210, 132",
  "191, 202, 255",
  "255, 176, 200",
];

function stopPerformLoop(): void {
  if (metronomeTimerId !== null) {
    window.clearTimeout(metronomeTimerId);
    metronomeTimerId = null;
  }
  Object.values(performTracks).forEach((track) => {
    if (track.timerId !== null) {
      window.clearTimeout(track.timerId);
      track.timerId = null;
    }
  });
  Object.keys(performTracks).forEach((key) => {
    delete performTracks[Number(key)];
  });
  performPlaying = false;
  activeNodePulses = [];
  updatePlayingSteps();
  requestSceneFrame();
}

function metronomeAudioContext(): AudioContext | null {
  let context: AudioContext;
  try {
    context = getAudioContext();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    updateSettings({ metronomeEnabled: false }, `Metronome unavailable: ${message}`);
    return null;
  }
  if (context.state === "suspended") {
    void context.resume().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      updateSettings({ metronomeEnabled: false }, `Metronome unavailable: ${message}`);
    });
  }
  return context;
}

function playMetronomeClick(context: AudioContext, accented: boolean): void {
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.setValueAtTime(accented ? 1320 : 880, now);
  gain.gain.setValueAtTime(accented ? 0.16 : 0.1, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.05);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

let drumNoiseBuffer: AudioBuffer | null = null;

function playDrumNoise(context: AudioContext, frequency: number, duration: number, volume: number): void {
  if (!drumNoiseBuffer || drumNoiseBuffer.sampleRate !== context.sampleRate) {
    drumNoiseBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.2), context.sampleRate);
    const data = drumNoiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  const now = context.currentTime;
  const noise = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  noise.buffer = drumNoiseBuffer;
  filter.type = "highpass";
  filter.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(context.destination);
  noise.start(now);
  noise.stop(now + duration);
  noise.onended = () => {
    noise.disconnect();
    filter.disconnect();
    gain.disconnect();
  };
}

function playDrumKick(context: AudioContext): void {
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.setValueAtTime(150, now);
  oscillator.frequency.exponentialRampToValueAtTime(45, now + 0.12);
  gain.gain.setValueAtTime(0.32, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.18);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

function playDrumTone(context: AudioContext, frequency: number, endFrequency: number, duration: number, volume: number): void {
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(frequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + duration);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

function playMetronomeDrums(
  context: AudioContext,
  pattern: Exclude<MetronomeSoundOption, "click">,
  signature: TimeSignatureOption,
  position: number,
  playHat: boolean,
): void {
  if (pattern === "half-time") {
    if (position === 0) playDrumKick(context);
    if (position === (signature === "6/8" ? 3 : 4)) playDrumNoise(context, 1000, 0.14, 0.20);
    if (playHat) playDrumNoise(context, 7000, position === 0 ? 0.12 : 0.035, 0.055);
    return;
  }
  if (pattern === "funk") {
    const kickPositions = signature === "4/4" ? [0, 3, 4] : signature === "3/4" ? [0, 3] : [0, 4];
    const snarePositions = signature === "4/4" ? [2, 6] : [signature === "3/4" ? 4 : 3];
    if (kickPositions.includes(position)) playDrumKick(context);
    if (snarePositions.includes(position)) {
      playDrumNoise(context, 1000, 0.14, 0.17);
      playDrumNoise(context, 2200, 0.09, 0.12);
    }
    if (playHat) playDrumNoise(context, 7000, 0.035, 0.055);
    return;
  }
  if (pattern === "latin") {
    const rimPositions = signature === "4/4" ? [2, 5, 7] : [2, 5];
    if (position === 0) playDrumKick(context);
    if (position === (signature === "4/4" ? 4 : 3)) playDrumTone(context, 230, 115, 0.16, 0.20);
    if (rimPositions.includes(position)) playDrumTone(context, 1800, 1200, 0.035, 0.10);
    if (playHat) playDrumNoise(context, 7000, 0.035, 0.055);
    return;
  }
  const kick = pattern === "four-on-floor"
    ? position % 2 === 0
    : position === 0 || (signature === "4/4" && position === 4);
  const snare = signature === "6/8"
    ? position === 3
    : signature === "3/4" ? position === 4 : position === 2 || position === 6;
  if (kick) playDrumKick(context);
  if (snare) playDrumNoise(context, 1000, 0.14, 0.20);
  if (playHat) playDrumNoise(context, 7000, 0.035, 0.055);
}

function metronomeStep(): void {
  if (!performPlaying) return;
  const state = store.getState();
  const { bpm, swing, timeSignature, metronomeEnabled, metronomeBeat, metronomeSound } = state.settings;
  const eighthsPerBar = timeSignature === "3/4" || timeSignature === "6/8" ? 6 : 8;
  const position = metronomeEighth % eighthsPerBar;
  const playBeat = metronomeBeat === "eighth" || metronomeEighth % 2 === 0;
  if (metronomeEnabled && (metronomeSound !== "click" || playBeat)) {
    const midiAccented = position === 0 || (timeSignature === "6/8" && position === 3);
    if (metronomeSound === "click") {
      sendMidiTimedNotes([midiAccented ? 37 : 42], state.settings.drumsMidiChannel, 50, midiAccented ? 112 : 82, "Metronome");
    } else {
      const midiKick = position === 0 || (timeSignature === "4/4" && position === 4) || metronomeSound === "four-on-floor" && position % 2 === 0;
      const midiSnare = timeSignature === "6/8" ? position === 3 : timeSignature === "3/4" ? position === 4 : position === 2 || position === 6;
      const midiNote = midiKick ? 36 : midiSnare ? 38 : playBeat ? 42 : 42;
      sendMidiTimedNotes([midiNote], state.settings.drumsMidiChannel, 50, midiKick ? 112 : midiSnare ? 96 : 70, "Drums");
    }
    const context = metronomeAudioContext();
    if (context && metronomeSound === "click") {
      playMetronomeClick(context, position === 0 || (timeSignature === "6/8" && position === 3));
    } else if (context && metronomeSound !== "click") {
      playMetronomeDrums(context, metronomeSound, timeSignature, position, playBeat);
    }
  }
  const primaryTrack = Object.values(performTracks)[0];
  const subBeatChords = primaryTrack && effectiveBeatsPerChordForNode(state, primaryTrack.cursorNodeId) < 1;
  const swingRatio = subBeatChords ? 0 : clamp(swing / 100, 0, 0.75);
  const multiplier = Math.floor(metronomeEighth / 2) % 2 === 0
    ? 1 + swingRatio * 0.5
    : 1 - swingRatio * 0.5;
  metronomeEighth += 1;
  metronomeTimerId = window.setTimeout(metronomeStep, (60000 / clamp(bpm, 40, 240)) * multiplier / 2);
}

function updatePlayingSteps(): void {
  const playingIds = new Set(Object.values(performTracks).map((track) => track.cursorNodeId));
  root.querySelectorAll<HTMLButtonElement>(".step-chip").forEach((button) => {
    button.classList.toggle("is-playing", playingIds.has(Number(button.dataset.nodeId)));
  });
  updateChordNotes();
  requestSceneFrame();
}

function currentPerformStepMs(track: PerformTrackState): number {
  const state = store.getState();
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

function scheduleNextPerformStep(track: PerformTrackState): void {
  if (!performPlaying) {
    return;
  }
  const delayMs = currentPerformStepMs(track);
  track.timerId = window.setTimeout(() => {
    if (!performPlaying) {
      return;
    }
    track.stepCount += 1;
    performStep(track);
    scheduleNextPerformStep(track);
  }, delayMs);
}

function pulseStrengthForStart(startMs: number, nowMs: number): number {
  if (startMs <= 0) {
    return 0;
  }
  const elapsed = nowMs - startMs;
  if (elapsed < 0 || elapsed > CENTER_PULSE_MS) {
    return 0;
  }
  const t = clamp(elapsed / CENTER_PULSE_MS, 0, 1);
  return Math.sin(t * Math.PI) ** 2;
}

function hasActivePulses(nowMs: number): boolean {
  return activeNodePulses.some((pulse) => nowMs - pulse.startMs < CENTER_PULSE_MS);
}

function hasActiveTransitions(nowMs: number): boolean {
  return !reducedMotion.matches && Object.values(performTracks).some(
    (track) => track.transition && nowMs - track.transition.startMs < EDGE_TRANSITION_MS,
  );
}

function schedulePulseRedraw(): void {
  requestSceneFrame();
}

function triggerCenterPulse(nodeId?: number, colorIndex = 0): void {
  if (reducedMotion.matches) return;
  const now = performance.now();
  activeNodePulses = activeNodePulses.filter((pulse) => now - pulse.startMs < CENTER_PULSE_MS);
  activeNodePulses.push({
    nodeId: nodeId ?? null,
    colorIndex,
    startMs: now,
  });
  if (activeNodePulses.length > 24) {
    activeNodePulses = activeNodePulses.slice(activeNodePulses.length - 24);
  }
  schedulePulseRedraw();
}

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
  const match = customPlayback ? null : findChordInCatalog(state.catalog, node.chordName);
  const updatedGraph = updateSelection
    ? {
      ...state.graph,
      selectedNodeId: nodeId,
    }
    : state.graph;

  if (!nodeMuted && customPlayback) {
    const skipSound = !state.settings.alwaysPlayChords && performPlaying && updateSelection;
    if (!skipSound) {
      playChordPreview({ full_name: node.chordName || customPlayback.label }, {
        pulseNodeId: options?.pulseNodeId,
        pulseColorIndex: options?.pulseColorIndex,
        sustainMs: options?.sustainMs,
        velocity: options?.velocity,
        humanize: options?.humanize,
        humanizeAmount: options?.humanizeAmount,
        layerWidth: options?.layerWidth,
        midiNotesOverride: customPlayback.midiNotes,
        tonesTextOverride: customPlayback.tonesText,
        labelOverride: customPlayback.label,
        familyNameOverride: "Custom",
        waveformOverride: nodeWaveform,
        effectsOverride: nodeEffects,
      });
    }
  } else if (!nodeMuted && match) {
    const chord = state.catalog.families[match.familyIndex]?.chords[match.chordIndex];
    if (chord) {
      const skipSound = !state.settings.alwaysPlayChords && performPlaying && updateSelection;
      if (!skipSound) {
        playChordPreview(chord, {
          pulseNodeId: options?.pulseNodeId,
          pulseColorIndex: options?.pulseColorIndex,
          sustainMs: options?.sustainMs,
          velocity: options?.velocity,
          humanize: options?.humanize,
          humanizeAmount: options?.humanizeAmount,
          layerWidth: options?.layerWidth,
          waveformOverride: nodeWaveform,
          effectsOverride: nodeEffects,
        });
      }
    }
  }

  if (updateSelection) {
    saveGraph(updatedGraph);
    const keepCatalogSelection = performPlaying;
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

function performStep(track: PerformTrackState): void {
  const state = store.getState();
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

  if (isChordBoundary && previousNodeId !== null && previousNodeId !== track.cursorNodeId && !reducedMotion.matches) {
    track.transition = { fromId: previousNodeId, toId: track.cursorNodeId, startMs: performance.now() };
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
      pulseNodeId: track.cursorNodeId,
      pulseColorIndex: track.pulseColorIndex,
    });
    const node = graph.nodes[track.cursorNodeId];
    const nodeMuted = node?.muted === true;
    const bassPreset = node ? effectiveBassPresetForNode(state, node) : "off";
    const catalog = state.catalog;
    const customPlayback = node ? resolveNodeCustomPlaybackData(state, node) : null;
    const match = node && !customPlayback ? findChordInCatalog(catalog, node.chordName) : null;
    const chordEntry = match ? catalog.families[match.familyIndex]?.chords[match.chordIndex] : null;
    if (!nodeMuted && chordEntry) {
      const bassNotes = computeBassNotes(chordEntry, bassPreset, 0, stepsPerChord);
      playBassNotes(bassNotes, beatMs, {
        velocity: chordAccent,
        accent: chordAccent,
        humanize: true,
        humanizeAmount: humanizeDepth,
      });
    } else if (!nodeMuted && customPlayback && customPlayback.midiNotes.length > 0) {
      const bassNotes = computeBassNotesFromRootMidi(customPlayback.midiNotes[0], bassPreset, 0, stepsPerChord);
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
    const match = node && !customPlayback ? findChordInCatalog(state.catalog, node.chordName) : null;
    const chordEntry = match ? state.catalog.families[match.familyIndex]?.chords[match.chordIndex] : null;
    if (!nodeMuted && chordEntry) {
      const bassNotes = computeBassNotes(chordEntry, bassPreset, beatWithinChord, stepsPerChord);
      const beatAccent = computeAccent(beatWithinChord, stepsPerChord, accentStrength);
      const humanizeDepth = clamp(humanizeAmount / 100, 0, 1);
      playBassNotes(bassNotes, beatMs, {
        velocity: beatAccent,
        accent: beatAccent,
        humanize: true,
        humanizeAmount: humanizeDepth,
      });
    } else if (!nodeMuted && customPlayback && customPlayback.midiNotes.length > 0) {
      const bassNotes = computeBassNotesFromRootMidi(customPlayback.midiNotes[0], bassPreset, beatWithinChord, stepsPerChord);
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

function startPerformLoop(options?: { resetCursor?: boolean }): void {
  const resetCursor = options?.resetCursor ?? true;
  const previousTracks = { ...performTracks };
  stopPerformLoop();
  const state = store.getState();
  const headIds = graphHeadIds(state.graph);
  if (headIds.length === 0) {
    return;
  }
  performPlaying = true;
  headIds.forEach((headId, headIndex) => {
    startPerformTrack(headId, headIndex, resetCursor ? null : (previousTracks[headId]?.cursorNodeId ?? null));
  });
  metronomeEighth = 0;
  metronomeStep();
}

function startPerformTrack(headId: number, pulseColorIndex: number, cursorNodeId: number | null = null): void {
  const track: PerformTrackState = {
    headId,
    pulseColorIndex,
    cursorNodeId,
    stepCount: 0,
    beatWithinChord: 0,
    currentChordSteps: 1,
    timerId: null,
    transition: null,
  };
  performTracks[headId] = track;
  performStep(track);
  scheduleNextPerformStep(track);
}

function syncPerformTracks(): void {
  const headIds = graphHeadIds(store.getState().graph);
  Object.values(performTracks).forEach((track) => {
    if (headIds.includes(track.headId)) return;
    if (track.timerId !== null) window.clearTimeout(track.timerId);
    delete performTracks[track.headId];
  });
  headIds.forEach((headId, index) => {
    if (!performTracks[headId]) startPerformTrack(headId, index);
  });
  updatePlayingSteps();
}

function buildGraphNodeViews(state: AppState, layout: StageLayout): GraphNodeView[] {
  const sequence = graphSequence(state.graph);
  const selectedId = state.graph.selectedNodeId;
  const views: GraphNodeView[] = [];

  sequence.forEach((node) => {
    const offset = nodeOffsets[node.id] ?? { x: 0, y: 0 };
    const isSelected = node.id === selectedId;
    const radius = Math.max(28 * sceneZoom, layout.centerRadius * (isSelected ? 0.95 : 0.8));
    const phase = node.id * 2.4;
    const floatX = reducedMotion.matches ? 0 : NODE_FLOAT_PIXELS * Math.sin(sceneFrameTime / 1600 + phase);
    const floatY = reducedMotion.matches ? 0 : NODE_FLOAT_PIXELS * Math.sin(sceneFrameTime / 2100 + phase);

    views.push({
      nodeId: node.id,
      type: node.type,
      x: layout.centerX + offset.x * sceneZoom + floatX,
      y: layout.centerY + offset.y * sceneZoom + floatY,
      radius,
      isSelected,
      chordName: node.chordName,
      displayChordLabel: chordLabel(effectiveNodeChordLabel(state, node)),
    });
  });

  return views;
}

function panTowardsNode(canvas: HTMLCanvasElement, nodeId: number, amount = 0.88): void {
  const offset = nodeOffsets[nodeId];
  if (!offset) {
    return;
  }

  const rect = canvas.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) {
    return;
  }

  const startPanX = scenePan.x;
  const startPanY = scenePan.y;
  // Centering the node means moving scene pan toward the inverse node offset.
  const targetPanX = -offset.x * sceneZoom;
  const targetPanY = -offset.y * sceneZoom;
  const panAmount = clamp(amount, 0, 1);
  const endPanX = startPanX + (targetPanX - startPanX) * panAmount;
  const endPanY = startPanY + (targetPanY - startPanY) * panAmount;
  if (reducedMotion.matches) {
    scenePan = { x: endPanX, y: endPanY };
    saveInteractionState();
  } else {
    panAnimation = {
      from: { x: startPanX, y: startPanY },
      to: { x: endPanX, y: endPanY },
      startMs: performance.now(),
    };
  }
  requestSceneFrame();
}

function centerGraph(): void {
  panAnimation = null;
  const state = store.getState();
  const sequence = graphSequence(state.graph);
  const offsets = sequence.map((node) => nodeOffsets[node.id] ?? { x: 0, y: 0 });
  if (!offsets.length) return;
  const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const radius = Math.max(28, Math.min(rect.width, rect.height) * 0.14);
  const radii = sequence.map((node) => node.id === state.expandedNodeId
    ? Math.max(radius, Math.min(rect.width, rect.height) * 0.44) : radius);
  const minX = Math.min(...offsets.map((point, index) => point.x - radii[index])) - 30;
  const maxX = Math.max(...offsets.map((point, index) => point.x + radii[index])) + 30;
  const minY = Math.min(...offsets.map((point, index) => point.y - radii[index])) - 30;
  const maxY = Math.max(...offsets.map((point, index) => point.y + radii[index])) + 30;
  sceneZoom = clamp(Math.min((rect.width - 24) / (maxX - minX), (rect.height - 70) / (maxY - minY), 1.25), 0.30, 1.85);
  scenePan.x = -(minX + maxX) * sceneZoom / 2;
  scenePan.y = -(minY + maxY) * sceneZoom / 2;
  saveInteractionState();
  redrawCanvasOnly(canvas);
}

function constrainGraphViewport(state: AppState, layout: StageLayout): void {
  const views = buildGraphNodeViews(state, layout);
  if (views.length === 0) {
    return;
  }

  const marginX = 36;
  const marginY = 48;
  const selectedHalf = layout.chordOuter + 18;
  const compositionMinX = layout.centerX - selectedHalf;
  const compositionMaxX = layout.centerX + selectedHalf;
  const compositionMinY = layout.centerY - selectedHalf;
  const compositionMaxY = layout.centerY + selectedHalf;

  const minX = Math.min(compositionMinX, ...views.map((view) => view.x - view.radius));
  const maxX = Math.max(compositionMaxX, ...views.map((view) => view.x + view.radius));
  const minY = Math.min(compositionMinY, ...views.map((view) => view.y - view.radius));
  const maxY = Math.max(compositionMaxY, ...views.map((view) => view.y + view.radius));

  const availableWidth = layout.width - marginX * 2;
  const availableHeight = layout.height - marginY * 2;
  const spanX = maxX - minX;
  const spanY = maxY - minY;

  if (spanX <= availableWidth) {
    if (minX < marginX) {
      scenePan.x += marginX - minX;
    } else if (maxX > layout.width - marginX) {
      scenePan.x -= maxX - (layout.width - marginX);
    }
  } else {
    const centerX = (minX + maxX) * 0.5;
    scenePan.x += layout.width * 0.5 - centerX;
  }

  if (spanY <= availableHeight) {
    if (minY < marginY) {
      scenePan.y += marginY - minY;
    } else if (maxY > layout.height - marginY) {
      scenePan.y -= maxY - (layout.height - marginY);
    }
  } else {
    const centerY = (minY + maxY) * 0.5;
    scenePan.y += layout.height * 0.5 - centerY;
  }
}

function findGraphNodeViewById(views: GraphNodeView[], nodeId: number): GraphNodeView | null {
  return views.find((view) => view.nodeId === nodeId) ?? null;
}

function trimNodeOffsets(graph: LoopGraph): void {
  const validIds = new Set(Object.keys(graph.nodes));
  for (const key of Object.keys(nodeOffsets)) {
    if (!validIds.has(key)) {
      delete nodeOffsets[Number(key)];
      delete nodeVelocities[Number(key)];
    }
  }
}

function selfLoopPosition(view: GraphNodeView, layout: StageLayout): { x: number; y: number; radius: number } {
  const radius = Math.max(11, layout.centerRadius * 0.12);
  const orbit = view.radius + radius + Math.max(8, layout.centerRadius * 0.06);
  return { x: view.x + Math.cos(-Math.PI * 0.34) * orbit, y: view.y + Math.sin(-Math.PI * 0.34) * orbit, radius };
}

function buildHitZones(layout: StageLayout, geometry: SceneGeometry, state: AppState): HitZone[] {
  const views = buildGraphNodeViews(state, layout);
  const zones: HitZone[] = [];
  const hitOrder = state.expandedNodeId === null ? views : [
    ...views.filter((view) => view.nodeId !== state.expandedNodeId),
    ...views.filter((view) => view.nodeId === state.expandedNodeId),
  ];
  hitOrder.forEach((view) => {
    zones.push({
      kind: "graph-node",
      nodeId: view.nodeId,
      cx: view.x,
      cy: view.y,
      radius: Math.max(22, view.radius) + 6,
    });
    if (state.expandedNodeId !== null && state.expandedNodeId !== view.nodeId) return;
    const controls = nodeControls(view);
    zones.push({ kind: "add", nodeId: view.nodeId, cx: controls.add.x, cy: controls.add.y, radius: controls.add.radius });
    zones.push({ kind: "remove", nodeId: view.nodeId, cx: controls.remove.x, cy: controls.remove.y, radius: controls.remove.radius });
  });
  const selected = views.find((view) => view.isSelected);
  if (selected) {
    geometry.familySegments.forEach((segment, index) => zones.push({
      kind: "family",
      index: geometry.familyIndices[index],
      cx: selected.x,
      cy: selected.y,
      segment,
    }));
    geometry.chordSegments.forEach((segment, index) => zones.push({
      kind: "chord",
      index,
      cx: selected.x,
      cy: selected.y,
      segment,
    }));
  }
  return zones;
}

function drawFallback2d(
  canvas: HTMLCanvasElement,
  layout: StageLayout,
  geometry: SceneGeometry,
  state: AppState,
): void {
  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }
  const ctx: CanvasRenderingContext2D = context;

  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(layout.width * dpr));
  const height = Math.max(1, Math.floor(layout.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const bg = ctx.createRadialGradient(
    layout.centerX,
    layout.centerY - layout.centerRadius,
    24,
    layout.centerX,
    layout.centerY,
    Math.max(layout.width, layout.height) * 0.66,
  );
  bg.addColorStop(0, "#1a303e");
  bg.addColorStop(1, "#0b151e");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, layout.width, layout.height);

  const nodeViews = buildGraphNodeViews(state, layout);
  const initialNodeIds = new Set(graphHeadIds(state.graph));
  const playingNodeIds = new Set(Object.values(performTracks).map((track) => track.cursorNodeId));
  const selectedView = nodeViews.find((view) => view.isSelected);
  const activeCenterX = selectedView?.x ?? layout.centerX;
  const activeCenterY = selectedView?.y ?? layout.centerY;
  const pulseNow = performance.now();
  activeNodePulses = activeNodePulses.filter((pulse) => pulseNow - pulse.startMs < CENTER_PULSE_MS);
  activeNodePulses.forEach((pulse) => {
    const pulseStrength = pulseStrengthForStart(pulse.startMs, pulseNow);
    if (pulseStrength <= 0.001) {
      return;
    }
    const pulseNodeView = pulse.nodeId !== null
      ? findGraphNodeViewById(nodeViews, pulse.nodeId)
      : null;
    const pulseCenterX = pulseNodeView?.x ?? activeCenterX;
    const pulseCenterY = pulseNodeView?.y ?? activeCenterY;
    const color = PULSE_COLOR_PALETTE[Math.abs(pulse.colorIndex) % PULSE_COLOR_PALETTE.length] ?? "132, 236, 255";

    ctx.beginPath();
    ctx.arc(pulseCenterX, pulseCenterY, (pulseNodeView?.radius ?? selectedView?.radius ?? layout.centerRadius) + 5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${color}, ${pulseStrength * 0.55})`;
    ctx.lineWidth = 5;
    ctx.shadowColor = `rgba(${color}, ${pulseStrength * 0.5})`;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
  });

  {
    const sequence = graphSequence(state.graph);

    sequence.forEach((node) => {
    const from = findGraphNodeViewById(nodeViews, node.id);
    const to = findGraphNodeViewById(nodeViews, node.nextId);
    if (!from || !to) {
      return;
    }

    const fromStyle = graphNodeTypeConfig(from.type).renderStyle;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) {
      const loop = selfLoopPosition(from, layout);
      const loopRadius = loop.radius;
      const loopCenterX = loop.x;
      const loopCenterY = loop.y;
      const loopStart = Math.PI * 0.15;
      const loopEnd = Math.PI * 1.7;
      ctx.beginPath();
      ctx.arc(loopCenterX, loopCenterY, loopRadius, loopStart, loopEnd);
      ctx.strokeStyle = fromStyle.edgeStroke;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const endAngle = loopEnd;
      const endX = loopCenterX + Math.cos(endAngle) * loopRadius;
      const endY = loopCenterY + Math.sin(endAngle) * loopRadius;
      const tx = -Math.sin(endAngle);
      const ty = Math.cos(endAngle);
      const head = 5.5;
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - tx * head + ty * head * 0.56, endY - ty * head - tx * head * 0.56);
      ctx.lineTo(endX - tx * head - ty * head * 0.56, endY - ty * head + tx * head * 0.56);
      ctx.closePath();
      ctx.fillStyle = fromStyle.edgeArrowFill;
      ctx.fill();
      return;
    }

    const curved = node.nextId !== node.id && state.graph.nodes[node.nextId]?.nextId === node.id;
    const path = edgePath(from, to, curved, sceneZoom);
    if (!path) return;

    ctx.beginPath();
    ctx.moveTo(path.start.x, path.start.y);
    if (path.control) ctx.quadraticCurveTo(path.control.x, path.control.y, path.end.x, path.end.y);
    else ctx.lineTo(path.end.x, path.end.y);
    ctx.strokeStyle = fromStyle.edgeStroke;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    const head = 8;
    const tangentStart = path.control ?? path.start;
    const tangentLength = Math.hypot(path.end.x - tangentStart.x, path.end.y - tangentStart.y);
    if (tangentLength < 0.001) return;
    const ux = (path.end.x - tangentStart.x) / tangentLength;
    const uy = (path.end.y - tangentStart.y) / tangentLength;
    const nx = -uy;
    const ny = ux;
    ctx.beginPath();
    ctx.moveTo(path.end.x, path.end.y);
    ctx.lineTo(path.end.x - ux * head + nx * head * 0.58, path.end.y - uy * head + ny * head * 0.58);
    ctx.lineTo(path.end.x - ux * head - nx * head * 0.58, path.end.y - uy * head - ny * head * 0.58);
    ctx.closePath();
    ctx.fillStyle = fromStyle.edgeArrowFill;
    ctx.fill();
    });

    if (!reducedMotion.matches) {
      Object.values(performTracks).forEach((track) => {
        const transition = track.transition;
        if (!transition) return;
        const progress = (pulseNow - transition.startMs) / EDGE_TRANSITION_MS;
        if (progress < 0 || progress >= 1) return;
        const from = findGraphNodeViewById(nodeViews, transition.fromId);
        const to = findGraphNodeViewById(nodeViews, transition.toId);
        if (!from || !to) return;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy);
        const curved = transition.fromId !== transition.toId && state.graph.nodes[transition.toId]?.nextId === transition.fromId
          && state.graph.nodes[transition.fromId]?.nextId === transition.toId;
        if (!curved && length <= from.radius + to.radius) return;
        const path = edgePath(from, to, curved, sceneZoom);
        if (!path) return;
        const point = edgePoint(path, progress);
        ctx.beginPath();
        ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 206, 138, ${Math.sin(progress * Math.PI) * 0.9})`;
        ctx.fill();
      });
    }

    const drawNode = (view: GraphNodeView): void => {
    const isHead = initialNodeIds.has(view.nodeId);
    ctx.beginPath();
    ctx.arc(view.x, view.y, view.radius, 0, Math.PI * 2);
    ctx.fillStyle = view.isSelected ? "#254558" : "#1c303f";
    ctx.fill();
    ctx.strokeStyle = view.isSelected ? "#9bd6ff" : "#a8c4d2";
    ctx.lineWidth = view.isSelected ? 3 : 2;
    ctx.stroke();
    if (view.isSelected) {
      ctx.beginPath();
      ctx.arc(view.x, view.y, view.radius + 5, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (playingNodeIds.has(view.nodeId)) {
      ctx.beginPath();
      const markerX = view.x + view.radius * 0.6;
      const markerY = view.y - view.radius * 0.6;
      ctx.moveTo(markerX - 4, markerY - 6);
      ctx.lineTo(markerX + 6, markerY);
      ctx.lineTo(markerX - 4, markerY + 6);
      ctx.closePath();
      ctx.fillStyle = "#ffce8a";
      ctx.fill();
    }

    const centerFontPx = Math.max(16, Math.min(28, view.radius * 0.7));
    ctx.fillStyle = "#f5f7f5";
    ctx.font = `700 ${centerFontPx}px 'Cormorant Garamond', serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(view.displayChordLabel, view.x, view.y - view.radius * 0.18, view.radius * 1.6);
    if (isHead) {
      ctx.fillStyle = "#ffce8a";
      ctx.font = `600 ${Math.max(6, Math.min(9, view.radius * 0.25))}px 'Space Grotesk', sans-serif`;
      ctx.fillText("START", view.x, view.y - view.radius * 0.62);
    }
    const controls = nodeControls(view);
    for (const [kind, control] of Object.entries(controls)) {
      ctx.beginPath();
      ctx.arc(control.x, control.y, control.radius, 0, Math.PI * 2);
      ctx.fillStyle = kind === "add" ? "#17425b" : "#513640";
      ctx.fill();
      ctx.strokeStyle = kind === "add" ? "#9bd6ff" : "#ffc0b5";
      ctx.lineWidth = 1.3;
      ctx.stroke();
      const size = control.radius * 0.43;
      ctx.beginPath();
      if (kind === "add") {
        ctx.moveTo(control.x - size, control.y);
        ctx.lineTo(control.x + size, control.y);
        ctx.moveTo(control.x, control.y - size);
        ctx.lineTo(control.x, control.y + size);
      } else {
        ctx.moveTo(control.x - size, control.y - size);
        ctx.lineTo(control.x + size, control.y + size);
        ctx.moveTo(control.x + size, control.y - size);
        ctx.lineTo(control.x - size, control.y + size);
      }
      ctx.lineWidth = Math.max(1.2, control.radius * 0.16);
      ctx.stroke();
    }
    };
    nodeViews.forEach(drawNode);

    if (selectedView && geometry.familySegments.length > 0) {
      ctx.fillStyle = "rgba(4, 10, 18, 0.48)";
      ctx.fillRect(0, 0, layout.width, layout.height);
      drawNode(selectedView);
    }
  }

  if (selectedView && geometry.familySegments.length > 0) {
    const drawSegments = (segments: Segment[], labels: string[], selectedIndex: number, kind: "family" | "chord", openIndex = -1): void => {
      segments.forEach((segment, index) => {
        const active = index === selectedIndex;
        const open = index === openIndex;
        ctx.beginPath();
        ctx.arc(selectedView.x, selectedView.y, segment.outer, segment.start, segment.end);
        ctx.arc(selectedView.x, selectedView.y, segment.inner, segment.end, segment.start, true);
        ctx.closePath();
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = active
          ? "#59432c"
          : open ? "#315971"
          : (kind === "family" ? "#263e4d" : "#304451");
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = active ? "#ffce8a" : open ? "#9bd6ff" : "#a8c4d2";
        ctx.lineWidth = active || open ? 3 : 1;
        ctx.setLineDash(active || open ? [6, 3] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        const angle = (segment.start + segment.end) / 2;
        const radius = (segment.inner + segment.outer) / 2;
        const arcWidth = radius * (segment.end - segment.start) * 0.85;
        ctx.save();
        ctx.translate(selectedView.x + Math.cos(angle) * radius, selectedView.y + Math.sin(angle) * radius);
        const rotation = angle + Math.PI / 2;
        ctx.rotate(rotation + (Math.sin(angle) > 0 ? Math.PI : 0));
        ctx.fillStyle = "#f5f7f5";
        ctx.font = "600 12px 'Space Grotesk', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(labels[index], 0, 0, arcWidth);
        ctx.restore();
      });
    };
    const selectedNode = state.graph.nodes[selectedView.nodeId];
    const currentChord = selectedNode && selectedNode.customChordEnabled !== true
      ? findChordInCatalog(state.catalog, selectedNode.chordName)
      : null;
    const currentChordInFamily = selectedNode && selectedNode.customChordEnabled !== true
      ? findChordInCatalog({ families: [getSelectedChordFamily(state)] }, selectedNode.chordName)
      : null;
    drawSegments(
      geometry.familySegments,
      geometry.familyIndices.map((index) => state.catalog.families[index].name),
      currentChord ? geometry.familyIndices.indexOf(currentChord.familyIndex) : -1,
      "family",
      state.chordFanVisible ? geometry.selectedFamilySegmentIndex : -1,
    );
    drawSegments(
      geometry.chordSegments,
      getSelectedChordFamily(state).chords.map((chord) => chord.full_name),
      currentChordInFamily?.chordIndex ?? -1,
      "chord",
    );
  }
}

function pointerToCanvas(canvas: HTMLCanvasElement, event: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function hitTest(zones: HitZone[], point: { x: number; y: number }): HitZone | null {
  for (let index = zones.length - 1; index >= 0; index -= 1) {
    const zone = zones[index];
    if (zone.kind === "chord" || zone.kind === "family") {
      if (pointInRingSegment(point, zone)) {
        return zone;
      }
      continue;
    }
    const dx = point.x - zone.cx;
    const dy = point.y - zone.cy;
    if (dx * dx + dy * dy <= zone.radius * zone.radius) {
      return zone;
    }
  }
  return null;
}

let stage: WebGlStage | null = null;
let hitZones: HitZone[] = [];
let rafId = 0;
let resizeObserver: ResizeObserver | null = null;
let pressContext: GestureContext | null = null;
let webglUnavailable = false;
const FORCE_CANVAS_RENDERER = true;
let panAnimation: { from: { x: number; y: number }; to: { x: number; y: number }; startMs: number } | null = null;
let modalTriggerKey: string | null = null;

function selectGraphNode(nodeId: number, expandIfSelected = false): void {
  const state = store.getState();
  const node = state.graph.nodes[nodeId];
  if (!node) return;
  const expand = expandIfSelected && nodeId === state.graph.selectedNodeId && state.expandedNodeId !== nodeId;
  const graph = { ...state.graph, selectedNodeId: nodeId };
  const match = findChordInCatalog(state.catalog, node.chordName);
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
  if (expand) {
    const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const diameter = Math.min(rect.width, rect.height) * 0.88;
      if (window.matchMedia("(max-width: 700px)").matches) {
        sceneZoom = 1;
      } else if (diameter > 0) {
        sceneZoom = clamp(Math.min(sceneZoom, (rect.width - 32) / diameter, (rect.height - 110) / diameter), 0.30, 1.85);
      }
      panTowardsNode(canvas, nodeId, 1);
    }
  }
}

function selectFamily(index: number): void {
  const state = store.getState();
  const next = wrapIndex(index, state.catalog.families.length);
  store.setState({
    selectedFamilyIndex: next,
    selectedChordIndex: 0,
    chordFanVisible: true,
    status: `Browsing ${state.catalog.families[next].name} chords`,
  });
}

function cancelAdd(): void {
  store.setState({ chordPickerMode: "change", status: "Addition cancelled. Your loop is unchanged." });
  root.querySelector<HTMLElement>("[data-focus-key='graph-add']")?.focus({ preventScroll: true });
}

function selectChord(index: number): void {
  const state = store.getState();
  const family = getSelectedChordFamily(state);
  const next = wrapIndex(index, family.chords.length);
  const chosen = family.chords[next];
  if (!chosen) return;

  if (!selectedGraphNode(state) || state.chordPickerMode === "add-layer") {
    addInitialNode(chosen.full_name);
    if (state.settings.alwaysPlayChords || !performPlaying) playChordPreview(chosen, { velocity: 1, humanize: false });
    root.querySelector<HTMLElement>(".step-chip.selected")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }

  if (chosen) {
    if (state.settings.alwaysPlayChords || !performPlaying) {
      playChordPreview(chosen, { velocity: 1, humanize: false });
    }
  }

  const updatedGraph = chosen?.full_name
    ? withSelectedNodeChord(state.graph, chosen.full_name)
    : state.graph;

  saveGraph(updatedGraph);
  store.setState({
    selectedChordIndex: next,
    chordFanVisible: true,
    graph: updatedGraph,
    status: `Selected ${chosen?.full_name ?? chosen?.numeral ?? "chord"}`,
  });
  if (chosen?.full_name) {
    appendDebugLog(`[ui] edit node id=${updatedGraph.selectedNodeId} chord="${chosen.full_name}"`);
  }
}

function addNode(nodeId = store.getState().graph.selectedNodeId): void {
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
  // Keep inserted nodes separate even when playback freezes the force layout.
  const predOffset = nodeOffsets[previousSelectedId] ?? { x: 0, y: 0 };
  nodeOffsets[insertedNodeId] = {
    x: predOffset.x + 120,
    y: predOffset.y + (previousCount % 2 === 0 ? 50 : -50),
  };
  nodeVelocities[insertedNodeId] = { vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4 };
  trimNodeOffsets(graph);
  saveGraph(graph);
  const nextCount = graphSequence(graph).length;
  const match = findChordInCatalog(state.catalog, sourceChordName);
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

  const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  if (canvas) {
    centerGraph();
  }
}

function addInitialNode(chosenChordName?: string): void {
  const state = store.getState();
  const isFirst = graphSequence(state.graph).length === 0;
  const sourceNode = state.graph.nodes[state.graph.selectedNodeId];
  const chordName = chosenChordName ?? sourceNode?.chordName ?? getSelectedChord(state).full_name;
  const nodeId = state.graph.nextNodeId;
  const nextNode: GraphNode = {
    id: nodeId,
    type: "chord-selection",
    chordName,
    beatsPerChordOverride: sourceNode?.beatsPerChordOverride ?? null,
    muted: sourceNode?.muted === true,
    waveformOverride: sourceNode?.waveformOverride ?? null,
    effectsOverride: sourceNode?.effectsOverride ?? null,
    bassPresetOverride: sourceNode?.bassPresetOverride ?? null,
    customChordEnabled: !chosenChordName && sourceNode?.customChordEnabled === true,
    customChordInputKind: sourceNode?.customChordInputKind === "midi" ? "midi" : "tones",
    customChordRawInput: sourceNode?.customChordRawInput ?? "",
    customChordTransposeWithCentralTone: sourceNode?.customChordTransposeWithCentralTone === true,
    nextId: nodeId,
  };

  const graph = normalizeGraphHeads({
    ...state.graph,
    selectedNodeId: nodeId,
    nextNodeId: nodeId + 1,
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

  store.setState({
    ...state,
    graph,
    chordPickerMode: "change",
    expandedNodeId: null,
    selectedFamilyIndex: findChordInCatalog(state.catalog, chordName)?.familyIndex ?? state.selectedFamilyIndex,
    selectedChordIndex: findChordInCatalog(state.catalog, chordName)?.chordIndex ?? state.selectedChordIndex,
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

function removeNode(nodeId = store.getState().graph.selectedNodeId): void {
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
  pendingGraphHistoryEntry = graphHistoryEntry(state.graph);
  if (graphSequence(graph).length === 0) stopPerformLoop();
  trimNodeOffsets(graph);
  saveGraph(graph);
  const nextCount = graphSequence(graph).length;
  const selectedNode = graph.nodes[graph.selectedNodeId];
  const match = selectedNode ? findChordInCatalog(state.catalog, selectedNode.chordName) : null;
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
  const match = findChordInCatalog(state.catalog, selectedChord);
  trimNodeOffsets(graph);
  saveGraph(graph);
  store.setState({
    graph,
    expandedNodeId: null,
    chordFanVisible: true,
    selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
    selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
    status: `Selected state/node ${selectedChord || "node"}`,
  });
  appendDebugLog(
    `[ui] cycle selected node -> id=${graph.selectedNodeId} chord="${selectedChord || "node"}"`,
  );
}

function clearWorkspace(): void {
  let state = store.getState();
  if (graphSequence(state.graph).length === 0) return;
  if (!window.confirm("Clear all chords and parallel loops from the workspace? Saved loops will not be deleted.")) return;
  if (activeSavedLoopId === null || currentLoopStateSignature(state) !== activeSavedLoopSignature) {
    const shouldSave = window.confirm("Save the current loop before clearing the workspace?");
    if (shouldSave) {
      if (!saveCurrentLoopState()) return;
      state = store.getState();
    }
  }

  stopPerformLoop();

  const nextLoopName = nextGeneratedLoopName(state.savedLoops);
  const graph = createEmptyGraph();

  for (const key of Object.keys(nodeOffsets)) {
    delete nodeOffsets[Number(key)];
  }
  sceneZoom = 1;
  scenePan = { x: 0, y: 0 };

  saveGraph(graph);
  resetGraphHistory = true;
  store.setState({
    ...state,
    graph,
    chordPickerMode: "change",
    expandedNodeId: null,
    chordFanVisible: false,
    savedLoopSelectedId: null,
    savedLoopDraft: nextLoopName,
    savedLoopsPage: 0,
    settings: { ...state.settings, showSavedLoopsPanel: false },
    status: "Workspace cleared. Choose a chord to start.",
  });
  activeSavedLoopId = null;
  activeSavedLoopSignature = currentLoopStateSignature(store.getState());
  restoreSavedLoopNameFocus = true;
  savedLoopNameCursor = nextLoopName.length;
  appendDebugLog(`[ui] cleared workspace name="${nextLoopName}"`);
}

function buildSavedLoopRecord(state: AppState, id: string, name: string): SavedLoopRecord {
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
      bassPreset: state.settings.bassPreset,
      bassEnabled: state.settings.bassEnabled,
      metronomeEnabled: state.settings.metronomeEnabled,
      metronomeBeat: state.settings.metronomeBeat,
      metronomeSound: state.settings.metronomeSound,
      midiEnabled: state.settings.midiEnabled,
      midiPortId: state.settings.midiPortId,
      midiChannel: state.settings.midiChannel,
      progressionMidiChannel: state.settings.progressionMidiChannel,
      drumsMidiChannel: state.settings.drumsMidiChannel,
      bassMidiChannel: state.settings.bassMidiChannel,
      debugFooterEnabled: state.settings.debugFooterEnabled,
    },
    updatedAt: new Date().toISOString(),
  };
}

function currentSavedLoopDraftValue(state: AppState): string {
  const liveInputValue = root?.querySelector<HTMLInputElement>("input[data-saved-loop-input='name']")?.value;
  if (typeof liveInputValue === "string") {
    return liveInputValue;
  }
  return state.savedLoopDraft;
}

function saveCurrentLoopState(): boolean {
  const state = store.getState();
  const selectedLoop = state.savedLoops.find((loop) => loop.id === state.savedLoopSelectedId) ?? null;
  const draftValue = currentSavedLoopDraftValue(state);
  const rawName = draftValue.trim();
  const name = rawName.length > 0
    ? rawName
    : nextGeneratedLoopName(state.savedLoops, selectedLoop?.id ?? null);
  const conflictingLoop = findSavedLoopByName(state.savedLoops, name, selectedLoop?.id ?? null);

  if (conflictingLoop && !window.confirm(`A saved loop named "${name}" already exists. Overwrite it?`)) {
    restoreSavedLoopNameFocus = true;
    savedLoopNameCursor = name.length;
    return false;
  }

  const targetLoop = conflictingLoop ?? selectedLoop;
  const id = targetLoop?.id ?? `loop-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const nextRecord = buildSavedLoopRecord(state, id, name);
  const savedLoops = [nextRecord, ...state.savedLoops.filter((loop) => loop.id !== id)];
  const pageCount = Math.max(1, Math.ceil(savedLoops.length / SAVED_LOOPS_PAGE_SIZE));

  saveSavedLoops(savedLoops);
  store.setState({
    ...state,
    savedLoops,
    savedLoopSelectedId: id,
    savedLoopDraft: name,
    savedLoopsPage: 0,
    status: `Saved loop ${name}`,
  });
  activeSavedLoopId = id;
  activeSavedLoopSignature = currentLoopStateSignature(store.getState());
  restoreSavedLoopNameFocus = true;
  savedLoopNameCursor = name.length;
  appendDebugLog(`[ui] saved loop id=${id} name="${name}"`);
  return true;
}

function loadSavedLoopState(loopId: string): void {
  const state = store.getState();
  const loop = state.savedLoops.find((entry) => entry.id === loopId);
  if (!loop) {
    return;
  }

  if (shouldPromptToSaveCurrent(state)) {
    const shouldSave = window.confirm("Save current state before loading this loop?");
    if (shouldSave) {
      saveCurrentLoopState();
    }
  }

  stopPerformLoop();

  const settings: AppSettings = {
    ...state.settings,
    ...loop.settings,
    bassEnabled: loop.settings.bassEnabled !== false,
    metronomeEnabled: loop.settings.metronomeEnabled === true,
    metronomeBeat: loop.settings.metronomeBeat === "eighth" ? "eighth" : "quarter",
    metronomeSound: normalizeMetronomeSound(loop.settings.metronomeSound),
    progressionMidiChannel: clamp(Number(loop.settings.progressionMidiChannel) || Number(loop.settings.midiChannel) || 1, 1, 16),
    drumsMidiChannel: clamp(Number(loop.settings.drumsMidiChannel) || 10, 1, 16),
    bassMidiChannel: clamp(Number(loop.settings.bassMidiChannel) || 2, 1, 16),
    showPanel: false,
    showPerformPanel: false,
    showSavedLoopsPanel: false,
    midiPorts: state.settings.midiPorts,
  };
  const catalog = transposeCatalogForCentralTone(CATALOG_TEMPLATE, settings.centralTone);
  const graph = sanitizeLoopGraph(cloneGraph(loop.graph)) ?? createInitialGraph(initialChordName(catalog));
  for (const key of Object.keys(nodeOffsets)) {
    delete nodeOffsets[Number(key)];
  }
  for (const [nodeIdText, offset] of Object.entries(loop.nodeOffsets ?? {})) {
    const nodeId = Number(nodeIdText);
    if (!Number.isFinite(nodeId)) {
      continue;
    }
    nodeOffsets[nodeId] = {
      x: Number(offset?.x) || 0,
      y: Number(offset?.y) || 0,
    };
  }
  trimNodeOffsets(graph);

  sceneZoom = clamp(Number(loop.sceneZoom) || 1, 0.30, 1.85);
  scenePan = {
    x: Number(loop.scenePan?.x) || 0,
    y: Number(loop.scenePan?.y) || 0,
  };

  const selectedFamilyIndex = clamp(loop.selectedFamilyIndex, 0, Math.max(0, catalog.families.length - 1));
  const selectedChordIndex = clamp(
    loop.selectedChordIndex,
    0,
    Math.max(0, (catalog.families[selectedFamilyIndex]?.chords.length ?? 1) - 1),
  );

  saveSettings(settings);
  saveGraph(graph);
  const nextState: AppState = {
    ...state,
    catalog,
    graph,
    chordPickerMode: "change",
    expandedNodeId: null,
    settings,
    selectedFamilyIndex,
    selectedChordIndex,
    chordFanVisible: loop.chordFanVisible,
    savedLoopSelectedId: loop.id,
    savedLoopDraft: loop.name,
    savedLoopsPage: clamp(
      Math.floor(state.savedLoops.findIndex((entry) => entry.id === loop.id) / SAVED_LOOPS_PAGE_SIZE),
      0,
      Math.max(0, Math.ceil(state.savedLoops.length / SAVED_LOOPS_PAGE_SIZE) - 1),
    ),
    status: `Loaded loop ${loop.name}`,
  };
  resetGraphHistory = true;
  store.setState(nextState);
  activeSavedLoopId = loop.id;
  activeSavedLoopSignature = currentLoopStateSignature(store.getState());
  appendDebugLog(`[ui] loaded loop id=${loop.id} name="${loop.name}"`);
}

function redrawCanvasOnly(canvas: HTMLCanvasElement, options?: { preserveOverlay?: boolean }): void {
  void canvas;
  void options;
  forceSettled = false;
  requestSceneFrame();
}

function paintScene(canvas: HTMLCanvasElement): void {
  sceneFrameTime = performance.now();
  const state = store.getState();
  const rect = canvas.getBoundingClientRect();
  const layout = buildLayout(rect.width, rect.height);
  const geometry = buildSceneGeometry(state, layout);
  hitZones = buildHitZones(layout, geometry, state);
  drawFallback2d(canvas, layout, geometry, state);

  const overlayEl = root.querySelector<HTMLElement>(".overlay");
  if (overlayEl) {
    overlayEl.innerHTML = "";
    overlayEl.style.transform = "none";
  }
}

function bindCornerControls(shell: HTMLElement): void {
  shell.querySelectorAll<HTMLButtonElement>("[data-panel-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.panelToggle === "progression") progressionOpen = !progressionOpen;
      else chordNotesOpen = !chordNotesOpen;
      saveChordPanelPreferences();
      render();
    });
  });
  updateChordNotes();
  shell.querySelectorAll<HTMLElement>(".steps-scroll, .chords-scroll").forEach((list) => {
    list.addEventListener("wheel", (event) => {
      if (event.ctrlKey || event.shiftKey || event.deltaX !== 0 || event.deltaY === 0) return;
      const previous = list.scrollLeft;
      const multiplier = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? list.clientWidth : 1;
      list.scrollLeft += event.deltaY * multiplier;
      if (list.scrollLeft !== previous) event.preventDefault();
    }, { passive: false });
  });

  shell.querySelectorAll<HTMLButtonElement>("button[data-action='settings']").forEach((button) => {
    button.addEventListener("click", () => {
      modalTriggerKey = button.dataset.focusKey ?? null;
      const state = store.getState();
      updateSettings({ showPanel: true }, "Key and MIDI settings opened");
      if (state.settings.midiEnabled) void refreshMidiPorts();
    });
  });

  shell.querySelector<HTMLButtonElement>("button[data-action='add-initial']")?.addEventListener("click", () => {
    progressionOpen = true;
    store.setState({ chordPickerMode: "add-layer", status: "Choose the first chord of your new parallel loop." });
    root.querySelector<HTMLElement>("[data-chord-index]")?.focus();
  });
  shell.querySelectorAll<HTMLButtonElement>("button[data-action='start-loop']").forEach((button) => {
    button.addEventListener("click", () => {
      const state = store.getState();
      const chord = state.catalog.families[0]?.chords[0];
      if (!chord) {
        store.setState({ status: "Unable to start: no starting chord is available." });
        return;
      }
      addInitialNode(chord.full_name);
      if (state.settings.alwaysPlayChords || !performPlaying) playChordPreview(chord, { velocity: 1, humanize: false });
      const target = state.graphFullView
        ? root.querySelector<HTMLElement>("[data-focus-key='graph-add']")
        : root.querySelector<HTMLElement>(".step-chip.selected") ?? root.querySelector<HTMLElement>("[data-focus-key='toggle-progression']");
      target?.focus({ preventScroll: true });
    });
  });
  shell.querySelectorAll<HTMLButtonElement>("button[data-action='add']").forEach((button) => {
    button.addEventListener("click", () => addNode());
  });
  shell.querySelector<HTMLButtonElement>("button[data-action='clear-workspace']")?.addEventListener("click", clearWorkspace);
  shell.querySelector<HTMLButtonElement>("button[data-action='cancel-add']")?.addEventListener("click", cancelAdd);
  shell.querySelectorAll<HTMLButtonElement>("button[data-action='remove']").forEach((button) => {
    button.addEventListener("click", () => removeNode());
  });
  shell.querySelector<HTMLButtonElement>("button[data-action='undo']")?.addEventListener("click", () => restoreGraphHistory("undo"));
  shell.querySelector<HTMLButtonElement>("button[data-action='redo']")?.addEventListener("click", () => restoreGraphHistory("redo"));
  shell.querySelector<HTMLButtonElement>("button[data-action='edit-node']")?.addEventListener("click", () => {
    modalTriggerKey = "edit-node";
    openNodeTimingPanel(store.getState().graph.selectedNodeId);
  });
  shell.querySelectorAll<HTMLButtonElement>("button[data-action='perform-options']").forEach((button) => {
    button.addEventListener("click", () => {
      modalTriggerKey = button.dataset.focusKey ?? null;
      updateSettings({ showPerformPanel: true }, "Sound and rhythm opened");
    });
  });
  shell.querySelector<HTMLSelectElement>("select[data-action='family']")?.addEventListener("change", (event) => {
    selectFamily(Number((event.currentTarget as HTMLSelectElement).value));
  });
  shell.querySelectorAll<HTMLButtonElement>("button[data-chord-index]").forEach((button) => {
    button.addEventListener("click", () => selectChord(Number(button.dataset.chordIndex)));
  });
  shell.querySelectorAll<HTMLButtonElement>("button[data-node-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const nodeId = Number(button.dataset.nodeId);
      selectGraphNode(nodeId);
      const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
      if (canvas) panTowardsNode(canvas, nodeId, 1);
    });
  });

  shell.querySelector<HTMLButtonElement>("button[data-action='recenter']")?.addEventListener("click", centerGraph);
  shell.querySelector<HTMLButtonElement>("button[data-action='full-view']")?.addEventListener("click", () => {
    store.setState({ graphFullView: !store.getState().graphFullView });
    centerGraph();
  });

  shell.querySelector<HTMLButtonElement>("button[data-action='saved-loops']")?.addEventListener("click", () => {
    modalTriggerKey = "saved";
    const state = store.getState();
    const selectedLoop = state.savedLoops.find((loop) => loop.id === state.savedLoopSelectedId);
    let nextDraft = state.savedLoopDraft;
    if (selectedLoop) {
      nextDraft = selectedLoop.name;
      store.setState({
        ...state,
        savedLoopDraft: nextDraft,
      });
    } else if (!state.savedLoopDraft.trim()) {
      nextDraft = nextGeneratedLoopName(state.savedLoops);
      store.setState({
        ...state,
        savedLoopDraft: nextDraft,
      });
    }
    restoreSavedLoopNameFocus = true;
    savedLoopNameCursor = nextDraft.length;
    updateSettings({ showSavedLoopsPanel: true }, "Saved loops opened");
  });

  shell.querySelector<HTMLButtonElement>("button[data-action='perform']")?.addEventListener("click", () => {
    if (performPlaying) {
      stopPerformLoop();
      store.setState({ status: "Loop paused" });
    } else {
      const metronomeWasEnabled = store.getState().settings.metronomeEnabled;
      startPerformLoop({ resetCursor: true });
      if (!metronomeWasEnabled || store.getState().settings.metronomeEnabled) {
        store.setState({ status: "Playing loop" });
      }
    }
  });
}

function bindSettingsPanel(shell: HTMLElement): void {
  shell.querySelectorAll<HTMLElement>("[data-settings-action='close']").forEach((element) => {
    element.addEventListener("click", () => {
      updateSettings({ showPanel: false }, "Settings closed");
    });
  });

  const toneSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='central-tone']");
  toneSelect?.addEventListener("change", () => {
    updateSettings({ centralTone: normalizeCentralTone(toneSelect.value) }, `Central tone set to ${toneSelect.value}`);
  });

  const midiEnabledToggle = shell.querySelector<HTMLInputElement>("input[data-setting='midi-enabled']");
  midiEnabledToggle?.addEventListener("change", async () => {
    const enabled = midiEnabledToggle.checked;
    if (!enabled) {
      appendDebugLog("[midi] MIDI disabled by user");
      updateSettings({ midiEnabled: false }, "MIDI disabled");
      return;
    }

    updateSettings({ midiEnabled: true }, "Enabling MIDI...");

    await refreshMidiPorts();
    const access = await ensureMidiAccess();
    if (!access) {
      appendDebugLog("[midi] MIDI enable failed: Web MIDI access unavailable");
      updateSettings({ midiEnabled: false }, midiUnavailableStatusMessage());
      return;
    }

    const latest = store.getState();
    if (latest.settings.midiPorts.length === 0) {
      appendDebugLog("[midi] MIDI enable failed: no output ports found");
      updateSettings({ midiEnabled: false }, "No MIDI output ports found");
      return;
    }

    appendDebugLog(`[midi] MIDI enabled with port ${latest.settings.midiPortId || "(first available)"}`);
    updateSettings({ midiEnabled: true }, "MIDI enabled");
  });

  const midiPortSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='midi-port']");
  midiPortSelect?.addEventListener("change", () => {
    updateSettings({ midiPortId: midiPortSelect.value }, "MIDI port updated");
  });

  const progressionMidiChannelSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='progression-midi-channel']");
  progressionMidiChannelSelect?.addEventListener("change", () => {
    const channel = clamp(Number(progressionMidiChannelSelect.value) || 1, 1, 16);
    updateSettings({ midiChannel: channel, progressionMidiChannel: channel }, `Progression MIDI channel set to ${channel}`);
  });
  const drumsMidiChannelSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='drums-midi-channel']");
  drumsMidiChannelSelect?.addEventListener("change", () => {
    const channel = clamp(Number(drumsMidiChannelSelect.value) || 10, 1, 16);
    updateSettings({ drumsMidiChannel: channel }, `Drums / metronome MIDI channel set to ${channel}`);
  });
  const bassMidiChannelSelect = shell.querySelector<HTMLSelectElement>("select[data-setting='bass-midi-channel']");
  bassMidiChannelSelect?.addEventListener("change", () => {
    const channel = clamp(Number(bassMidiChannelSelect.value) || 2, 1, 16);
    updateSettings({ bassMidiChannel: channel }, `Bass MIDI channel set to ${channel}`);
  });

  const debugToggle = shell.querySelector<HTMLInputElement>("input[data-setting='debug-footer-enabled']");
  debugToggle?.addEventListener("change", () => {
    const enabled = debugToggle.checked;
    updateSettings({ debugFooterEnabled: enabled }, enabled ? "Debug footer enabled" : "Debug footer disabled");
  });

  const alwaysPlayToggle = shell.querySelector<HTMLInputElement>("input[data-setting='always-play-chords']");
  alwaysPlayToggle?.addEventListener("change", () => {
    const enabled = alwaysPlayToggle.checked;
    updateSettings({ alwaysPlayChords: enabled }, enabled ? "Always play chords on" : "Always play chords off");
  });
}

function bindDebugFooter(shell: HTMLElement): void {
  shell.querySelector<HTMLButtonElement>("button[data-debug-action='enable']")?.addEventListener("click", () => {
    updateSettings({ debugFooterEnabled: true, debugFooterCollapsed: false }, "Debug console enabled");
  });
  shell.querySelector<HTMLButtonElement>("button[data-debug-action='disable']")?.addEventListener("click", () => {
    updateSettings({ debugFooterEnabled: false }, "Debug console disabled");
  });
  shell.querySelector<HTMLButtonElement>("button[data-debug-action='collapse']")?.addEventListener("click", () => {
    const collapsed = !store.getState().settings.debugFooterCollapsed;
    updateSettings({ debugFooterCollapsed: collapsed }, collapsed ? "Debug console collapsed" : "Debug console expanded");
  });

  const debugLog = shell.querySelector<HTMLElement>("[data-debug-log]");
  if (debugLog) {
    debugLog.scrollTop = debugLog.scrollHeight;
  }

  const input = shell.querySelector<HTMLInputElement>("input[data-debug-input]");
  if (input) {
    input.addEventListener("input", () => {
      debugFooterDraft = input.value;
    });

    input.addEventListener("focus", () => {
      restoreDebugInputFocus = true;
    });

    input.addEventListener("blur", () => {
      restoreDebugInputFocus = false;
      debugFooterDraft = input.value;
    });

    if (restoreDebugInputFocus) {
      input.focus();
      const cursor = input.value.length;
      input.setSelectionRange(cursor, cursor);
      restoreDebugInputFocus = false;
    }
  }

  const form = shell.querySelector<HTMLFormElement>("form[data-debug-form]");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = (input?.value ?? "").trim();
    if (!value) {
      return;
    }

    restoreDebugInputFocus = true;
    debugFooterDraft = "";
    appendDebugLog(`[input] ${value}`);
    if (input) {
      input.value = "";
    }
  });
}

function bindPerformPanel(shell: HTMLElement): void {
  shell.querySelectorAll<HTMLElement>("[data-perform-action='close']").forEach((element) => {
    element.addEventListener("click", () => {
      updateSettings({ showPerformPanel: false }, "Perform options closed");
    });
  });

  shell.querySelector<HTMLButtonElement>("[data-perform-action='toggle-bass']")?.addEventListener("click", () => {
    const bassEnabled = !store.getState().settings.bassEnabled;
    updateSettings({ bassEnabled }, `Global bass ${bassEnabled ? "on" : "off"}`);
  });
  shell.querySelector<HTMLButtonElement>("[data-perform-action='toggle-metronome']")?.addEventListener("click", () => {
    const metronomeEnabled = !store.getState().settings.metronomeEnabled;
    updateSettings({ metronomeEnabled }, `Metronome ${metronomeEnabled ? "on" : "off"}`);
  });
  const metronomeBeatSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='metronome-beat']");
  metronomeBeatSelect?.addEventListener("change", () => {
    const metronomeBeat = metronomeBeatSelect.value === "eighth" ? "eighth" : "quarter";
    updateSettings({ metronomeBeat }, `Metronome set to ${metronomeBeat} notes`);
  });
  const metronomeSoundSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='metronome-sound']");
  metronomeSoundSelect?.addEventListener("change", () => {
    const metronomeSound = normalizeMetronomeSound(metronomeSoundSelect.value);
    updateSettings({ metronomeSound }, `Metronome sound set to ${metronomeSoundSelect.selectedOptions[0].textContent}`);
  });

  const bpmInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='bpm']");
  const bpmLabel = shell.querySelector<HTMLElement>("[data-live-label='bpm']");
  bpmInput?.addEventListener("input", () => {
    const bpm = normalizeBpm(bpmInput.value);
    if (bpmLabel) {
      bpmLabel.textContent = `BPM (${bpm})`;
    }
    updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
  });

  const beatsPerChordSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='beats-per-chord']");
  beatsPerChordSelect?.addEventListener("change", () => {
    const beatsPerChord = normalizeBeatsPerChord(beatsPerChordSelect.value);
    updateSettings({ beatsPerChord }, `Beats per chord set to ${beatsPerChord}`);
  });

  const toneSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='central-tone']");
  toneSelect?.addEventListener("change", () => {
    updateSettings({ centralTone: normalizeCentralTone(toneSelect.value) }, `Central tone set to ${toneSelect.value}`);
  });

  const timeSignatureSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='time-signature']");
  timeSignatureSelect?.addEventListener("change", () => {
    const timeSignature = normalizeTimeSignature(timeSignatureSelect.value);
    updateSettings({ timeSignature }, `Time signature set to ${timeSignature}`);
  });

  const swingInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='swing']");
  const swingLabel = shell.querySelector<HTMLElement>("[data-live-label='swing']");
  swingInput?.addEventListener("input", () => {
    const swing = normalizeSwing(swingInput.value);
    if (swingLabel) {
      swingLabel.textContent = `Swing (${swing}%)`;
    }
    updateSettings({ swing }, `Swing set to ${swing}%`);
  });

  const humanizeInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='humanize-amount']");
  const humanizeLabel = shell.querySelector<HTMLElement>("[data-live-label='humanize-amount']");
  humanizeInput?.addEventListener("input", () => {
    const humanizeAmount = normalizeHumanizeAmount(humanizeInput.value);
    if (humanizeLabel) {
      humanizeLabel.textContent = `Humanize (${humanizeAmount}%)`;
    }
    updateSettings({ humanizeAmount }, `Humanize set to ${humanizeAmount}%`);
  });

  const accentInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='accent-strength']");
  const accentLabel = shell.querySelector<HTMLElement>("[data-live-label='accent-strength']");
  accentInput?.addEventListener("input", () => {
    const accentStrength = normalizeAccentStrength(accentInput.value);
    if (accentLabel) {
      accentLabel.textContent = `Accent Strength (${accentStrength}%)`;
    }
    updateSettings({ accentStrength }, `Accent strength set to ${accentStrength}%`);
  });

  const layerWidthInput = shell.querySelector<HTMLInputElement>("input[data-perform-setting='layer-width']");
  const layerWidthLabel = shell.querySelector<HTMLElement>("[data-live-label='layer-width']");
  layerWidthInput?.addEventListener("input", () => {
    const layerWidth = normalizeLayerWidth(layerWidthInput.value);
    if (layerWidthLabel) {
      layerWidthLabel.textContent = `Layer Width (${layerWidth}%)`;
    }
    updateSettings({ layerWidth }, `Layer width set to ${layerWidth}%`);
  });

  const waveformSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='waveform']");
  waveformSelect?.addEventListener("change", () => {
    const waveform = normalizeWaveform(waveformSelect.value);
    updateSettings({ waveform }, `Waveform set to ${waveform}`);
  });

  const effectsSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='effects']");
  effectsSelect?.addEventListener("change", () => {
    const effects = normalizeEffects(effectsSelect.value);
    updateSettings({ effects }, `Effects set to ${effects}`);
  });

  const bassPresetSelect = shell.querySelector<HTMLSelectElement>("select[data-perform-setting='bass-preset']");
  bassPresetSelect?.addEventListener("change", () => {
    const bassPreset = normalizeBassPreset(bassPresetSelect.value);
    updateSettings({ bassPreset }, `Bass set to ${BASS_PRESET_LABELS[bassPreset]}`);
  });
}

function openNodeTimingPanel(nodeId: number): void {
  const state = store.getState();
  store.setState({
    ...state,
    chordPickerMode: "change",
    nodeTimingModalNodeId: nodeId,
    settings: {
      ...state.settings,
      showNodeTimingPanel: true,
    },
    status: `Opened chord details for ${state.graph.nodes[nodeId]?.chordName ?? "chord"}`,
  });
}

function closeNodeTimingPanel(): void {
  const state = store.getState();
  const activeNodeId = state.nodeTimingModalNodeId;
  if (activeNodeId !== null) {
    delete nodeTimingCustomChordDrafts[activeNodeId];
  }
  restoreNodeTimingChordInputFocus = false;
  nodeTimingChordInputCursor = 0;
  nodeTimingChordInputSelectionEnd = 0;
  nodeTimingChordInputSelectionDirection = "none";
  store.setState({
    ...state,
    nodeTimingModalNodeId: null,
    settings: {
      ...state.settings,
      showNodeTimingPanel: false,
    },
    status: "Chord details closed",
  });
}

function effectiveNodeChordLabel(state: AppState, node: GraphNode): string {
  const customPlayback = resolveNodeCustomPlaybackData(state, node);
  return customPlayback?.tonesText ?? node.chordName;
}

function nodeTimingDraftInputValue(state: AppState, node: GraphNode): string {
  const draft = nodeTimingCustomChordDrafts[node.id];
  if (typeof draft === "string") {
    return draft;
  }
  const storedRaw = node.customChordRawInput ?? "";
  if (storedRaw.trim().length > 0) {
    return storedRaw;
  }
  return defaultCustomChordInputFromNode(state, node);
}

function bindNodeTimingPanel(shell: HTMLElement): void {
  const updateNode = (nodeId: number, updater: (node: GraphNode) => GraphNode, status?: string): void => {
    const state = store.getState();
    const node = state.graph.nodes[nodeId];
    if (!node) {
      return;
    }
    const graph = {
      ...state.graph,
      nodes: {
        ...state.graph.nodes,
        [nodeId]: updater(node),
      },
    };
    saveGraph(graph);
    store.setState({
      ...state,
      graph,
      status: status ?? state.status,
    });
  };

  shell.querySelectorAll<HTMLElement>("[data-node-timing-action='close']").forEach((element) => {
    element.addEventListener("click", () => {
      closeNodeTimingPanel();
    });
  });

  const nodeSelect = shell.querySelector<HTMLSelectElement>("select[data-node-timing-setting='node-id']");
  nodeSelect?.addEventListener("change", () => {
    const nodeId = Number(nodeSelect.value);
    if (!Number.isFinite(nodeId)) {
      return;
    }
    const state = store.getState();
    store.setState({
      ...state,
      nodeTimingModalNodeId: nodeId,
      status: `Editing ingredients for ${state.graph.nodes[nodeId]?.chordName ?? "node"}`,
    });
  });

  const sourceSelect = shell.querySelector<HTMLSelectElement>("select[data-node-timing-setting='chord-source']");
  sourceSelect?.addEventListener("change", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const node = state.graph.nodes[nodeId];
    if (!node) {
      return;
    }
    const enabled = sourceSelect.value === "custom";
    const nextRawInput = enabled
      ? nodeTimingDraftInputValue(state, node)
      : (node.customChordRawInput ?? "");
    nodeTimingCustomChordDrafts[nodeId] = nextRawInput;
    const parsed = parseNodeCustomChord({
      ...node,
      customChordEnabled: enabled,
      customChordRawInput: nextRawInput,
    }, state.settings.centralTone);
    updateNode(nodeId, (node) => ({
      ...node,
      customChordEnabled: enabled,
      customChordRawInput: parsed ? nextRawInput : (node.customChordRawInput ?? ""),
      customChordInputKind: parsed?.kind ?? node.customChordInputKind,
      customChordTransposeWithCentralTone: node.customChordTransposeWithCentralTone === true,
    }), enabled ? "Custom chord enabled for node" : "Catalog chord restored for node");
    appendDebugLog(`[ui] edit node id=${nodeId} customSource=${enabled ? "custom" : "catalog"}`);
  });

  const mutedToggle = shell.querySelector<HTMLInputElement>("input[data-node-timing-setting='muted']");
  mutedToggle?.addEventListener("change", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    updateNode(nodeId, (node) => ({
      ...node,
      muted: mutedToggle.checked,
    }), mutedToggle.checked ? "Node muted" : "Node unmuted");
    appendDebugLog(`[ui] edit node id=${nodeId} muted=${mutedToggle.checked}`);
  });

  const transposeToggle = shell.querySelector<HTMLInputElement>("input[data-node-timing-setting='custom-transpose']");
  transposeToggle?.addEventListener("change", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    updateNode(nodeId, (node) => ({
      ...node,
      customChordTransposeWithCentralTone: transposeToggle.checked,
    }), transposeToggle.checked ? "Custom chord transpose enabled" : "Custom chord transpose disabled");
    appendDebugLog(`[ui] edit node id=${nodeId} customTranspose=${transposeToggle.checked}`);
  });

  const waveformSelect = shell.querySelector<HTMLSelectElement>("select[data-node-timing-setting='waveform-override']");
  waveformSelect?.addEventListener("change", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const override = waveformSelect.value === "inherit" ? null : normalizeWaveform(waveformSelect.value);
    updateNode(nodeId, (node) => ({
      ...node,
      waveformOverride: override,
    }), override === null ? "Node waveform now inherits global setting" : `Node waveform set to ${override}`);
    appendDebugLog(`[ui] edit node id=${nodeId} waveform=${override ?? "inherit"}`);
  });

  const effectsSelect = shell.querySelector<HTMLSelectElement>("select[data-node-timing-setting='effects-override']");
  effectsSelect?.addEventListener("change", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const override = effectsSelect.value === "inherit" ? null : normalizeEffects(effectsSelect.value);
    updateNode(nodeId, (node) => ({
      ...node,
      effectsOverride: override,
    }), override === null ? "Node effects now inherit global setting" : `Node effects set to ${override}`);
    appendDebugLog(`[ui] edit node id=${nodeId} effects=${override ?? "inherit"}`);
  });

  const bassSelect = shell.querySelector<HTMLSelectElement>("select[data-node-timing-setting='bass-override']");
  bassSelect?.addEventListener("change", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const override = bassSelect.value === "inherit" ? null : normalizeBassPreset(bassSelect.value);
    updateNode(nodeId, (node) => ({
      ...node,
      bassPresetOverride: override,
    }), override === null ? "Node bass now inherits global setting" : `Node bass set to ${BASS_PRESET_LABELS[override]}`);
    appendDebugLog(`[ui] edit node id=${nodeId} bass=${override ?? "inherit"}`);
  });

  const customInput = shell.querySelector<HTMLInputElement>("input[data-node-timing-input='custom-chord']");
  const captureCustomInputSelection = (): void => {
    if (!customInput) {
      return;
    }
    nodeTimingChordInputCursor = customInput.selectionStart ?? customInput.value.length;
    nodeTimingChordInputSelectionEnd = customInput.selectionEnd ?? nodeTimingChordInputCursor;
    nodeTimingChordInputSelectionDirection = customInput.selectionDirection ?? "none";
  };

  customInput?.addEventListener("input", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const node = state.graph.nodes[nodeId];
    if (!node || node.customChordEnabled !== true) {
      return;
    }
    const rawInput = customInput.value;
    nodeTimingCustomChordDrafts[nodeId] = rawInput;
    restoreNodeTimingChordInputFocus = true;
    captureCustomInputSelection();
    const draftNode: GraphNode = {
      ...node,
      customChordRawInput: rawInput,
    };
    const parsedDraft = parseNodeCustomChord(draftNode, state.settings.centralTone);
    if (!parsedDraft) {
      return;
    }
    updateNode(nodeId, (currentNode) => ({
      ...currentNode,
      customChordRawInput: rawInput,
      customChordInputKind: parsedDraft.kind,
    }), `Custom chord ready: ${parsedDraft.tonesText}`
    );
    appendDebugLog(`[ui] edit node id=${nodeId} customChord="${parsedDraft.tonesText}"`);
  });

  customInput?.addEventListener("focus", () => {
    restoreNodeTimingChordInputFocus = true;
    captureCustomInputSelection();
  });

  customInput?.addEventListener("keyup", captureCustomInputSelection);
  customInput?.addEventListener("click", captureCustomInputSelection);

  customInput?.addEventListener("blur", (event) => {
    const focusEvent = event as FocusEvent;
    const nextTarget = focusEvent.relatedTarget;
    if (nextTarget instanceof HTMLElement && nextTarget.closest(".node-timing-modal")) {
      restoreNodeTimingChordInputFocus = false;
    }
    captureCustomInputSelection();
  });

  if (customInput && restoreNodeTimingChordInputFocus) {
    customInput.focus();
    const start = clamp(nodeTimingChordInputCursor, 0, customInput.value.length);
    const end = clamp(nodeTimingChordInputSelectionEnd, start, customInput.value.length);
    customInput.setSelectionRange(start, end, nodeTimingChordInputSelectionDirection);
  }

  const makeHeadButton = shell.querySelector<HTMLButtonElement>("button[data-node-timing-action='make-head']");
  makeHeadButton?.addEventListener("click", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const node = state.graph.nodes[nodeId];
    if (!node) {
      return;
    }
    const graph = setNodeAsGraphHead(state.graph, nodeId);
    saveGraph(graph);
    store.setState({
      ...state,
      graph,
      status: `Set ${node.chordName} as initial state`,
    });
    appendDebugLog(`[ui] set initial id=${nodeId} chord="${node.chordName}" (modal)`);
  });

  const timingSelect = shell.querySelector<HTMLSelectElement>("select[data-node-timing-setting='beats-override']");
  timingSelect?.addEventListener("change", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const node = state.graph.nodes[nodeId];
    if (!node) {
      return;
    }
    const override = timingSelect.value === "inherit"
      ? null
      : normalizeNodeBeatsOverride(Number(timingSelect.value));
    const nextNode: GraphNode = {
      ...node,
      beatsPerChordOverride: override,
    };
    const graph = {
      ...state.graph,
      nodes: {
        ...state.graph.nodes,
        [nodeId]: nextNode,
      },
    };
    saveGraph(graph);
    store.setState({
      ...state,
      graph,
      status: override === null
        ? `Node ${node.chordName} now inherits global beats`
        : `Node ${node.chordName} timing set to ${bpcLabel(override)}`,
    });
    appendDebugLog(
      `[ui] node timing id=${nodeId} chord="${node.chordName}" override=${override === null ? "inherit" : override}`,
    );
  });

  const testChordButton = shell.querySelector<HTMLButtonElement>("button[data-node-timing-action='test-chord']");
  testChordButton?.addEventListener("click", () => {
    const state = store.getState();
    const nodeId = state.nodeTimingModalNodeId;
    if (nodeId === null) {
      return;
    }
    const node = state.graph.nodes[nodeId];
    if (!node) {
      return;
    }
    if (node.muted === true) {
      store.setState({
        ...state,
        status: "Node is muted",
      });
      return;
    }
    const nodeWaveform = effectiveWaveformForNode(state, node);
    const nodeEffects = effectiveEffectsForNode(state, node);
    const customPlayback = resolveNodeCustomPlaybackData(state, node);
    if (customPlayback) {
      playChordPreview({ full_name: node.chordName || customPlayback.label }, {
        pulseNodeId: nodeId,
        midiNotesOverride: customPlayback.midiNotes,
        tonesTextOverride: customPlayback.tonesText,
        labelOverride: customPlayback.label,
        familyNameOverride: "Custom",
        waveformOverride: nodeWaveform,
        effectsOverride: nodeEffects,
      });
      store.setState({
        ...state,
        status: `Tested ${customPlayback.label}`,
      });
      return;
    }

    const match = findChordInCatalog(state.catalog, node.chordName);
    const chord = match ? state.catalog.families[match.familyIndex]?.chords[match.chordIndex] : null;
    if (chord) {
      playChordPreview(chord, {
        pulseNodeId: nodeId,
        waveformOverride: nodeWaveform,
        effectsOverride: nodeEffects,
      });
      store.setState({
        ...state,
        status: `Tested catalog chord ${chord.full_name}`,
      });
      return;
    }

    store.setState({
      ...state,
      status: "No valid chord available to test for this node",
    });
  });
}

function bindSavedLoopsPanel(shell: HTMLElement): void {
  shell.querySelectorAll<HTMLElement>("[data-saved-loops-action='close']").forEach((element) => {
    element.addEventListener("click", () => {
      updateSettings({ showSavedLoopsPanel: false }, "Saved loops closed");
    });
  });

  const nameInput = shell.querySelector<HTMLInputElement>("input[data-saved-loop-input='name']");
  nameInput?.addEventListener("input", () => {
    const state = store.getState();
    restoreSavedLoopNameFocus = true;
    savedLoopNameCursor = nameInput.selectionStart ?? nameInput.value.length;
    store.setState({
      ...state,
      savedLoopDraft: nameInput.value,
    });
  });

  nameInput?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") {
      return;
    }
    event.preventDefault();
    saveCurrentLoopState();
  });

  if (nameInput && restoreSavedLoopNameFocus) {
    nameInput.focus();
    const cursor = clamp(savedLoopNameCursor, 0, nameInput.value.length);
    nameInput.setSelectionRange(cursor, cursor);
    restoreSavedLoopNameFocus = false;
  }

  const saveButton = shell.querySelector<HTMLButtonElement>("button[data-saved-loops-action='save']");
  saveButton?.addEventListener("click", () => {
    saveCurrentLoopState();
  });

  const resetButton = shell.querySelector<HTMLButtonElement>("button[data-saved-loops-action='reset-state']");
  resetButton?.addEventListener("click", () => {
    clearWorkspace();
  });

  shell.querySelectorAll<HTMLButtonElement>("button[data-saved-loop-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const loopId = button.dataset.savedLoopId ?? "";
      if (!loopId) {
        return;
      }
      loadSavedLoopState(loopId);
    });
  });

  shell.querySelectorAll<HTMLButtonElement>("button[data-saved-loops-page]").forEach((button) => {
    button.addEventListener("click", () => {
      const requestedPage = Number(button.dataset.savedLoopsPage ?? 0);
      const state = store.getState();
      const pageCount = Math.max(1, Math.ceil(state.savedLoops.length / SAVED_LOOPS_PAGE_SIZE));
      store.setState({
        ...state,
        savedLoopsPage: clamp(requestedPage, 0, pageCount - 1),
      });
      restoreSavedLoopNameFocus = true;
      savedLoopNameCursor = state.savedLoopDraft.length;
    });
  });
}

function bindCanvasInteractions(canvas: HTMLCanvasElement): void {
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    panAnimation = null;
    const rect = canvas.getBoundingClientRect();
    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    const oldZoom = sceneZoom;
    const zoomDirection = event.deltaY > 0 ? -0.06 : 0.06;
    const newZoom = clamp(sceneZoom + zoomDirection, 0.30, 1.85);
    if (newZoom === oldZoom) {
      return;
    }

    // Keep the content under the cursor stable while zooming.
    const centerX = rect.width * 0.5 + scenePan.x;
    const centerY = rect.height * 0.5 + scenePan.y;
    const ratio = newZoom / oldZoom;
    scenePan.x += (pointerX - centerX) * (1 - ratio);
    scenePan.y += (pointerY - centerY) * (1 - ratio);

    sceneZoom = newZoom;
    saveInteractionState();
    redrawCanvasOnly(canvas);
  }, { passive: false });

  const activePointers = new Map<number, { x: number; y: number }>();
  let prevPinchDist = 0;

  canvas.addEventListener("pointerdown", (event) => {
    panAnimation = null;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (activePointers.size === 2) {
      // Second finger landed — start pinch, cancel any ongoing single-pointer gesture.
      const pts = [...activePointers.values()];
      prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (pressContext) {
        if (pressContext.longPressTimer !== null) window.clearTimeout(pressContext.longPressTimer);
        forcePinnedNodeId = null;
        if (canvas.hasPointerCapture(pressContext.pointerId)) {
          canvas.releasePointerCapture(pressContext.pointerId);
        }
        pressContext = null;
      }
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    const point = pointerToCanvas(canvas, event);
    const hit = hitTest(hitZones, point);
    const startedOnCenter = hit?.kind === "center";
    const draggingGraphNode = hit?.kind === "graph-node" || startedOnCenter;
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
        openNodeTimingPanel(nodeId);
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
        const newZoom = clamp(sceneZoom * factor, 0.30, 1.85);
        const rect = canvas.getBoundingClientRect();
        const midX = (pts[0].x + pts[1].x) * 0.5 - rect.left;
        const midY = (pts[0].y + pts[1].y) * 0.5 - rect.top;
        const centerX = rect.width * 0.5 + scenePan.x;
        const centerY = rect.height * 0.5 + scenePan.y;
        const ratio = newZoom / sceneZoom;
        scenePan.x += (midX - centerX) * (1 - ratio);
        scenePan.y += (midY - centerY) * (1 - ratio);
        sceneZoom = newZoom;
        redrawCanvasOnly(canvas);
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
      forcePinnedNodeId = nodeId;
      nodeVelocities[nodeId] = { vx: 0, vy: 0 };
      const nodeOffset = nodeOffsets[nodeId] ?? { x: 0, y: 0 };
      const deltaX = event.clientX - pressContext.lastX;
      const deltaY = event.clientY - pressContext.lastY;
      nodeOffsets[nodeId] = {
        x: nodeOffset.x + deltaX / sceneZoom,
        y: nodeOffset.y + deltaY / sceneZoom,
      };
      pressContext.lastX = event.clientX;
      pressContext.lastY = event.clientY;
      redrawCanvasOnly(canvas);
    } else if (pressContext.mode === "pan") {
      const deltaX = event.clientX - pressContext.lastX;
      const deltaY = event.clientY - pressContext.lastY;
      scenePan.x += deltaX;
      scenePan.y += deltaY;
      pressContext.lastX = event.clientX;
      pressContext.lastY = event.clientY;
      redrawCanvasOnly(canvas);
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
      forcePinnedNodeId = null;
      const draggedNodeId = pressContext.targetNodeId;
      if (draggedNodeId !== null && pressContext.moved) {
        const finalOffset = nodeOffsets[draggedNodeId] ?? { x: 0, y: 0 };
        appendDebugLog(
          `[ui] drag node id=${draggedNodeId} offset=(${Math.round(finalOffset.x)},${Math.round(finalOffset.y)})`,
        );
        saveInteractionState();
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
      const hit = hitTest(hitZones, point);
      if (hit?.kind === "family") {
        selectFamily(hit.index);
      } else if (hit?.kind === "chord") {
        selectChord(hit.index);
      } else if (hit?.kind === "add") {
        addNode(hit.nodeId);
      } else if (hit?.kind === "remove") {
        removeNode(hit.nodeId);
      } else if (hit?.kind === "center") {
        cycleSelectedNode();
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
    forcePinnedNodeId = null;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    pressContext = null;
  });
}

let checkedInitialViewport = false;

function mountStage(): void {
  const state = store.getState();
  const shell = root.querySelector<HTMLElement>(".stage-shell");
  const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  if (!shell || !canvas) {
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const layout = buildLayout(rect.width, rect.height);
  const geometry = buildSceneGeometry(state, layout);
  if (!checkedInitialViewport && rect.width > 0 && rect.height > 0) {
    checkedInitialViewport = true;
    const views = buildGraphNodeViews(state, layout);
    if (views.length && views.every((view) =>
      view.x + view.radius < 0 || view.x - view.radius > rect.width
      || view.y + view.radius < 0 || view.y - view.radius > rect.height
    )) {
      centerGraph();
    }
  }
  hitZones = buildHitZones(layout, geometry, state);
  bindCornerControls(shell);
  bindSettingsPanel(shell);
  bindPerformPanel(shell);
  bindNodeTimingPanel(shell);
  bindSavedLoopsPanel(shell);
  bindDebugFooter(shell);
  bindCanvasInteractions(canvas);
  shell.addEventListener("keydown", (event) => {
    const modal = shell.querySelector<HTMLElement>(".settings-modal.open");
    const panel = modal?.querySelector<HTMLElement>(".settings-panel");
    if (!panel) {
      if (event.key === "Escape") {
        if (store.getState().chordPickerMode !== "change") {
          event.preventDefault();
          cancelAdd();
        } else {
          store.setState({ graphFullView: false, expandedNodeId: null, chordFanVisible: false });
        }
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      panel.querySelector<HTMLButtonElement>(".settings-close")?.click();
      return;
    }
    if (event.key !== "Tab") return;
    const controls = Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex='-1'])"))
      .filter((element) => element.getClientRects().length > 0
        && (element.matches("summary") || !element.closest("details:not([open])")));
    if (!controls.length) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  if (resizeObserver) {
    resizeObserver.disconnect();
  }

  resizeObserver = new ResizeObserver(() => {
    const c = root.querySelector<HTMLCanvasElement>(".webgl-stage");
    if (!c) {
      return;
    }
    if (!stage) {
      redrawCanvasOnly(c);
    } else {
      render();
    }
  });

  resizeObserver.observe(canvas);

  if (FORCE_CANVAS_RENDERER) {
    stage = null;
    redrawCanvasOnly(canvas);
    return;
  }

  if (webglUnavailable) {
    drawFallback2d(canvas, layout, geometry, state);
    return;
  }

  try {
    stage = new WebGlStage(canvas);
  } catch {
    webglUnavailable = true;
    stage = null;
    drawFallback2d(canvas, layout, geometry, state);
    return;
  }

  stage.setScene(state, layout, geometry);
}

let prevModalKey = "";
let wasModalOpen = false;

function render(): void {
  const state = store.getState();
  const currentStatus = !FORCE_CANVAS_RENDERER && webglUnavailable
    ? "WebGL unavailable in this embedded preview; open in a GPU-enabled browser to see the full scene"
    : state.status;

  const stateForRender = { ...state, status: currentStatus };
  const anyModalOpen = state.settings.showPanel
    || state.settings.showPerformPanel
    || state.settings.showSavedLoopsPanel
    || state.settings.showNodeTimingPanel;
  const modalKey = `${state.settings.showPanel}-${state.settings.showPerformPanel}-${state.settings.showSavedLoopsPanel}-${state.settings.showNodeTimingPanel}-${state.nodeTimingModalNodeId ?? "none"}`;
  const shellExists = !!root.querySelector(".stage-shell");
  const canUseModalFastPath = anyModalOpen
    && shellExists
    && modalKey === prevModalKey
    && !state.settings.showSavedLoopsPanel;

  // When a modal is already open and its visibility didn't change, skip full
  // innerHTML re-render to preserve open <select> dropdowns and focused inputs.
  if (canUseModalFastPath) {
    const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
    if (canvas) redrawCanvasOnly(canvas, { preserveOverlay: true });
    const settingsFeedback = root.querySelector<HTMLElement>("[data-settings-feedback]");
    if (settingsFeedback) settingsFeedback.textContent = state.status;
    const performFeedback = root.querySelector<HTMLElement>("[data-perform-feedback]");
    if (performFeedback) performFeedback.textContent = state.status;
    if (state.settings.showPanel) {
      const midiEnabled = root.querySelector<HTMLInputElement>("input[data-setting='midi-enabled']");
      if (midiEnabled) midiEnabled.checked = state.settings.midiEnabled;
      const midiPort = root.querySelector<HTMLSelectElement>("select[data-setting='midi-port']");
      if (midiPort) {
        const options = state.settings.midiPorts.length
          ? state.settings.midiPorts.map((port) => `<option value="${escapeAttr(port.id)}">${escapeHtml(port.name)}</option>`).join("")
          : `<option value="">No MIDI outputs found</option>`;
        if (midiPort.innerHTML !== options) midiPort.innerHTML = options;
        midiPort.value = state.settings.midiPortId;
        midiPort.disabled = !state.settings.midiEnabled;
      }
      for (const selector of [
        "progression-midi-channel",
        "drums-midi-channel",
        "bass-midi-channel",
      ]) {
        const midiChannel = root.querySelector<HTMLSelectElement>(`select[data-setting='${selector}']`);
        if (midiChannel) midiChannel.disabled = !state.settings.midiEnabled;
      }
    }
    // Patch dynamic label text inside the open modal without rebuilding its DOM.
    const s = state.settings;
    for (const [action, label, enabled] of [
      ["toggle-bass", "Bass", s.bassEnabled],
      ["toggle-metronome", "Metronome", s.metronomeEnabled],
    ] as const) {
      const button = root.querySelector<HTMLButtonElement>(`[data-perform-action='${action}']`);
      if (button) {
        button.setAttribute("aria-pressed", String(enabled));
        button.textContent = `${label} ${enabled ? "on" : "off"}`;
      }
    }
    const bpmLabel = root.querySelector<HTMLElement>("[data-live-label='bpm']");
    if (bpmLabel) bpmLabel.textContent = `BPM (${s.bpm})`;
    const bpmInput = root.querySelector<HTMLInputElement>("input[data-perform-setting='bpm']");
    if (bpmInput && bpmInput.value !== String(s.bpm)) bpmInput.value = String(s.bpm);
    const swingLabel = root.querySelector<HTMLElement>("[data-live-label='swing']");
    if (swingLabel) swingLabel.textContent = `Swing (${s.swing}%)`;
    const swingInput = root.querySelector<HTMLInputElement>("input[data-perform-setting='swing']");
    if (swingInput && swingInput.value !== String(s.swing)) swingInput.value = String(s.swing);
    const humanizeLabel = root.querySelector<HTMLElement>("[data-live-label='humanize-amount']");
    if (humanizeLabel) humanizeLabel.textContent = `Humanize (${s.humanizeAmount}%)`;
    const humanizeInput = root.querySelector<HTMLInputElement>("input[data-perform-setting='humanize-amount']");
    if (humanizeInput && humanizeInput.value !== String(s.humanizeAmount)) humanizeInput.value = String(s.humanizeAmount);
    const accentLabel = root.querySelector<HTMLElement>("[data-live-label='accent-strength']");
    if (accentLabel) accentLabel.textContent = `Accent Strength (${s.accentStrength}%)`;
    const accentInput = root.querySelector<HTMLInputElement>("input[data-perform-setting='accent-strength']");
    if (accentInput && accentInput.value !== String(s.accentStrength)) accentInput.value = String(s.accentStrength);
    const layerWidthLabel = root.querySelector<HTMLElement>("[data-live-label='layer-width']");
    if (layerWidthLabel) layerWidthLabel.textContent = `Layer Width (${s.layerWidth}%)`;
    const layerWidthInput = root.querySelector<HTMLInputElement>("input[data-perform-setting='layer-width']");
    if (layerWidthInput && layerWidthInput.value !== String(s.layerWidth)) layerWidthInput.value = String(s.layerWidth);
    const savedLoopNameInput = root.querySelector<HTMLInputElement>("input[data-saved-loop-input='name']");
    if (savedLoopNameInput && savedLoopNameInput.value !== state.savedLoopDraft) {
      savedLoopNameInput.value = state.savedLoopDraft;
    }
    if (savedLoopNameInput && restoreSavedLoopNameFocus) {
      savedLoopNameInput.focus();
      const cursor = clamp(savedLoopNameCursor, 0, savedLoopNameInput.value.length);
      savedLoopNameInput.setSelectionRange(cursor, cursor);
      restoreSavedLoopNameFocus = false;
    }
    if (state.settings.showNodeTimingPanel) {
      const activeNodeId = state.nodeTimingModalNodeId ?? state.graph.selectedNodeId;
      const activeNode = state.graph.nodes[activeNodeId] ?? null;
      if (activeNode) {
        const effectiveDuration = root.querySelector<HTMLElement>("[data-node-timing-effective-duration]");
        if (effectiveDuration) {
          effectiveDuration.textContent = bpcLabel(effectiveBeatsPerChordForNode(state, activeNodeId));
        }
        const customEnabled = activeNode.customChordEnabled === true;
        const customInputValue = nodeTimingDraftInputValue(state, activeNode);
        const parsedCustom = parseNodeCustomChord(
          {
            ...activeNode,
            customChordRawInput: customInputValue,
          },
          state.settings.centralTone,
        );
        const previewText = activeNode.customChordEnabled === true
          ? (parsedCustom?.tonesText ?? "invalid")
          : "catalog chord";
        const previewEl = root.querySelector<HTMLElement>("[data-node-timing-custom-preview]");
        if (previewEl) {
          previewEl.textContent = previewText;
        }

        const sourceSelect = root.querySelector<HTMLSelectElement>("select[data-node-timing-setting='chord-source']");
        if (sourceSelect) {
          const nextSourceValue = customEnabled ? "custom" : "catalog";
          if (sourceSelect.value !== nextSourceValue) {
            sourceSelect.value = nextSourceValue;
          }
        }

        const customInput = root.querySelector<HTMLInputElement>("input[data-node-timing-input='custom-chord']");
        if (customInput) {
          customInput.disabled = !customEnabled;
          if (document.activeElement !== customInput && customInput.value !== customInputValue) {
            customInput.value = customInputValue;
          }
        }

        const transposeToggle = root.querySelector<HTMLInputElement>("input[data-node-timing-setting='custom-transpose']");
        if (transposeToggle) {
          transposeToggle.disabled = !customEnabled;
          transposeToggle.checked = activeNode.customChordTransposeWithCentralTone === true;
        }

        const effectiveSoundEl = root.querySelector<HTMLElement>("[data-node-timing-effective-sound]");
        if (effectiveSoundEl) {
          const waveform = effectiveWaveformForNode(state, activeNode);
          const effects = effectiveEffectsForNode(state, activeNode);
          const bass = effectiveBassPresetForNode(state, activeNode);
          effectiveSoundEl.textContent = `${waveform} · ${effects} · ${BASS_PRESET_LABELS[bass]}`;
        }
      }
    }
    return;
  }

  const focusKey = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.focusKey : undefined;
  const scrollSelector = ".workspace, .composer-panel, .steps-scroll, .chords-scroll";
  const scrollPositions = Array.from(root.querySelectorAll<HTMLElement>(scrollSelector)).map((element) => ({
    left: element.scrollLeft,
    top: element.scrollTop,
  }));
  const closingModal = wasModalOpen && !anyModalOpen;
  prevModalKey = modalKey;
  wasModalOpen = anyModalOpen;

  const oldCanvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  const placeholderLayout = buildLayout(oldCanvas?.clientWidth ?? window.innerWidth, oldCanvas?.clientHeight ?? window.innerHeight);
  const geometry = buildSceneGeometry(stateForRender, placeholderLayout);
  overlay(root, stateForRender, placeholderLayout, geometry);

  // Trap focus inside open modals by marking background as inert.
  const bgElements = [
    root.querySelector<HTMLElement>(".webgl-stage"),
    root.querySelector<HTMLElement>(".overlay"),
    root.querySelector<HTMLElement>(".corner-controls"),
    root.querySelector<HTMLElement>(".debug-footer"),
    root.querySelector<HTMLElement>(".app-header"),
    root.querySelector<HTMLElement>(".workspace"),
    root.querySelector<HTMLElement>(".transport"),
  ];
  for (const el of bgElements) {
    if (!el) continue;
    if (anyModalOpen) el.setAttribute("inert", "");
    else el.removeAttribute("inert");
  }
  if (anyModalOpen) {
    const openPanel = root.querySelector<HTMLElement>(".settings-modal.open .settings-panel");
    if (openPanel && !openPanel.contains(document.activeElement)) {
      const first = openPanel.querySelector<HTMLElement>("button,input,select,[tabindex]");
      (first ?? openPanel).focus();
    }
  }

  mountStage();
  root.querySelectorAll<HTMLElement>(scrollSelector).forEach((element, index) => {
    element.scrollLeft = scrollPositions[index]?.left ?? 0;
    element.scrollTop = scrollPositions[index]?.top ?? 0;
  });
  if (!anyModalOpen) {
    const key = closingModal ? modalTriggerKey : focusKey;
    if (key) {
      const target = Array.from(root.querySelectorAll<HTMLElement>("[data-focus-key]"))
        .find((element) => element.dataset.focusKey === key);
      if (key === "graph-remove" && target instanceof HTMLButtonElement && target.disabled) {
        root.querySelector<HTMLElement>("[data-focus-key='graph-add']")?.focus({ preventScroll: true });
      } else if (target instanceof HTMLButtonElement && target.disabled && (key === "graph-undo" || key === "graph-redo")) {
        root.querySelector<HTMLElement>(`[data-focus-key='${key === "graph-undo" ? "graph-redo" : "graph-undo"}']:not(:disabled)`)?.focus({ preventScroll: true });
      } else {
        target?.focus({ preventScroll: true });
      }
    }
    if (closingModal) modalTriggerKey = null;
  }
}

function animate(now: number): void {
  stage?.draw(now);
  rafId = window.requestAnimationFrame(animate);
}

store.subscribe((state, previous) => {
  if (restoringGraphHistory) return;
  if (resetGraphHistory || state.settings.centralTone !== previous.settings.centralTone) {
    undoGraphHistory.length = 0;
    redoGraphHistory.length = 0;
    pendingGraphHistoryEntry = null;
    resetGraphHistory = false;
  } else if (state.graph !== previous.graph && graphContentSignature(state.graph) !== graphContentSignature(previous.graph)) {
    undoGraphHistory.push(pendingGraphHistoryEntry ?? graphHistoryEntry(previous.graph));
    if (undoGraphHistory.length > 100) undoGraphHistory.shift();
    redoGraphHistory.length = 0;
    pendingGraphHistoryEntry = null;
  }
});
store.subscribe((state, previous) => {
  const keys = Object.keys(state) as Array<keyof AppState>;
  if (keys.every((key) => key === "debugLogs" || state[key] === previous[key])) {
    const log = root.querySelector<HTMLElement>("[data-debug-log]");
    if (log) {
      log.innerHTML = state.debugLogs.map((line) => `<div class="debug-log-line">${escapeHtml(line)}</div>`).join("");
      log.scrollTop = log.scrollHeight;
    }
    return;
  }
  if (performPlaying && state.graph !== previous.graph) syncPerformTracks();
  render();
});
store.subscribe((state, previous) => {
  const keys = Object.keys(state) as Array<keyof AppState>;
  if (keys.some((key) => key !== "debugLogs" && key !== "status" && state[key] !== previous[key])) saveInteractionState();
});
render();
initMissingNodeOffsets();

if (!FORCE_CANVAS_RENDERER) {
  rafId = window.requestAnimationFrame(animate);
}
requestSceneFrame();

window.addEventListener("beforeunload", () => {
  saveInteractionState();
  stopPerformLoop();
  if (rafId) {
    window.cancelAnimationFrame(rafId);
  }
  if (forceRafId) {
    window.cancelAnimationFrame(forceRafId);
    forceRafId = 0;
  }
  resizeObserver?.disconnect();
});
