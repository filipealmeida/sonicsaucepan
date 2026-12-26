import { WebGlStage } from "./webgl-stage";
import { createInitialGraph, createEmptyGraph, graphHeadIds, normalizeGraphHeads, collectReachableNodeIds, setNodeAsGraphHead, graphSequence, progressionGroups, findPredecessor, addAfterSelected, removeSelected, nextSelected } from "./loop-graph";
import { pianoDiagram, pianoVoicingDiagram, guitarDiagram } from "./diagram-rendering";
import { buildSettingsPanel } from "./settings-modal";
import { escapeAttr, escapeHtml } from "./html";
import { collectWebMidiPorts, normalizeMidiPortName, resolveMidiOutput, type MidiAccessLike } from "./midi-ports";
import { playMetronomeClick, playMetronomeDrums } from "./metronome-audio";
import { makeSegments, pointInRingSegment, type Segment, type StageLayout, type SceneGeometry } from "./graph-geometry";
import type { AppSettings, AppState, BassPresetOption, CustomChordInputKind, EffectOption, GraphHistoryEntry, GraphNode, GraphNodeType, GraphNodeTypeConfig, LoopGraph, MetronomeBeatOption, MetronomeSoundOption, MidiPortOption, PersistedInteractionState, SavedLoopRecord, TimeSignatureOption, WaveformOption } from "./app-state";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { createStore } from "zustand/vanilla";
import catalogJson from "../../assets/chords/chord_strategy_A1.json";
import { NativeMidi } from "./plugins/native-midi";
import { CENTRAL_TONES, normalizeCentralTone, noteToSemitone, semitoneToNote, transposeNoteName, transposeCatalogForCentralTone, catalogForStyles, findChordInCatalog, frontendCatalogMidi, tonesToMidi, identifyLegacyChords, styleAvailabilityMessage, styleSelection, transposedNodeChordName, type ChordCatalog, type ChordEntry, type ChordFamily, type ChordStyle } from "./chord-catalog";
import { bassPosition, chordDegree, compactPianoVoicing, fullChordShapes, guitarBarre, pitchClasses, threeNoteSubset, triadShapes, voiceLedPianoVoicing, type GuitarShape } from "./chord-diagrams";
import { edgePath, edgePoint } from "./graph-edges";
import { stepGraphForces } from "./graph-forces";
import { insertionPositions } from "./graph-placement";
import { nodeControls } from "./node-controls";
import { readStored, writeStored, sanitizeGraph, sanitizeSettings, sanitizeInteraction, sanitizePanels, sanitizeSavedLoops } from "./persistence";
import "./styles.css";

type EnvelopeParams = {
  attackSec: number;
  decaySec: number;
  sustainLevel: number;
  releaseSec: number;
};

type HitZone =
  | { kind: "chord"; index: number; cx: number; cy: number; segment: Segment }
  | { kind: "family"; index: number; cx: number; cy: number; segment: Segment }
  | { kind: "graph-node"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "add"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "remove"; nodeId: number; cx: number; cy: number; radius: number }
  | { kind: "center"; cx: number; cy: number; radius: number };

const STORAGE_KEY = "sonic-saucepan-session-graph-v1";
const SETTINGS_STORAGE_KEY = "sonic-saucepan-settings-v1";
const INTERACTION_STORAGE_KEY = "sonic-saucepan-interaction-v1";
const SAVED_LOOPS_STORAGE_KEY = "sonic-saucepan-saved-loops-v1";
const SAVED_LOOPS_PAGE_SIZE = 8;
const MAX_SEGMENTS = 16;
const CHORD_STYLES: ChordStyle[] = [
  { id: "original", name: "Original", description: "The original mix of chord groups.", families: catalogJson.families },
  ...catalogJson.styles,
];
const CATALOG_TEMPLATE = catalogForStyles(CHORD_STYLES);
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

type MidiRequestOptions = {
  sysex?: boolean;
};

type MidiBackend = "web" | "native";

const WEB_MIDI_UNAVAILABLE_STATUS = "Web MIDI unavailable. Use HTTPS or localhost in a MIDI-capable browser, allow MIDI in site permissions, then reconnect. Local audio remains available.";
const NATIVE_MIDI_UNAVAILABLE_STATUS = "Native Android MIDI unavailable. Use a device with Android MIDI support, connect a USB MIDI instrument, then reconnect. Local audio remains available.";
const platformStatuses = { audio: "", midi: "", lifecycle: "" };

function reportPlatformStatus(kind: keyof typeof platformStatuses, message: string): void {
  platformStatuses[kind] = message;
  store.setState({ status: message || store.getState().status });
  updatePlatformStatus();
}

function updatePlatformStatus(): void {
  const element = root.querySelector<HTMLElement>("[data-platform-status]");
  if (element) {
    element.textContent = Object.values(platformStatuses).filter(Boolean).join(" ");
    element.hidden = !element.textContent;
  }
}

function reportAudioError(error: unknown): void {
  stopPerformLoop();
  const detail = error instanceof Error ? error.message : String(error);
  reportPlatformStatus("audio", `Audio unavailable: ${detail}. Return to the app, check device volume and output, then tap Play to retry.`);
}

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

function graphNodeTypeConfig(type: GraphNodeType): GraphNodeTypeConfig {
  return GRAPH_NODE_TYPE_REGISTRY[type];
}

function selectedGraphNode(state: AppState): GraphNode | null {
  return state.graph.nodes[state.graph.selectedNodeId] ?? null;
}

function sanitizeLoopGraph(graph: unknown): LoopGraph | null {
  return sanitizeGraph(graph, CATALOG_TEMPLATE, storageReporter(STORAGE_KEY, "recovery"));
}

function chordLabel(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : "I";
}

function initialChordName(catalog: ChordCatalog): string {
  return catalog.families[0]?.chords[0]?.full_name ?? "Cmaj7add9";
}

const storageNotices = new Map<string, string>();

function storageNoticeText(): string {
  return [...storageNotices.values()].join(" ");
}

function storageStatusMarkup(): string {
  return `<p class="storage-status" data-storage-status role="status" ${storageNotices.size ? "" : "hidden"}>${escapeHtml(storageNoticeText())}</p>`;
}

function refreshStorageNotice(): void {
  document.querySelectorAll<HTMLElement>("[data-storage-status]").forEach((notice) => {
    notice.textContent = storageNoticeText();
    notice.hidden = storageNotices.size === 0;
  });
}

function storageReporter(key: string, operation: "read" | "write" | "recovery"): (message: string) => void {
  return (message) => {
    const label = key === `${STORAGE_KEY}:session` ? "Workspace (tab backup)"
      : key === STORAGE_KEY ? "Workspace"
      : key === SETTINGS_STORAGE_KEY ? "Settings"
      : key === INTERACTION_STORAGE_KEY ? "View"
      : key === SAVED_LOOPS_STORAGE_KEY ? "Saved loops" : "Panels";
    storageNotices.set(`${key}:${operation}`, `${label}: ${message}`);
    console.warn(`[storage] ${label}: ${message}`);
    refreshStorageNotice();
  };
}

function readLocal(key: string): unknown {
  return readStored(() => localStorage, key, storageReporter(key, "read"));
}

function writeLocal(key: string, value: unknown): boolean {
  const saved = writeStored(() => localStorage, key, value, storageReporter(key, "write"));
  if (saved) {
    storageNotices.delete(`${key}:write`);
    refreshStorageNotice();
  }
  return saved;
}

function loadSavedGraph(): LoopGraph | null {
  const local = readLocal(STORAGE_KEY);
  const graph = local === undefined ? null : sanitizeLoopGraph(local);
  if (graph) return graph;
  const session = readStored(() => sessionStorage, STORAGE_KEY, storageReporter(`${STORAGE_KEY}:session`, "read"));
  const fallback = session === undefined ? null : sanitizeLoopGraph(session);
  if (fallback) {
    storageReporter(STORAGE_KEY, "recovery")("Restored workspace from session storage; it may not survive closing this tab.");
  }
  return fallback;
}

function saveGraph(graph: LoopGraph): void {
  const saved = writeLocal(STORAGE_KEY, graph);
  const sessionKey = `${STORAGE_KEY}:session`;
  const sessionSaved = writeStored(() => sessionStorage, STORAGE_KEY, graph, storageReporter(sessionKey, "write"));
  if (sessionSaved) {
    storageNotices.delete(`${sessionKey}:write`);
    if (!saved) storageReporter(STORAGE_KEY, "write")("Could not save workspace locally. Kept it in this tab only; closing the tab may lose changes. Check storage permissions or free space, then make an edit to retry.");
    refreshStorageNotice();
  }
}

function loadInteractionState(): PersistedInteractionState {
  const raw = readLocal(INTERACTION_STORAGE_KEY);
  return raw === undefined ? {} : sanitizeInteraction(raw, startingGraph, CATALOG_TEMPLATE, CHORD_STYLES.map((style) => style.id), storageReporter(INTERACTION_STORAGE_KEY, "recovery"));
}

function loadSavedLoops(): SavedLoopRecord[] {
  const raw = readLocal(SAVED_LOOPS_STORAGE_KEY);
  if (raw === undefined) return [];
  return sanitizeSavedLoops(raw, defaultSettings(), CATALOG_TEMPLATE, CHORD_STYLES.map((style) => style.id), storageReporter(SAVED_LOOPS_STORAGE_KEY, "recovery"))
    .map((loop) => ({
      ...loop,
      graph: identifyLegacyChords(loop.graph, transposeCatalogForCentralTone(CATALOG_TEMPLATE, loop.settings.centralTone)),
    }));
}

function saveSavedLoops(loops: SavedLoopRecord[]): boolean {
  return writeLocal(SAVED_LOOPS_STORAGE_KEY, loops);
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
  if (graphSequence(state.graph).length === 0) {
    return false;
  }
  const signature = currentLoopStateSignature(state);
  return signature !== activeSavedLoopSignature;
}

function defaultSettings(): AppSettings {
  return {
    showPanel: false,
    showAppMenuPanel: false,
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
  const match = findChordInCatalog(state.catalog, node.chordName, node.chordId);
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

function transposeGraphChords(graph: LoopGraph, catalog: ChordCatalog): LoopGraph {
  let changed = false;
  const nodes: Record<number, GraphNode> = {};
  for (const [nodeIdText, node] of Object.entries(graph.nodes)) {
    const nextName = transposedNodeChordName(catalog, node);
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
  const raw = readLocal(SETTINGS_STORAGE_KEY);
  return raw === undefined ? defaults : sanitizeSettings(raw, defaults, storageReporter(SETTINGS_STORAGE_KEY, "recovery"));
}

function saveSettings(settings: AppSettings): void {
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
  writeLocal(SETTINGS_STORAGE_KEY, persisted);
}

function withSelectedNodeChord(graph: LoopGraph, chord: ChordEntry): LoopGraph {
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
        chordName: chord.full_name,
        chordId: chord.id,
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

function chordToMidi(chord: ChordEntry): number[] {
  const catalogMidi = frontendCatalogMidi(chord);
  if (catalogMidi !== null) return catalogMidi;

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
  const context = prepareAudioContext();
  if (!context) return;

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
  audioContextRef.onstatechange = () => {
    if (performPlaying && audioContextRef?.state !== "running") {
      reportAudioError(new Error(`Audio context ${audioContextRef?.state ?? "unavailable"}`));
    }
  };
  return audioContextRef;
}

function prepareAudioContext(): AudioContext | null {
  try {
    const context = getAudioContext();
    if (context.state === "closed") throw new Error("Audio context closed; reload the app");
    if (context.state !== "running") {
      void context.resume().then(() => {
        if (context.state !== "running") throw new Error("Audio activation was blocked");
        reportPlatformStatus("audio", "");
      }).catch(reportAudioError);
    } else {
      platformStatuses.audio = "";
    }
    return context;
  } catch (error) {
    reportAudioError(error);
    return null;
  }
}

function prefersNativeMidiBridge(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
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

  const selectedOutput = resolveMidiOutput(midiAccessRef, portId);
  if (!selectedOutput) {
    throw new Error(`MIDI port not found: ${portId}`);
  }
  selectedOutput.send(data);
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
    reportMidiError(new Error("Connection lost"));
    return;
  }

  if (midiBackendRef === "web" && !resolveMidiOutput(midiAccessRef, settings.midiPortId)) {
    reportMidiError(new Error(`Port not found: ${settings.midiPortId}`));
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
      reportMidiError(error);
    });
  });

  window.setTimeout(() => {
    midiNotes.forEach((note) => {
      void sendMidiData(settings.midiPortId, [noteOff, note, 0]).catch((error: unknown) => {
        reportMidiError(error);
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
  const match = findChordInCatalog(state.catalog, chord.full_name, chord.id);
  const familyName = options?.familyNameOverride ?? (match ? state.catalog.families[match.familyIndex]?.name ?? "Unknown family" : "Unknown family");
  const tones = chordTonesFromIntervals(chord, state.settings.centralTone);
  const tonesText = options?.tonesTextOverride ?? (tones.length > 0 ? tones.join(" ") : "n/a");
  appendDebugLog(`[audio] ${familyName} | ${chordLabel} | tones: ${tonesText} | wave=${waveform} fx=${effects}`);

  sendMidiPreview(chord, options?.sustainMs, options?.midiNotesOverride, chordLabel);

  const context = prepareAudioContext();
  if (!context) return;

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

async function ensureMidiAccess(): Promise<boolean> {
  if (prefersNativeMidiBridge()) {
    if (midiBackendRef === "native") {
      return true;
    }

    try {
      const availability = await NativeMidi.isSupported();
      if (!availability.supported) {
        appendDebugLog("[midi] Native Android MIDI bridge is unavailable");
        throw new Error(NATIVE_MIDI_UNAVAILABLE_STATUS);
      }
      midiBackendRef = "native";
      appendDebugLog("[midi] Native Android MIDI bridge ready");
      return true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      appendDebugLog(`[midi] Native MIDI initialization failed: ${detail}`);
      throw error;
    }
  }

  if (midiAccessRef) {
    midiBackendRef = "web";
    return true;
  }

  const nav: {
    requestMIDIAccess?: (options?: MidiRequestOptions) => Promise<MidiAccessLike>;
  } = navigator;
  if (!nav.requestMIDIAccess) {
    appendDebugLog("[midi] navigator.requestMIDIAccess is unavailable in this browser");
    throw new Error(WEB_MIDI_UNAVAILABLE_STATUS);
  }

  try {
    // Some browsers are picky about options; prefer explicit non-sysex, then fallback.
    try {
      midiAccessRef = await nav.requestMIDIAccess({ sysex: false });
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      midiAccessRef = await nav.requestMIDIAccess();
    }
    midiBackendRef = "web";
    appendDebugLog("[midi] MIDI access granted");
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    appendDebugLog(`[midi] MIDI access failed: ${detail}`);
    throw error;
  }
}

function reportMidiError(error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  const message = `MIDI failed: ${detail}. Check the connection and MIDI permissions, then reconnect in the MIDI panel. Local audio remains available.`;
  appendDebugLog(`[midi] ${message}`);
  updateSettings({ midiEnabled: false }, message);
  reportPlatformStatus("midi", message);
}

async function refreshMidiPorts(): Promise<boolean> {
  try {
    await ensureMidiAccess();
    let ports: MidiPortOption[];
    if (midiBackendRef === "native") {
      ports = await collectNativeMidiPorts();
    } else {
      if (!midiAccessRef) throw new Error("Web MIDI connection lost");
      ports = collectWebMidiPorts(midiAccessRef);
    }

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
      reportMidiError(new Error("No MIDI outputs detected. Connect a MIDI instrument or enable a virtual MIDI output"));
      return false;
    }

    if (!midiStateListenerBound) {
      await bindMidiStateListener(midiBackendRef ?? "web", midiBackendRef === "web" ? midiAccessRef ?? undefined : undefined);
    }
    reportPlatformStatus("midi", "");
    return true;
  } catch (error) {
    reportMidiError(error);
    return false;
  }
}

const initialSettings = loadSettings();
const initialCatalog = transposeCatalogForCentralTone(CATALOG_TEMPLATE, initialSettings.centralTone);
const savedGraph = loadSavedGraph();
const startingGraph = identifyLegacyChords(normalizeGraphHeads(savedGraph ?? createEmptyGraph()), initialCatalog);
const persistedInteraction = loadInteractionState();
const initialActiveStyleId = persistedInteraction.activeStyleId ?? "original";
const initialSavedLoops = loadSavedLoops();
const initialSelectedNode =
  startingGraph.nodes[startingGraph.selectedNodeId] ??
  startingGraph.nodes[graphHeadIds(startingGraph)[0]];
const initialSelection = initialSelectedNode
  ? findChordInCatalog(initialCatalog, initialSelectedNode.chordName, initialSelectedNode.chordId)
  : null;
const initialPickerSelection = styleSelection(
  initialCatalog,
  initialActiveStyleId,
  Number.isFinite(persistedInteraction.selectedFamilyIndex)
    ? Number(persistedInteraction.selectedFamilyIndex)
    : (initialSelection?.familyIndex ?? 0),
  Number.isFinite(persistedInteraction.selectedChordIndex)
    ? Number(persistedInteraction.selectedChordIndex)
    : (initialSelection?.chordIndex ?? 0),
);
const initialSelectedFamilyIndex = initialPickerSelection.selectedFamilyIndex;
const initialSelectedChordIndex = initialPickerSelection.selectedChordIndex;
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
  activeStyleId: initialActiveStyleId,
  selectedFamilyIndex: initialSelectedFamilyIndex,
  selectedChordIndex: initialSelectedChordIndex,
  chordFanVisible: persistedInteraction.chordFanVisible === true,
  showSelectedRomanNumeral: false,
  expandedNodeId: null,
  graphFullView: true,
  graphLoopOnly: false,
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
  status: styleAvailabilityMessage(initialCatalog, initialActiveStyleId) || (initialSelectedNode ? "Ready to play." : "Your loop is empty."),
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
  const state = store.getState();
  const payload: PersistedInteractionState = {
    activeStyleId: state.activeStyleId,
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
  writeLocal(INTERACTION_STORAGE_KEY, payload);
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
    graph = transposeGraphChords(state.graph, catalog);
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
  const family = getSelectedChordFamily(state);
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

function buildSceneGeometry(state: AppState, layout: StageLayout): SceneGeometry {
  const expanded = state.expandedNodeId === state.graph.selectedNodeId
    && !!state.graph.nodes[state.expandedNodeId];
  const chordCount = expanded && state.chordFanVisible
    ? clamp(getSelectedChordFamily(state).chords.length, 0, MAX_SEGMENTS)
    : 0;
  const familyIndices = expanded
    ? visibleFamilyIndices(state)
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
  const family = state.catalog.families[state.selectedFamilyIndex];
  return family?.styleId === state.activeStyleId ? family : { name: "Unavailable", chords: [] };
}

function visibleFamilyIndices(state: AppState): number[] {
  return state.catalog.families.flatMap((family, index) => family.styleId === state.activeStyleId ? [index] : []);
}

function findPickerChord(state: AppState, node: GraphNode | undefined): { familyIndex: number; chordIndex: number } | null {
  const match = node ? findChordInCatalog(state.catalog, node.chordName, node.chordId) : null;
  return match && state.catalog.families[match.familyIndex].styleId === state.activeStyleId ? match : null;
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
const savedPanels = readLocal(PANEL_STORAGE_KEY);
if (savedPanels !== undefined) {
  ({ progressionOpen, chordNotesOpen } = sanitizePanels(savedPanels, storageReporter(PANEL_STORAGE_KEY, "recovery")));
}

function saveChordPanelPreferences(): void {
  writeLocal(PANEL_STORAGE_KEY, { progressionOpen, chordNotesOpen });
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
  if (node.customChordEnabled === true && !custom) return { notes: [], names: [], root: null, midi: [] };
  const match = custom ? null : findChordInCatalog(state.catalog, node.chordName, node.chordId);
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

function openChordSheet(state: AppState): void {
  const groups = progressionGroups(state.graph);
  if (!groups.length) return;
  const shapes = new Map<string, GuitarShape | null>();
  const dialog = document.createElement("dialog");
  dialog.className = "chord-sheet-dialog";
  dialog.setAttribute("aria-labelledby", "chord-sheet-title");
  dialog.innerHTML = `
    <div class="chord-sheet-toolbar">
      <strong>Chord sheet preview</strong>
      <div><button type="button" data-sheet-print>Print / Save as PDF</button><button type="button" data-sheet-close aria-label="Close chord sheet">×</button></div>
    </div>
    <article class="chord-sheet">
      <header class="chord-sheet-header">
        <h1 id="chord-sheet-title">${escapeHtml((state.savedLoopDraft.trim() || "Untitled loop").replaceAll("_", " "))}</h1>
        <p>${state.settings.bpm} BPM · ${escapeHtml(state.settings.timeSignature)} time · Central tone ${escapeHtml(state.settings.centralTone)}</p>
      </header>
      <p class="chord-sheet-note">Piano shows pitch classes; guitar shapes use standard tuning. Suggested diagrams may differ from playback.</p>
      ${groups.map((group, groupIndex) => `<section class="chord-sheet-group">
        <h2>${groups.length > 1 ? `Loop ${groupIndex + 1} · plays in parallel` : "Progression"}</h2>
        <div class="chord-sheet-steps">${group.map((node, index) => {
          const { notes, names, root } = diagramNotes(state, node);
          const key = notes.join(",");
          if (notes.length && !shapes.has(key)) shapes.set(key, fullChordShapes(notes)[0] ?? null);
          const shape = shapes.get(key);
          return `<section class="chord-sheet-step">
            <h3>${index + 1}. ${escapeHtml(effectiveNodeChordLabel(state, node))}</h3>
            <p>${escapeHtml(bpcLabel(effectiveBeatsPerChordForNode(state, node.id)))}${node.muted ? " · muted" : ""}</p>
            ${notes.length ? `<p class="chord-sheet-notes">${escapeHtml(names.join(" – "))}</p>
              <div class="chord-sheet-diagrams">
                <div><h4>Piano</h4>${pianoDiagram(notes, names, root)}</div>
                <div><h4>Guitar</h4>${shape ? guitarDiagram(shape, notes, names, true) : "<p>No playable full chord shape found in standard tuning.</p>"}</div>
              </div>` : "<p>Notes are unavailable for this chord.</p>"}
          </section>`;
        }).join("")}</div>
      </section>`).join("")}
    </article>`;
  document.body.append(dialog);
    let historyHandled = false;
    const closeSheet = (): void => {
      historyHandled = true;
      dialog.close();
      closeModalHistoryEntry("sheet");
    };
    dialog.querySelector<HTMLButtonElement>("[data-sheet-close]")?.addEventListener("click", closeSheet);
  dialog.querySelector<HTMLButtonElement>("[data-sheet-print]")?.addEventListener("click", () => window.print());
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSheet();
    }
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    root.querySelector<HTMLElement>(".loop-actions summary")?.focus({ preventScroll: true });
    if (!historyHandled && !dialog.hasAttribute("data-history-closing")) closeModalHistoryEntry("sheet");
  });
  dialog.showModal();
  pushModalHistoryEntry({ kind: "sheet", trigger: null });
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
  if (summary) {
    const notes = node && !loopModeEdit ? diagramNotes(state, node).names : [];
    summary.textContent = node
      ? `${performPlaying ? "Playing" : "Selected"} · ${effectiveNodeChordLabel(state, node)}${node.muted ? " · muted" : ""}${!loopModeEdit ? ` · ${notes.length ? notes.join(" – ") : "Notes unavailable"}` : ""}`
      : "No chord selected";
  }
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

function rhythmSlider(label: string, setting: string, max: number, value: number): string {
  return `<div class="rhythm-control">
    <label class="rhythm-control-heading"><span>${label}</span><span class="rhythm-value"><input type="number" min="0" max="${max}" value="${value}" data-tone-setting="${setting}" aria-label="${label}" /><span aria-hidden="true">%</span></span></label>
    <input type="range" min="0" max="${max}" value="${value}" data-tone-setting="${setting}-slider" data-tone-range="${setting}" aria-label="${label} slider" />
  </div>`;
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
  const firstChordName = family.chords[0]?.full_name ?? "chord";
  const progressionName = state.savedLoopDraft.trim() || "untitled_loop";
  const status = escapeHtml(state.status);
  const auditionNotes = !loopModeEdit && selectedNode ? diagramNotes(state, selectedNode).names : [];
  const initialIds = new Set(graphHeadIds(state.graph));
  const midiPort = state.settings.midiPorts.find((port) => port.id === state.settings.midiPortId);
  const midiReady = state.settings.midiEnabled && midiBackendRef !== null && !!midiPort;
  const midiLabel = midiReady ? midiPort.name : state.settings.midiEnabled ? "Reconnect MIDI" : "Connect MIDI";
  const viewActionLabel = state.graphLoopOnly ? "Exit full view" : state.graphFullView ? "Loop only view" : "Full view";
  const platformStatusMarkup = `<p class="platform-status" data-platform-status role="status" ${Object.values(platformStatuses).some(Boolean) ? "" : "hidden"}>${escapeHtml(Object.values(platformStatuses).filter(Boolean).join(" "))}</p>`;

  rootEl.innerHTML = `
    <div class="stage-shell ${state.graphFullView ? "graph-full-view" : ""} ${state.graphLoopOnly ? "graph-loop-only" : ""} ${state.expandedNodeId !== null ? "picker-expanded" : ""}">
      <header class="app-header">
        <div class="brand"><button class="brand-mark app-menu-trigger" data-action="app-menu" data-focus-key="app-menu" type="button" aria-label="Open app menu" aria-haspopup="dialog" aria-expanded="${state.settings.showAppMenuPanel}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><div><span class="brand-name">sonic saucepan</span><span class="brand-subtitle">your little loop lab</span></div></div>
        <div class="header-actions">
          <button class="header-button midi-button ${midiReady ? "connected" : ""}" data-action="settings" data-focus-key="midi" type="button" aria-label="${escapeAttr(midiLabel)}" title="${escapeAttr(midiLabel)}"><span class="midi-dot"></span><span class="midi-label-full">${escapeHtml(midiLabel)}</span><span class="midi-label-short" aria-hidden="true">MIDI</span></button>
          <button class="header-button" data-action="saved-loops" data-focus-key="saved" type="button">Loops</button>
        </div>
        ${state.graphLoopOnly ? "" : storageStatusMarkup() + platformStatusMarkup}
      </header>
      <main class="workspace">
        <section class="graph-panel" aria-label="Chord graph">
          <div class="graph-heading">
            <div><span class="eyebrow">YOUR LOOP</span><h1>${escapeHtml(progressionName.replaceAll("_", " "))}</h1></div>
            <div class="key-popover-anchor">
              <button class="key-pill" data-action="tone-popover" data-focus-key="key" type="button" aria-label="Change key and tempo, currently ${escapeAttr(state.settings.centralTone)}, ${state.settings.bpm} BPM" aria-haspopup="dialog" aria-expanded="${tonePopoverOpen}"><span class="key-pill-label">Key & tempo</span><strong>${escapeHtml(state.settings.centralTone)}</strong><span data-key-tempo-bpm>${state.settings.bpm} BPM</span><span class="key-pill-arrow" aria-hidden="true"></span></button>
              ${tonePopoverOpen ? `
                <section class="tone-popover" role="dialog" aria-label="Key and tempo" tabindex="-1">
                  <div class="tone-popover-heading"><strong>Key & tempo</strong><button type="button" data-tone-action="close" aria-label="Close key and tempo">×</button></div>
                  <p class="panel-intro">Changing the central tone transposes the progression.</p>
                  <div class="tone-control">
                    <span class="tone-control-label">Central tone</span>
                    <div class="tone-row">
                      <button type="button" data-tone-action="tone-prev" aria-label="Previous central tone">‹</button>
                      <select data-tone-setting="central-tone" aria-label="Central tone">${CENTRAL_TONES.map((tone) => `<option value="${escapeAttr(tone)}" ${tone === state.settings.centralTone ? "selected" : ""}>${escapeHtml(tone)}</option>`).join("")}</select>
                      <button type="button" data-tone-action="tone-next" aria-label="Next central tone">›</button>
                    </div>
                  </div>
                  <div class="tempo-control">
                    <label class="tempo-heading"><span>Tempo</span><span class="tempo-value"><input type="number" min="40" max="240" step="1" value="${state.settings.bpm}" data-tone-setting="bpm" aria-label="Tempo in BPM" /><span aria-hidden="true">BPM</span></span></label>
                    <div class="bpm-row">
                      <button type="button" data-tone-action="bpm-minus" aria-label="Decrease BPM">−</button>
                      <input type="range" min="40" max="240" step="1" value="${state.settings.bpm}" data-tone-setting="bpm-slider" data-tone-range="bpm" aria-label="Tempo slider" />
                      <button type="button" data-tone-action="bpm-plus" aria-label="Increase BPM">+</button>
                    </div>
                  </div>
                  <details class="rhythm-section">
                    <summary>Rhythm / timing</summary>
                    <div class="rhythm-grid">
                      <label><span>Time signature</span><select data-tone-setting="time-signature" aria-label="Time signature">${TIME_SIGNATURES.map((v) => `<option value="${v}" ${v === state.settings.timeSignature ? "selected" : ""}>${v}</option>`).join("")}</select></label>
                      <label><span>Beats per chord</span><select data-tone-setting="beats-per-chord" aria-label="Beats per chord">${BEATS_PER_CHORD_OPTIONS.map((v) => `<option value="${v}" ${v === state.settings.beatsPerChord ? "selected" : ""}>${bpcLabel(v)}</option>`).join("")}</select></label>
                      ${rhythmSlider("Swing", "swing", 75, state.settings.swing)}
                      ${rhythmSlider("Humanize", "humanize", 100, state.settings.humanizeAmount)}
                      ${rhythmSlider("Accent strength", "accent", 150, state.settings.accentStrength)}
                      ${rhythmSlider("Layer width", "layer-width", 100, state.settings.layerWidth)}
                    </div>
                  </details>
                </section>
              ` : ""}
            </div>
          </div>
          ${state.graphLoopOnly ? `<div class="graph-notices">${storageStatusMarkup()}${platformStatusMarkup}</div>` : ""}
          <div class="graph-canvas-wrap">
            <canvas class="webgl-stage" aria-label="Chord graph. Open Keyboard controls for accessible graph nodes and commands."></canvas>
            <div class="overlay" aria-hidden="true"></div>
            ${sequence.length === 0 ? `<div class="canvas-empty-state"><span>${loopModeEdit ? "Start your loop" : "No chords to play"}</span><button class="canvas-empty-add" data-action="start-loop" data-focus-key="empty-add" type="button" ${loopModeEdit ? "" : 'disabled title="Switch to Edit mode to add chords"'}>+ Add ${escapeHtml(firstChordName)}</button>${!loopModeEdit ? "<small>Switch to Edit mode or use the progression editor to add chords</small>" : state.graphFullView ? "" : "<small>Or choose another chord in the progression</small>"}</div>` : !loopModeEdit && selectedNode ? `<div class="canvas-hint audition-hint" role="status"><strong>Selected · ${escapeHtml(selectedLabel)}</strong><span>Notes: ${auditionNotes.length ? escapeHtml(auditionNotes.join(" – ")) : "unavailable"}</span><small>${status}</small></div>` : `<div class="canvas-hint">${state.expandedNodeId !== null ? "Choose a group, then a chord <span>·</span> Tap node to close" : "+ copies a chord <span>·</span> × removes it <span>·</span> Tap a node to explore"}</div>`}
            <details class="graph-keyboard" ${graphKeyboardOpen ? "open" : ""}>
              <summary data-focus-key="graph-keyboard">Keyboard controls</summary>
              <div class="graph-keyboard-content">
                <p>${loopModeEdit ? "While focus is here: [ / ] previous / next node; C copy; Delete remove; arrows pan; Shift + arrows move node; F fit; + / − zoom; O open or close picker; D chord details." : "Choose a node to play it and see its notes. [ / ] previous / next node; arrows pan; F fits; + / − zoom."}</p>
                ${loopModeEdit ? "<p>Choose a node, then open the picker and choose a group and chord. Escape closes the picker.</p>" : ""}
                <div class="graph-keyboard-nodes" role="group" aria-label="Graph nodes">
                  ${groups.map((group, groupIndex) => group.map((node, index) => {
                    const playing = Object.values(performTracks).some((track) => track.cursorNodeId === node.id);
                    const name = `Loop ${groupIndex + 1}, step ${index + 1}, ${effectiveNodeChordLabel(state, node)}${initialIds.has(node.id) ? ", loop head" : ""}${node.muted ? ", muted" : ""}`;
                    return `<button type="button" data-graph-node="${node.id}" data-focus-key="graph-node-${node.id}" data-node-name="${escapeAttr(name)}" aria-label="${escapeAttr(name + (playing ? ", playing" : ""))}" aria-pressed="${node.id === state.graph.selectedNodeId}">${escapeHtml(effectiveNodeChordLabel(state, node))}${initialIds.has(node.id) ? " ↻" : ""}</button>`;
                  }).join("")).join("") || "<span>No graph nodes yet.</span>"}
                </div>
                ${selectedNode ? `<button type="button" data-graph-picker data-focus-key="graph-picker" aria-expanded="${state.expandedNodeId !== null}" ${loopModeEdit ? "" : 'disabled title="Switch to Edit mode to open the chord picker"'}>${state.expandedNodeId !== null ? "Close chord picker" : "Open chord picker"}</button>
                ${state.expandedNodeId !== null ? `<div class="graph-keyboard-choices" role="group" aria-label="Chord groups">
                  ${visibleFamilyIndices(state).map((index) => `<button type="button" data-graph-family="${index}" data-focus-key="graph-family-${index}" aria-pressed="${state.chordFanVisible && index === state.selectedFamilyIndex}">${escapeHtml(state.catalog.families[index].name)}</button>`).join("") || "<span>No chord groups available for this style.</span>"}
                </div>
                ${state.chordFanVisible ? `<div class="graph-keyboard-choices" role="group" aria-label="Chords in ${escapeAttr(family.name)}">
                  ${family.chords.map((chord, index) => `<button type="button" data-graph-chord="${index}" data-focus-key="graph-chord-${index}" aria-pressed="${selectedNode.customChordEnabled !== true && (selectedNode.chordId ? selectedNode.chordId === chord.id : !chord.id && selectedNode.chordName === chord.full_name)}">${escapeHtml(chord.full_name)}</button>`).join("")}
                </div>` : ""}` : ""}` : ""}
                <span class="sr-only" role="status">${status}</span>
              </div>
            </details>
            ${state.graphFullView ? `<span class="sr-only" role="status">${status}</span>` : ""}
            <div class="canvas-tools" role="group" aria-label="Graph view controls">
              <button class="loop-mode-toggle ${loopModeEdit ? "edit" : "audition"}" data-action="loop-mode" data-focus-key="loop-mode" type="button" aria-pressed="${loopModeEdit}" aria-label="${loopModeEdit ? "Edit mode, loop on" : "Play chords mode, loop off"}" title="${loopModeEdit ? "Edit mode · Switch to Play chords" : "Play chords mode · Switch to Edit"}">${graphIcon(loopModeEdit ? "edit" : "audition")}</button>
              <button data-action="recenter" data-focus-key="recenter" type="button" aria-label="Fit loop" title="Fit loop">${graphIcon("fit")}</button>
              <button data-action="full-view" data-focus-key="full-view" type="button" aria-label="${viewActionLabel}" title="${viewActionLabel}">${graphIcon(state.graphLoopOnly ? "collapse" : "expand")}</button>
              <button data-action="undo" data-focus-key="graph-undo" type="button" aria-label="Undo graph edit" title="Undo graph edit" ${!loopModeEdit || undoGraphHistory.length === 0 ? "disabled" : ""}>${graphIcon("undo")}</button>
              <button data-action="redo" data-focus-key="graph-redo" type="button" aria-label="Redo graph edit" title="Redo graph edit" ${!loopModeEdit || redoGraphHistory.length === 0 ? "disabled" : ""}>${graphIcon("redo")}</button>
              ${state.graphFullView ? `<button data-action="perform-options" data-focus-key="graph-sound" type="button" aria-label="Sound" title="Sound">${graphIcon("sound")}</button>` : ""}
              ${state.graphLoopOnly ? `<button data-action="perform" data-focus-key="graph-play" type="button" aria-label="${!loopModeEdit ? "Loop playback unavailable in Play chords mode" : performPlaying ? "Pause loop" : "Play loop"}" ${sequence.length === 0 || !loopModeEdit ? "disabled" : ""}><span aria-hidden="true">${performPlaying ? "Ⅱ" : "▶"}</span></button>` : ""}
              <button data-action="${sequence.length === 0 ? "start-loop" : "add"}" data-focus-key="graph-add" type="button" aria-label="${sequence.length === 0 ? `Add ${escapeAttr(firstChordName)}` : `Copy ${escapeAttr(selectedLabel)} after itself`}" title="${!loopModeEdit ? "Switch to Edit mode to add chords" : sequence.length === 0 ? `Add ${escapeAttr(firstChordName)}` : `Copy ${escapeAttr(selectedLabel)} after itself`}" ${loopModeEdit ? "" : "disabled"}>${graphIcon("add")}</button>
              <button data-action="remove" data-focus-key="graph-remove" type="button" aria-label="Remove selected chord" title="${loopModeEdit ? "Remove selected chord" : "Switch to Edit mode to remove chords"}" ${sequence.length === 0 || !loopModeEdit ? "disabled" : ""}>${graphIcon("remove")}</button>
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
            <div class="picker-choice-row"><span>${isAdding ? "First chord of new loop" : !selectedNode ? "Choose your first chord" : "Choose a chord"}</span>${isAdding ? '<button class="picker-cancel" data-action="cancel-add" data-focus-key="cancel-add" type="button">Cancel</button>' : ""}<label class="family-picker"><span class="sr-only">Chord group</span><select data-action="family" data-focus-key="family" aria-describedby="group-description">${visibleFamilyIndices(state).map((index) => `<option value="${index}" ${index === state.selectedFamilyIndex ? "selected" : ""}>${escapeHtml(state.catalog.families[index].name)}</option>`).join("")}</select></label></div>
            <p class="picker-description" id="group-description">${escapeHtml(family.description ?? "Choose a chord from this group.")}</p>
          </div>
          <div class="chords-scroll" aria-label="Choose a chord">
            ${family.chords.map((chord, index) => {
              const selected = !isAdding && selectedNode?.customChordEnabled !== true && !!selectedNode
                && (selectedNode.chordId ? selectedNode.chordId === chord.id : !chord.id && selectedNode.chordName === chord.full_name);
              return `<button class="chord-chip ${selected ? "selected" : ""}" data-chord-index="${index}" data-focus-key="chord-${index}" aria-pressed="${selected}" type="button"><strong>${escapeHtml(chord.full_name)}</strong><span>${escapeHtml(chord.numeral ?? "chord")}</span></button>`;
            }).join("")}
          </div>
          <div class="editor-actions">
            <button data-action="edit-node" data-focus-key="edit-node" type="button" aria-label="Edit selected chord" ${!selectedNode ? "disabled" : ""}>Chord details</button>
            <button data-action="remove" data-focus-key="remove" type="button" ${!selectedNode ? "disabled" : ""}>Remove</button>
            <details class="loop-actions"><summary>Loop actions</summary><div class="loop-actions-menu"><button data-action="add-initial" data-focus-key="add-initial" type="button" ${!selectedNode ? "disabled" : ""}>Add parallel loop</button><button data-action="share-chord-sheet" type="button" ${!selectedNode ? "disabled" : ""}>Share chord sheet</button><button data-action="clear-workspace" type="button" ${!selectedNode ? "disabled" : ""}>Clear workspace</button></div></details>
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
        <button class="transport-play perform ${performPlaying ? "playing" : "paused"}" data-action="perform" data-focus-key="play" type="button" aria-label="${!loopModeEdit ? "Loop playback unavailable in Play chords mode" : performPlaying ? "Pause loop" : "Play loop"}" ${sequence.length === 0 || !loopModeEdit ? "disabled" : ""}><span aria-hidden="true">${performPlaying ? "Ⅱ" : "▶"}</span></button>
        <div class="transport-copy"><strong>${!loopModeEdit ? "Play chords mode" : performPlaying ? "Playing loop" : sequence.length === 0 ? "Add a chord to play" : "Ready to play"}</strong><span>${loopModeEdit ? `${state.settings.bpm} BPM · ${state.settings.timeSignature} time` : "Tap a chord to audition · Turn Edit on to loop"}</span></div>
        ${state.settings.debugFooterEnabled ? "" : '<button class="debug-enable-button" data-debug-action="enable" type="button" aria-label="Enable debug console">Debug</button>'}
        <button class="sound-button" data-action="perform-options" data-focus-key="sound" type="button"><span aria-hidden="true">☷</span> Sound <span class="sound-arrow" aria-hidden="true">↗</span></button>
      </footer>
      ${buildSettingsPanel(state, storageStatusMarkup())}
      ${buildAppMenuPanel(state)}
      ${buildPerformPanel(state)}
      ${buildNodeTimingPanel(state)}
      ${buildSavedLoopsPanel(state)}
    </div>
  `;
}

function graphIcon(icon: "fit" | "expand" | "collapse" | "sound" | "add" | "remove" | "undo" | "redo" | "edit" | "audition"): string {
  const paths = {
    edit: '<path d="M4 20h4l11-11-4-4L4 16v4zM13 7l4 4"/>',
    audition: '<path d="M9 18V5l10-2v13M9 8l10-2"/><ellipse cx="6.5" cy="18.5" rx="2.5" ry="1.5"/><ellipse cx="16.5" cy="16.5" rx="2.5" ry="1.5"/>',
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

function buildAppMenuPanel(state: AppState): string {
  const activeStyle = CHORD_STYLES.find((style) => style.id === state.activeStyleId);
  return `
    <div class="settings-modal app-menu-modal ${state.settings.showAppMenuPanel ? "open" : ""}" aria-hidden="${state.settings.showAppMenuPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-app-menu-action="close" aria-label="Close app menu"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="App menu">
        <header class="settings-header"><h2>App menu</h2><button class="settings-close" data-app-menu-action="close" aria-label="Close app menu">×</button></header>
        <div class="settings-fields">
          <label class="settings-field">
            <span>Chord style</span>
            <select data-app-menu-setting="chord-style" data-focus-key="chord-style">
              ${!activeStyle ? `<option value="${escapeAttr(state.activeStyleId)}" selected>Unavailable: ${escapeHtml(state.activeStyleId)}</option>` : ""}
              ${CHORD_STYLES.map((style) => `<option value="${escapeAttr(style.id)}" ${style.id === state.activeStyleId ? "selected" : ""}>${escapeHtml(style.name)}</option>`).join("")}
            </select>
          </label>
          <p class="panel-intro">Chord style changes available choices, not existing progressions, instruments, or effects. ${escapeHtml(styleAvailabilityMessage(state.catalog, state.activeStyleId))}</p>
          <label class="settings-field inline"><span>Always Play Chords</span><input type="checkbox" data-app-menu-setting="always-play-chords" ${state.settings.alwaysPlayChords ? "checked" : ""} /></label>
          <label class="settings-field inline"><span>Debug console</span><input type="checkbox" data-app-menu-setting="debug-footer" ${state.settings.debugFooterEnabled ? "checked" : ""} /></label>
          <details class="app-help"><summary>Help</summary>
            <h3>Graph</h3><p>Pan and zoom the canvas. In Edit mode, tap nodes or use the controls to copy, remove, and change chords.</p>
            <h3>Loop / Play chords</h3><p>Edit mode loops the graph. Play chords pauses looping; tap or keyboard-select a node to hear it and see its notes without changing the progression.</p>
            <h3>Key / tempo</h3><p>Use the Key & tempo pill to transpose and set BPM. Rhythm / timing contains time signature and timing controls.</p>
            <h3>Keyboard</h3><p>Use [ and ] to move between nodes, C to copy, Delete to remove, arrows to pan, Shift + arrows to move nodes, and F to fit.</p>
            <h3>MIDI</h3><p>Use the MIDI header button to connect a port and choose channels. If MIDI is unavailable, local audio remains available.</p>
          </details>
          <p class="panel-feedback" role="status">${escapeHtml(state.status)}</p>
        </div>
      </section>
    </div>
  `;
}

function buildPerformPanel(state: AppState): string {
  const settings = state.settings;
  const waveformOptions = WAVEFORMS
    .map((wave) => `<option value="${wave}" ${wave === settings.waveform ? "selected" : ""}>${escapeHtml(wave[0].toUpperCase() + wave.slice(1))}</option>`)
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
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Sound">
        <header class="settings-header">
          <h2>Sound</h2>
          <button class="settings-close" data-perform-action="close" aria-label="Close perform options">×</button>
        </header>
        <div class="settings-fields">
          ${storageStatusMarkup()}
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
          ${storageStatusMarkup()}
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
            ${storageStatusMarkup()}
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
          ${storageStatusMarkup()}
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
let loopModeEdit = true;
let priorEditSelectionId = -1;
let tonePopoverOpen = false;
let toneSliderPointerId: number | null = null;
let toneSliderHistoryRecorded = false;

function graphHistoryEntry(graph: LoopGraph, settings?: AppSettings): GraphHistoryEntry {
  const offsets: GraphHistoryEntry["nodeOffsets"] = {};
  for (const id of Object.keys(graph.nodes)) {
    const offset = nodeOffsets[Number(id)];
    if (offset) offsets[Number(id)] = { ...offset };
  }
  return {
    graph: cloneGraph(graph),
    nodeOffsets: offsets,
    centralTone: settings?.centralTone,
    bpm: settings?.bpm,
  };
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
  destination.push({ ...graphHistoryEntry(state.graph, state.settings), reflowedNodeIds: entry.reflowedNodeIds });
  if (graphSequence(entry.graph).length === 0) stopPerformLoop();
  trimNodeOffsets(entry.graph);
  for (const [id, offset] of Object.entries(entry.nodeOffsets)) {
    if (!nodeOffsets[Number(id)] || entry.reflowedNodeIds?.includes(Number(id))) {
      nodeOffsets[Number(id)] = { ...offset };
      nodeVelocities[Number(id)] = { vx: 0, vy: 0 };
    }
  }
  const selectedNode = entry.graph.nodes[entry.graph.selectedNodeId];
  saveGraph(entry.graph);
  const centralTone = entry.centralTone ? normalizeCentralTone(entry.centralTone) : state.settings.centralTone;
  const bpm = entry.bpm === undefined ? state.settings.bpm : clamp(entry.bpm, 40, 240);
  const catalog = centralTone === state.settings.centralTone
    ? state.catalog
    : transposeCatalogForCentralTone(CATALOG_TEMPLATE, centralTone);
  const settings = { ...state.settings, centralTone, bpm };
  const match = findPickerChord({ ...state, graph: entry.graph, catalog, settings }, selectedNode);
  saveSettings(settings);
  restoringGraphHistory = true;
  try {
    store.setState({
      catalog,
      graph: entry.graph,
      settings,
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

const NODE_FLOAT_PIXELS = 4;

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
  const linkDist = Math.max(100, layout.centerRadius / sceneZoom * 2.8);
  const sequence = graphSequence(store.getState().graph);
  const radii: Record<number, number> = {};
  for (const node of sequence) {
    if (!nodeOffsets[node.id]) nodeOffsets[node.id] = { x: (Math.random() - 0.5) * 60, y: (Math.random() - 0.5) * 60 };
    radii[node.id] = Math.max(28, layout.centerRadius / sceneZoom * 0.8)
      + NODE_FLOAT_PIXELS * 2 / sceneZoom;
  }
  return stepGraphForces(sequence, nodeOffsets, nodeVelocities, linkDist, radii, forcePinnedNodeId);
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
    if (viewportAnimation) {
      const t = reducedMotion.matches ? 1 : clamp((now - viewportAnimation.startMs) / 220, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      scenePan.x = viewportAnimation.from.x + (viewportAnimation.to.x - viewportAnimation.from.x) * eased;
      scenePan.y = viewportAnimation.from.y + (viewportAnimation.to.y - viewportAnimation.from.y) * eased;
      sceneZoom = viewportAnimation.from.zoom + (viewportAnimation.to.zoom - viewportAnimation.from.zoom) * eased;
      if (t === 1) {
        viewportAnimation = null;
        saveInteractionState();
      }
    }
    paintScene(canvas);
    if (!reducedMotion.matches || ke > 0.05 || hasActivePulses(now) || hasActiveTransitions(now) || viewportAnimation) requestSceneFrame();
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
  root.querySelectorAll<HTMLButtonElement>("[data-graph-node]").forEach((button) => {
    button.setAttribute("aria-label", `${button.dataset.nodeName ?? ""}${playingIds.has(Number(button.dataset.graphNode)) ? ", playing" : ""}`);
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
  const match = customPlayback ? null : findChordInCatalog(state.catalog, node.chordName, node.chordId);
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
    const keepCatalogSelection = performPlaying || !match || state.catalog.families[match.familyIndex].styleId !== state.activeStyleId;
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
    const match = node && !customPlayback ? findChordInCatalog(catalog, node.chordName, node.chordId) : null;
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
    const match = node && !customPlayback ? findChordInCatalog(state.catalog, node.chordName, node.chordId) : null;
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
  if (!prepareAudioContext()) return;
  platformStatuses.lifecycle = "";
  performPlaying = true;
  headIds.forEach((headId, headIndex) => {
    startPerformTrack(headId, headIndex, resetCursor ? null : (previousTracks[headId]?.cursorNodeId ?? null));
  });
  metronomeEighth = 0;
  metronomeStep();
}

function togglePerformPlayback(): void {
  if (!loopModeEdit) return;
  const state = store.getState();
  if (performPlaying) {
    stopPerformLoop();
    store.setState({ status: "Loop paused" });
    return;
  }
  if (graphHeadIds(state.graph).length === 0) return;
  const metronomeWasEnabled = state.settings.metronomeEnabled;
  startPerformLoop({ resetCursor: true });
  if (performPlaying && (!metronomeWasEnabled || store.getState().settings.metronomeEnabled)) {
    store.setState({ status: "Playing loop" });
  }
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
    const radius = Math.max(28 * sceneZoom, layout.centerRadius * 0.8);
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

function animateViewport(target: Viewport): void {
  if (reducedMotion.matches) {
    viewportAnimation = null;
    scenePan = { x: target.x, y: target.y };
    sceneZoom = target.zoom;
    saveInteractionState();
  } else {
    viewportAnimation = {
      from: { ...scenePan, zoom: sceneZoom },
      to: target,
      startMs: performance.now(),
    };
  }
  requestSceneFrame();
}

function panTowardsNode(canvas: HTMLCanvasElement, nodeId: number, amount = 0.88, zoom = sceneZoom): void {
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
  const targetPanX = -offset.x * zoom;
  const targetPanY = -offset.y * zoom;
  const panAmount = clamp(amount, 0, 1);
  const endPanX = startPanX + (targetPanX - startPanX) * panAmount;
  const endPanY = startPanY + (targetPanY - startPanY) * panAmount;
  animateViewport({ x: endPanX, y: endPanY, zoom });
}

function centerGraph(): void {
  const state = store.getState();
  const sequence = graphSequence(state.graph);
  const offsets = sequence.map((node) => nodeOffsets[node.id] ?? { x: 0, y: 0 });
  if (!offsets.length) return;
  const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const radius = Math.max(28, Math.min(rect.width, rect.height) * 0.14);
  const radii = sequence.map((node) => node.id === state.expandedNodeId
    ? Math.max(radius, Math.min(rect.width, rect.height) * 0.44) : radius);
  const minX = Math.min(...offsets.map((point, index) => point.x - radii[index])) - 30;
  const maxX = Math.max(...offsets.map((point, index) => point.x + radii[index])) + 30;
  const minY = Math.min(...offsets.map((point, index) => point.y - radii[index])) - 30;
  const maxY = Math.max(...offsets.map((point, index) => point.y + radii[index])) + 30;
  const zoom = clamp(Math.min((rect.width - 24) / (maxX - minX), (rect.height - 70) / (maxY - minY), 1.25), 0.30, 1.85);
  animateViewport({ x: -(minX + maxX) * zoom / 2, y: -(minY + maxY) * zoom / 2, zoom });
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
  if (selected && loopModeEdit) {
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
    ctx.fillStyle = "#1c303f";
    ctx.fill();
    ctx.strokeStyle = "#a8c4d2";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (view.isSelected) {
      ctx.beginPath();
      ctx.arc(view.x, view.y, view.radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = "#9bd6ff";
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
    ctx.font = `700 ${centerFontPx}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(view.displayChordLabel, view.x, view.y - view.radius * 0.18, view.radius * 1.6);
    if (isHead) {
      ctx.fillStyle = "#ffce8a";
      ctx.font = `600 ${Math.max(6, Math.min(9, view.radius * 0.25))}px system-ui, sans-serif`;
      ctx.fillText("START", view.x, view.y - view.radius * 0.62);
    }
    ctx.save();
    if (!loopModeEdit) ctx.globalAlpha = 0.55;
    const controls = nodeControls(view);
    for (const [kind, control] of Object.entries(controls)) {
      ctx.beginPath();
      ctx.arc(control.x, control.y, control.radius, 0, Math.PI * 2);
      ctx.fillStyle = !loopModeEdit ? "#26343d" : kind === "add" ? "#17425b" : "#513640";
      ctx.fill();
      ctx.strokeStyle = !loopModeEdit ? "#a3afb7" : kind === "add" ? "#9bd6ff" : "#ffc0b5";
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
    ctx.restore();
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
        ctx.font = "600 12px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(labels[index], 0, 0, arcWidth);
        ctx.restore();
      });
    };
    const selectedNode = state.graph.nodes[selectedView.nodeId];
    const currentChord = selectedNode && selectedNode.customChordEnabled !== true
      ? findChordInCatalog(state.catalog, selectedNode.chordName, selectedNode.chordId)
      : null;
    const currentChordInFamily = selectedNode && selectedNode.customChordEnabled !== true
      ? findChordInCatalog({ families: [getSelectedChordFamily(state)] }, selectedNode.chordName, selectedNode.chordId)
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
type Viewport = { x: number; y: number; zoom: number };
let viewportAnimation: { from: Viewport; to: Viewport; startMs: number } | null = null;
let modalTriggerKey: string | null = null;
let graphKeyboardOpen = false;

type ModalHistoryEntry = {
  kind: "settings" | "app" | "sound" | "loops" | "node" | "sheet";
  trigger: string | null;
  nodeId?: number;
};

const MODAL_HISTORY_KEY = "__sonicSaucepanModal";
const modalHistorySession = `${Date.now()}-${Math.random()}`;
let applyingModalHistory = false;
let modalHistoryClosePending = false;

function currentModalHistoryEntry(): ModalHistoryEntry | null {
  const marker = window.history.state?.[MODAL_HISTORY_KEY];
  return marker?.session === modalHistorySession ? marker.entry : null;
}

function replaceModalHistoryEntry(entry: ModalHistoryEntry | null): void {
  const state = { ...window.history.state };
  if (entry) state[MODAL_HISTORY_KEY] = { session: modalHistorySession, entry };
  else delete state[MODAL_HISTORY_KEY];
  window.history.replaceState(state, "");
}

function pushModalHistoryEntry(entry: ModalHistoryEntry): void {
  if (applyingModalHistory || modalHistoryClosePending) return;
  window.history.pushState({
    ...window.history.state,
    [MODAL_HISTORY_KEY]: { session: modalHistorySession, entry },
  }, "");
}

function closeModalHistoryEntry(kind: ModalHistoryEntry["kind"]): void {
  if (applyingModalHistory || modalHistoryClosePending || currentModalHistoryEntry()?.kind !== kind) return;
  modalHistoryClosePending = true;
  window.history.back();
}

function appModalHistoryEntry(state: AppState): ModalHistoryEntry | null {
  if (state.settings.showPanel) return { kind: "settings", trigger: modalTriggerKey };
  if (state.settings.showAppMenuPanel) return { kind: "app", trigger: modalTriggerKey };
  if (state.settings.showPerformPanel) return { kind: "sound", trigger: modalTriggerKey };
  if (state.settings.showSavedLoopsPanel) return { kind: "loops", trigger: modalTriggerKey };
  if (state.settings.showNodeTimingPanel && state.nodeTimingModalNodeId !== null) {
    return { kind: "node", trigger: modalTriggerKey, nodeId: state.nodeTimingModalNodeId };
  }
  return null;
}

function closeAppModal(entry: ModalHistoryEntry): void {
  if (entry.kind === "settings") updateSettings({ showPanel: false }, "Settings closed");
  else if (entry.kind === "app") updateSettings({ showAppMenuPanel: false }, "App menu closed");
  else if (entry.kind === "sound") updateSettings({ showPerformPanel: false }, "Perform options closed");
  else if (entry.kind === "loops") updateSettings({ showSavedLoopsPanel: false }, "Saved loops closed");
  else if (entry.kind === "node") closeNodeTimingPanel();
  else {
    const dialog = document.querySelector<HTMLDialogElement>("dialog.chord-sheet-dialog[open]");
    if (dialog) {
      dialog.setAttribute("data-history-closing", "");
      dialog.close();
    }
  }
}

function restoreModalHistoryEntry(entry: ModalHistoryEntry): boolean {
  modalTriggerKey = entry.trigger;
  if (entry.kind === "settings") {
    updateSettings({ showPanel: true }, "MIDI panel opened");
    if (store.getState().settings.midiEnabled) void refreshMidiPorts();
  } else if (entry.kind === "app") {
    updateSettings({ showAppMenuPanel: true }, "App menu opened");
  } else if (entry.kind === "sound") {
    updateSettings({ showPerformPanel: true }, "Sound opened");
  } else if (entry.kind === "loops") {
    openSavedLoopsPanel(entry.trigger);
  } else if (entry.kind === "node") {
    if (entry.nodeId === undefined || !store.getState().graph.nodes[entry.nodeId]) return false;
    openNodeTimingPanel(entry.nodeId);
  } else {
    if (!progressionGroups(store.getState().graph).length) return false;
    openChordSheet(store.getState());
  }
  return true;
}

// A reload starts with closed dialogs, so discard and leave its modal entry.
if (window.history.state?.[MODAL_HISTORY_KEY]) {
  replaceModalHistoryEntry(null);
  modalHistoryClosePending = true;
  window.history.back();
}

window.addEventListener("popstate", () => {
  const target = currentModalHistoryEntry();
  const current = appModalHistoryEntry(store.getState())
    ?? (document.querySelector("dialog.chord-sheet-dialog[open]") ? { kind: "sheet" as const, trigger: null } : null);
  if (modalHistoryClosePending) {
    modalHistoryClosePending = false;
    if (current) {
      pushModalHistoryEntry(current);
      return;
    }
  }
  applyingModalHistory = true;
  try {
    if (current) closeAppModal(current);
    if (target && !restoreModalHistoryEntry(target)) replaceModalHistoryEntry(null);
  } finally {
    applyingModalHistory = false;
  }
});

function selectGraphNode(nodeId: number, expandIfSelected = false, fromEditor = false): void {
  const state = store.getState();
  const node = state.graph.nodes[nodeId];
  if (!node) return;
  if (!loopModeEdit && !fromEditor) {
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
  if (expand) {
    const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const diameter = Math.min(rect.width, rect.height) * 0.88;
      const zoom = window.matchMedia("(max-width: 700px)").matches
        ? 1
        : diameter > 0
          ? clamp(Math.min(sceneZoom, (rect.width - 32) / diameter, (rect.height - 110) / diameter), 0.30, 1.85)
          : sceneZoom;
      panTowardsNode(canvas, nodeId, 1, zoom);
    }
  }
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
    status: `Browsing ${CHORD_STYLES.find((style) => style.id === styleId)?.name ?? styleId} chords`,
  });
}

function cancelAdd(): void {
  store.setState({ chordPickerMode: "change", status: "Addition cancelled. Your loop is unchanged." });
  root.querySelector<HTMLElement>("[data-focus-key='graph-add']")?.focus({ preventScroll: true });
}

function selectChord(index: number, fromEditor = false): void {
  const state = store.getState();
  const family = getSelectedChordFamily(state);
  const next = wrapIndex(index, family.chords.length);
  const chosen = family.chords[next];
  if (!chosen) return;

  if (!selectedGraphNode(state) || state.chordPickerMode === "add-layer") {
    addInitialNode(chosen, fromEditor);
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
    ? withSelectedNodeChord(state.graph, chosen)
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
  if (!loopModeEdit) {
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
    pendingGraphHistoryEntry = { ...graphHistoryEntry(state.graph), reflowedNodeIds };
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
  if (!loopModeEdit && !fromEditor) return;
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
  if (!loopModeEdit && !fromEditor) {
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
  pendingGraphHistoryEntry = graphHistoryEntry(state.graph);
  if (graphSequence(graph).length === 0) stopPerformLoop();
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
  viewportAnimation = null;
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

  if (!saveSavedLoops(savedLoops)) return false;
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
      if (!saveCurrentLoopState()) return;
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
    showAppMenuPanel: false,
    showPerformPanel: false,
    showSavedLoopsPanel: false,
    midiPorts: state.settings.midiPorts,
  };
  const catalog = transposeCatalogForCentralTone(CATALOG_TEMPLATE, settings.centralTone);
  const graph = identifyLegacyChords(sanitizeLoopGraph(cloneGraph(loop.graph)) ?? createInitialGraph(initialChordName(catalog)), catalog);
  const activeStyleId = loop.activeStyleId ?? "original";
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

  viewportAnimation = null;
  sceneZoom = clamp(Number(loop.sceneZoom) || 1, 0.30, 1.85);
  scenePan = {
    x: Number(loop.scenePan?.x) || 0,
    y: Number(loop.scenePan?.y) || 0,
  };

  const { selectedFamilyIndex, selectedChordIndex } = styleSelection(catalog, activeStyleId, loop.selectedFamilyIndex, loop.selectedChordIndex);

  saveSettings(settings);
  saveGraph(graph);
  const nextState: AppState = {
    ...state,
    catalog,
    activeStyleId,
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
    status: styleAvailabilityMessage(catalog, activeStyleId) || `Loaded loop ${loop.name}`,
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
  shell.querySelector<HTMLButtonElement>("button[data-action='app-menu']")?.addEventListener("click", () => {
    modalTriggerKey = "app-menu";
    updateSettings({ showAppMenuPanel: true }, "App menu opened");
  });
  shell.querySelector<HTMLButtonElement>("button[data-action='tone-popover']")?.addEventListener("click", () => {
    tonePopoverOpen = !tonePopoverOpen;
    render();
  });
  shell.querySelector<HTMLButtonElement>("button[data-action='loop-mode']")?.addEventListener("click", () => {
    loopModeEdit = !loopModeEdit;
    if (!loopModeEdit) {
      priorEditSelectionId = store.getState().graph.selectedNodeId;
      stopPerformLoop();
      store.setState({ expandedNodeId: null, chordFanVisible: false, status: "Play chords mode. Tap a chord to audition it." });
    } else {
      const state = store.getState();
      const restoreId = state.graph.nodes[priorEditSelectionId] ? priorEditSelectionId : state.graph.selectedNodeId;
      const match = findPickerChord(state, state.graph.nodes[restoreId]);
      store.setState({
        graph: { ...state.graph, selectedNodeId: restoreId },
        selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
        selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
        status: "Edit mode. Loop playback remains stopped.",
      });
    }
    render();
  });
  shell.querySelector<HTMLButtonElement>("[data-tone-action='close']")?.addEventListener("click", () => {
    tonePopoverOpen = false;
    render();
    root.querySelector<HTMLElement>("[data-focus-key='key']")?.focus({ preventScroll: true });
  });
  const toneSelect = shell.querySelector<HTMLSelectElement>("select[data-tone-setting='central-tone']");
  toneSelect?.addEventListener("change", () => updateSettings(
    { centralTone: normalizeCentralTone(toneSelect.value) },
    `Central tone set to ${toneSelect.value}; progression transposed`,
  ));
  shell.querySelector<HTMLButtonElement>("[data-tone-action='tone-prev']")?.addEventListener("click", () => {
    const index = CENTRAL_TONES.indexOf(normalizeCentralTone(store.getState().settings.centralTone) as typeof CENTRAL_TONES[number]);
    const tone = CENTRAL_TONES[(index - 1 + CENTRAL_TONES.length) % CENTRAL_TONES.length];
    updateSettings({ centralTone: tone }, `Central tone set to ${tone}; progression transposed`);
  });
  shell.querySelector<HTMLButtonElement>("[data-tone-action='tone-next']")?.addEventListener("click", () => {
    const index = CENTRAL_TONES.indexOf(normalizeCentralTone(store.getState().settings.centralTone) as typeof CENTRAL_TONES[number]);
    const tone = CENTRAL_TONES[(index + 1) % CENTRAL_TONES.length];
    updateSettings({ centralTone: tone }, `Central tone set to ${tone}; progression transposed`);
  });
  const bpmInput = shell.querySelector<HTMLInputElement>("input[data-tone-setting='bpm']");
  bpmInput?.addEventListener("input", () => {
    const bpm = Number(bpmInput.value);
    if (bpmInput.value !== "" && bpm >= 40 && bpm <= 240) updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
  });
  bpmInput?.addEventListener("change", () => {
    const bpm = normalizeBpm(bpmInput.value);
    updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
  });
  shell.querySelector<HTMLButtonElement>("[data-tone-action='bpm-minus']")?.addEventListener("click", () => {
    const bpm = clamp(store.getState().settings.bpm - 1, 40, 240);
    updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
  });
  shell.querySelector<HTMLButtonElement>("[data-tone-action='bpm-plus']")?.addEventListener("click", () => {
    const bpm = clamp(store.getState().settings.bpm + 1, 40, 240);
    updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
  });
  shell.querySelector<HTMLSelectElement>("select[data-tone-setting='time-signature']")?.addEventListener("change", (event) => {
    updateSettings({ timeSignature: normalizeTimeSignature((event.currentTarget as HTMLSelectElement).value) });
  });
  shell.querySelector<HTMLSelectElement>("select[data-tone-setting='beats-per-chord']")?.addEventListener("change", (event) => {
    updateSettings({ beatsPerChord: normalizeBeatsPerChord((event.currentTarget as HTMLSelectElement).value) });
  });
  shell.querySelector<HTMLInputElement>("input[data-tone-setting='swing']")?.addEventListener("input", (event) => {
    updateSettings({ swing: normalizeSwing((event.currentTarget as HTMLInputElement).value) });
  });
  shell.querySelector<HTMLInputElement>("input[data-tone-setting='humanize']")?.addEventListener("input", (event) => {
    updateSettings({ humanizeAmount: normalizeHumanizeAmount((event.currentTarget as HTMLInputElement).value) });
  });
  shell.querySelector<HTMLInputElement>("input[data-tone-setting='accent']")?.addEventListener("input", (event) => {
    updateSettings({ accentStrength: normalizeAccentStrength((event.currentTarget as HTMLInputElement).value) });
  });
  shell.querySelector<HTMLInputElement>("input[data-tone-setting='layer-width']")?.addEventListener("input", (event) => {
    updateSettings({ layerWidth: normalizeLayerWidth((event.currentTarget as HTMLInputElement).value) });
  });
  shell.querySelectorAll<HTMLInputElement>("input[data-tone-range]").forEach((slider) => {
    slider.addEventListener("pointerdown", (event) => {
      toneSliderPointerId = event.pointerId;
      toneSliderHistoryRecorded = false;
    });
    slider.addEventListener("input", () => {
      const value = Number(slider.value);
      switch (slider.dataset.toneRange) {
        case "bpm": updateSettings({ bpm: normalizeBpm(value) }, `Tempo set to ${value} BPM`); break;
        case "swing": updateSettings({ swing: normalizeSwing(value) }); break;
        case "humanize": updateSettings({ humanizeAmount: normalizeHumanizeAmount(value) }); break;
        case "accent": updateSettings({ accentStrength: normalizeAccentStrength(value) }); break;
        case "layer-width": updateSettings({ layerWidth: normalizeLayerWidth(value) }); break;
      }
    });
  });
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
      updateSettings({ showPanel: true }, "MIDI panel opened");
      if (state.settings.midiEnabled) void refreshMidiPorts();
    });
  });

  shell.querySelector<HTMLButtonElement>("button[data-action='add-initial']")?.addEventListener("click", () => {
    progressionOpen = true;
    store.setState({ chordPickerMode: "add-layer", status: "Choose the first chord of your new parallel loop." });
    root.querySelector<HTMLElement>("[data-chord-index]")?.focus();
  });
  shell.querySelector<HTMLButtonElement>("button[data-action='share-chord-sheet']")?.addEventListener("click", () => openChordSheet(store.getState()));
  shell.querySelectorAll<HTMLButtonElement>("button[data-action='start-loop']").forEach((button) => {
    button.addEventListener("click", () => {
      const state = store.getState();
      const chord = getSelectedChordFamily(state).chords[0];
      if (!chord) {
        store.setState({ status: styleAvailabilityMessage(state.catalog, state.activeStyleId) || "Unable to start: no starting chord is available." });
        return;
      }
      addInitialNode(chord);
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
    button.addEventListener("click", () => removeNode(store.getState().graph.selectedNodeId, button.dataset.focusKey === "remove"));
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
    button.addEventListener("click", () => selectChord(Number(button.dataset.chordIndex), true));
  });
  shell.querySelectorAll<HTMLButtonElement>("button[data-node-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const nodeId = Number(button.dataset.nodeId);
      selectGraphNode(nodeId, false, true);
      const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
      if (canvas) panTowardsNode(canvas, nodeId, 1);
    });
  });

  shell.querySelector<HTMLButtonElement>("button[data-action='recenter']")?.addEventListener("click", centerGraph);
  shell.querySelector<HTMLButtonElement>("button[data-action='full-view']")?.addEventListener("click", () => {
    const { graphFullView, graphLoopOnly } = store.getState();
    store.setState({
      graphFullView: !graphLoopOnly,
      graphLoopOnly: graphFullView && !graphLoopOnly,
    });
    centerGraph();
  });

  shell.querySelector<HTMLButtonElement>("button[data-action='saved-loops']")?.addEventListener("click", () => {
    openSavedLoopsPanel("saved");
  });

  shell.querySelectorAll<HTMLButtonElement>("button[data-action='perform']").forEach((button) => {
    button.addEventListener("click", togglePerformPlayback);
  });
}

function openSavedLoopsPanel(trigger: string | null): void {
  modalTriggerKey = trigger;
  const state = store.getState();
  const selectedLoop = state.savedLoops.find((loop) => loop.id === state.savedLoopSelectedId);
  const nextDraft = selectedLoop?.name
    ?? (state.savedLoopDraft.trim() ? state.savedLoopDraft : nextGeneratedLoopName(state.savedLoops));
  if (nextDraft !== state.savedLoopDraft) store.setState({ savedLoopDraft: nextDraft });
  restoreSavedLoopNameFocus = true;
  savedLoopNameCursor = nextDraft.length;
  updateSettings({ showSavedLoopsPanel: true }, "Saved loops opened");
}

function bindAppMenuPanel(shell: HTMLElement): void {
  shell.querySelectorAll<HTMLElement>("[data-app-menu-action='close']").forEach((element) => {
    element.addEventListener("click", () => updateSettings({ showAppMenuPanel: false }, "App menu closed"));
  });
  shell.querySelector<HTMLSelectElement>("select[data-app-menu-setting='chord-style']")?.addEventListener("change", (event) => {
    selectStyle((event.currentTarget as HTMLSelectElement).value);
  });
  shell.querySelector<HTMLInputElement>("input[data-app-menu-setting='always-play-chords']")?.addEventListener("change", (event) => {
    const checked = (event.currentTarget as HTMLInputElement).checked;
    updateSettings({ alwaysPlayChords: checked }, checked ? "Always play chords on" : "Always play chords off");
  });
  shell.querySelector<HTMLInputElement>("input[data-app-menu-setting='debug-footer']")?.addEventListener("change", (event) => {
    const checked = (event.currentTarget as HTMLInputElement).checked;
    updateSettings({ debugFooterEnabled: checked, debugFooterCollapsed: false }, checked ? "Debug console enabled" : "Debug console disabled");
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

    if (!await refreshMidiPorts()) return;

    const latest = store.getState();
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

  shell.querySelector<HTMLSelectElement>("select[data-perform-setting='chord-style']")?.addEventListener("change", (event) => {
    selectStyle((event.currentTarget as HTMLSelectElement).value);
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

    const match = findChordInCatalog(state.catalog, node.chordName, node.chordId);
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
    const rect = canvas.getBoundingClientRect();
    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    const currentTarget = viewportAnimation?.to ?? { ...scenePan, zoom: sceneZoom };
    const oldZoom = currentTarget.zoom;
    const zoomDirection = event.deltaY > 0 ? -0.06 : 0.06;
    const newZoom = clamp(oldZoom + zoomDirection, 0.30, 1.85);
    if (newZoom === oldZoom) {
      return;
    }

    // Keep the content under the cursor stable while zooming.
    const centerX = rect.width * 0.5 + currentTarget.x;
    const centerY = rect.height * 0.5 + currentTarget.y;
    const ratio = newZoom / oldZoom;
    animateViewport({
      x: currentTarget.x + (pointerX - centerX) * (1 - ratio),
      y: currentTarget.y + (pointerY - centerY) * (1 - ratio),
      zoom: newZoom,
    });
  }, { passive: false });

  const activePointers = new Map<number, { x: number; y: number }>();
  let prevPinchDist = 0;

  canvas.addEventListener("pointerdown", (event) => {
    if (viewportAnimation) saveInteractionState();
    viewportAnimation = null;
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
    const draggingGraphNode = loopModeEdit && (hit?.kind === "graph-node" || startedOnCenter);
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
      redrawCanvasOnly(canvas);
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
        if (loopModeEdit) selectFamily(hit.index);
      } else if (hit?.kind === "chord") {
        if (loopModeEdit) selectChord(hit.index);
      } else if (hit?.kind === "add") {
        if (loopModeEdit) addNode(hit.nodeId);
      } else if (hit?.kind === "remove") {
        if (loopModeEdit) removeNode(hit.nodeId);
      } else if (hit?.kind === "center") {
        if (loopModeEdit) cycleSelectedNode();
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
    redrawCanvasOnly(canvas);
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    pressContext = null;
  });
}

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
      if (canvas) panTowardsNode(canvas, id, 1);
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
      if (canvas) panTowardsNode(canvas, next.id, 1);
      focusSelected();
    } else if (loopModeEdit && !event.shiftKey && key === "c" && node) {
      event.preventDefault();
      addNode();
      focusSelected();
    } else if (loopModeEdit && !event.shiftKey && (key === "delete" || key === "backspace") && node) {
      event.preventDefault();
      removeNode();
      focusSelected();
    } else if (loopModeEdit && !event.shiftKey && key === "o" && node) {
      event.preventDefault();
      togglePicker();
      root.querySelector<HTMLElement>("[data-focus-key='graph-picker']")?.focus({ preventScroll: true });
    } else if (loopModeEdit && !event.shiftKey && key === "d" && node) {
      event.preventDefault();
      modalTriggerKey = `graph-node-${node.id}`;
      openNodeTimingPanel(node.id);
    } else if (!event.shiftKey && key === "f") {
      event.preventDefault();
      centerGraph();
    } else if (key === "+" || key === "=" || key === "-" || key === "_") {
      event.preventDefault();
      const current = viewportAnimation?.to ?? { ...scenePan, zoom: sceneZoom };
      animateViewport({ ...current, zoom: clamp(current.zoom + (key === "+" || key === "=" ? 0.1 : -0.1), 0.30, 1.85) });
    } else if (["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key)) {
      if (event.shiftKey && (!node || !loopModeEdit)) return;
      event.preventDefault();
      const dx = key === "arrowleft" ? -24 : key === "arrowright" ? 24 : 0;
      const dy = key === "arrowup" ? -24 : key === "arrowdown" ? 24 : 0;
      if (event.shiftKey && node) {
        const offset = nodeOffsets[node.id] ?? { x: 0, y: 0 };
        nodeOffsets[node.id] = { x: offset.x + dx / sceneZoom, y: offset.y + dy / sceneZoom };
        nodeVelocities[node.id] = { vx: 0, vy: 0 };
        forceSettled = false;
        saveInteractionState();
        requestSceneFrame();
      } else {
        const current = viewportAnimation?.to ?? { ...scenePan, zoom: sceneZoom };
        animateViewport({ ...current, x: current.x + dx, y: current.y + dy });
      }
    }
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
  bindAppMenuPanel(shell);
  bindSettingsPanel(shell);
  bindPerformPanel(shell);
  bindNodeTimingPanel(shell);
  bindSavedLoopsPanel(shell);
  bindDebugFooter(shell);
  bindCanvasInteractions(canvas);
  bindGraphKeyboard(shell);
  shell.addEventListener("keydown", (event) => {
    const modal = shell.querySelector<HTMLElement>(".settings-modal.open");
    const panel = modal?.querySelector<HTMLElement>(".settings-panel");
    if (!panel) {
      if (event.key === "Escape") {
        const state = store.getState();
        if (state.graphFullView) {
          event.preventDefault();
          store.setState({
            graphFullView: false,
            graphLoopOnly: false,
            expandedNodeId: null,
            chordFanVisible: false,
            chordPickerMode: "change",
          });
        } else if (state.chordPickerMode !== "change") {
          event.preventDefault();
          cancelAdd();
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
    updateTonePopoverHeight();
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
    stage = new WebGlStage(canvas, buildLayout(1, 1), MAX_SEGMENTS);
  } catch {
    webglUnavailable = true;
    stage = null;
    drawFallback2d(canvas, layout, geometry, state);
    return;
  }

  stage.setScene(state, layout, geometry);
}

window.addEventListener("keydown", (event) => {
  const state = store.getState();
  if (event.key === "Escape" && tonePopoverOpen) {
    event.preventDefault();
    tonePopoverOpen = false;
    render();
    root.querySelector<HTMLElement>("[data-focus-key='key']")?.focus({ preventScroll: true });
    return;
  }
  if (event.key === " " && !event.repeat) {
    const target = event.target;
    const editable = target instanceof HTMLElement
      && (target.isContentEditable || !!target.closest("input, textarea, select, button, summary, [role='textbox'], [role='button']"));
    const modalOpen = !!root.querySelector(".settings-modal.open, dialog[open]");
    if (editable || modalOpen || graphHeadIds(state.graph).length === 0) return;
    event.preventDefault();
    togglePerformPlayback();
    return;
  }
  if (event.key === "Escape" && !event.defaultPrevented && state.graphFullView) {
    const modalOpen = !!root.querySelector(".settings-modal.open, dialog[open]");
    if (modalOpen) return;
    event.preventDefault();
    store.setState({
      graphFullView: false,
      graphLoopOnly: false,
      expandedNodeId: null,
      chordFanVisible: false,
      chordPickerMode: "change",
    });

  }
});

document.addEventListener("click", (event) => {
  if (!tonePopoverOpen || !(event.target instanceof Element)) return;
  if (event.target.closest(".tone-popover, [data-action='tone-popover']")) return;
  tonePopoverOpen = false;
  render();
});

function finishToneSliderGesture(event: PointerEvent): void {
  if (event.pointerId !== toneSliderPointerId) return;
  endToneSliderGesture();
}

function endToneSliderGesture(): void {
  if (toneSliderPointerId === null) return;
  toneSliderPointerId = null;
  toneSliderHistoryRecorded = false;
  render();
}

window.addEventListener("pointerup", finishToneSliderGesture);
window.addEventListener("pointercancel", finishToneSliderGesture);
window.addEventListener("blur", endToneSliderGesture);

let prevModalKey = "";
let wasModalOpen = false;
let renderedStyleId = "";

function updateTonePopoverHeight(): void {
  const popover = root.querySelector<HTMLElement>(".tone-popover");
  const panel = root.querySelector<HTMLElement>(".graph-panel");
  if (!popover || !panel) return;
  if (window.matchMedia("(max-width: 700px)").matches) {
    popover.style.removeProperty("max-height");
    return;
  }
  const available = panel.getBoundingClientRect().bottom - popover.getBoundingClientRect().top - 8;
  popover.style.maxHeight = `${Math.max(44, available)}px`;
}

function render(): void {
  const state = store.getState();
  const currentStatus = !FORCE_CANVAS_RENDERER && webglUnavailable
    ? "WebGL unavailable in this embedded preview; open in a GPU-enabled browser to see the full scene"
    : state.status;

  const stateForRender = { ...state, status: currentStatus };
  const anyModalOpen = state.settings.showPanel
    || state.settings.showAppMenuPanel
    || state.settings.showPerformPanel
    || state.settings.showSavedLoopsPanel
    || state.settings.showNodeTimingPanel;
  const modalKey = `${state.settings.showPanel}-${state.settings.showAppMenuPanel}-${state.settings.showPerformPanel}-${state.settings.showSavedLoopsPanel}-${state.settings.showNodeTimingPanel}-${state.nodeTimingModalNodeId ?? "none"}`;
  const shellExists = !!root.querySelector(".stage-shell");
  if (toneSliderPointerId !== null && tonePopoverOpen && !anyModalOpen && shellExists) {
    const values = {
      bpm: state.settings.bpm,
      swing: state.settings.swing,
      humanize: state.settings.humanizeAmount,
      accent: state.settings.accentStrength,
      "layer-width": state.settings.layerWidth,
    };
    for (const [setting, value] of Object.entries(values)) {
      const input = root.querySelector<HTMLInputElement>(`[data-tone-setting="${setting}"]`);
      if (input) input.value = String(value);
    }
    const keyButton = root.querySelector<HTMLButtonElement>("[data-action='tone-popover']");
    if (keyButton) keyButton.setAttribute("aria-label", `Change key and tempo, currently ${state.settings.centralTone}, ${state.settings.bpm} BPM`);
    const keyBpm = root.querySelector<HTMLElement>("[data-key-tempo-bpm]");
    if (keyBpm) keyBpm.textContent = `${state.settings.bpm} BPM`;
    const transportTempo = root.querySelector<HTMLElement>(".transport-copy span");
    if (transportTempo && loopModeEdit) transportTempo.textContent = `${state.settings.bpm} BPM · ${state.settings.timeSignature} time`;
    const undo = root.querySelector<HTMLButtonElement>("[data-action='undo']");
    if (undo) undo.disabled = !loopModeEdit || undoGraphHistory.length === 0;
    const redo = root.querySelector<HTMLButtonElement>("[data-action='redo']");
    if (redo) redo.disabled = !loopModeEdit || redoGraphHistory.length === 0;
    return;
  }
  const canUseModalFastPath = anyModalOpen
    && shellExists
    && modalKey === prevModalKey
    && state.activeStyleId === renderedStyleId
    && !state.settings.showSavedLoopsPanel;

  // When a modal is already open and its visibility didn't change, skip full
  // innerHTML re-render to preserve open <select> dropdowns and focused inputs.
  if (canUseModalFastPath) {
    updatePlatformStatus();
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

  const existingKeyboard = root.querySelector<HTMLDetailsElement>(".graph-keyboard");
  if (existingKeyboard) graphKeyboardOpen = existingKeyboard.open;
  const rhythmOpen = root.querySelector<HTMLDetailsElement>(".rhythm-section")?.open ?? false;
  const activeToneControl = document.activeElement instanceof HTMLElement && document.activeElement.closest(".tone-popover")
    ? document.activeElement
    : null;
  const toneControlSetting = activeToneControl?.dataset.toneSetting;
  const toneControlAction = activeToneControl?.dataset.toneAction;
  const toneInputDraft = activeToneControl instanceof HTMLInputElement ? activeToneControl.value : null;
  const focusKey = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.focusKey : undefined;
  const focusWasInModal = document.activeElement instanceof HTMLElement && !!document.activeElement.closest(".settings-modal.open");
  const scrollSelector = ".workspace, .composer-panel, .steps-scroll, .chords-scroll, .settings-panel, .tone-popover, .graph-keyboard, .graph-keyboard-content";
  const scrollPositions = Array.from(root.querySelectorAll<HTMLElement>(scrollSelector)).map((element) => ({
    left: element.scrollLeft,
    top: element.scrollTop,
  }));
  const closingModal = wasModalOpen && !anyModalOpen;
  prevModalKey = modalKey;
  wasModalOpen = anyModalOpen;
  renderedStyleId = state.activeStyleId;

  const oldCanvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  const placeholderLayout = buildLayout(oldCanvas?.clientWidth ?? window.innerWidth, oldCanvas?.clientHeight ?? window.innerHeight);
  const geometry = buildSceneGeometry(stateForRender, placeholderLayout);
  overlay(root, stateForRender, placeholderLayout, geometry);
  const rhythmSection = root.querySelector<HTMLDetailsElement>(".rhythm-section");
  if (rhythmSection) rhythmSection.open = rhythmOpen;
  updateTonePopoverHeight();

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
  if (anyModalOpen && focusWasInModal && focusKey) {
    root.querySelector<HTMLElement>(`.settings-modal.open [data-focus-key="${focusKey}"]`)?.focus({ preventScroll: true });
  } else if (!anyModalOpen) {
    const key = closingModal ? modalTriggerKey : focusKey;
    if (key) {
      const target = Array.from(root.querySelectorAll<HTMLElement>("[data-focus-key]"))
        .find((element) => element.dataset.focusKey === key);
      if (key === "graph-remove" && target instanceof HTMLButtonElement && target.disabled) {
        root.querySelector<HTMLElement>("[data-focus-key='graph-add']")?.focus({ preventScroll: true });
      } else if (target instanceof HTMLButtonElement && target.disabled && (key === "graph-undo" || key === "graph-redo")) {
        root.querySelector<HTMLElement>(`[data-focus-key='${key === "graph-undo" ? "graph-redo" : "graph-undo"}']:not(:disabled)`)?.focus({ preventScroll: true });
      } else if (!target && (key.startsWith("graph-node-") || key.startsWith("graph-family-") || key.startsWith("graph-chord-") || key === "graph-picker")) {
        const fallback = root.querySelector<HTMLElement>(`[data-focus-key="graph-node-${state.graph.selectedNodeId}"]`)
          ?? root.querySelector<HTMLElement>("[data-focus-key='graph-keyboard']");
        fallback?.focus({ preventScroll: true });
      } else {
        target?.focus({ preventScroll: true });
      }
    }
    if (closingModal) modalTriggerKey = null;
    if (tonePopoverOpen && (toneControlSetting || toneControlAction)) {
      const selector = toneControlSetting
        ? `[data-tone-setting="${toneControlSetting}"]`
        : `[data-tone-action="${toneControlAction}"]`;
      const control = root.querySelector<HTMLElement>(selector);
      if (control instanceof HTMLInputElement && toneInputDraft !== null) control.value = toneInputDraft;
      control?.focus({ preventScroll: true });
    }
  }
}

function animate(now: number): void {
  stage?.draw(now);
  rafId = window.requestAnimationFrame(animate);
}

store.subscribe((state, previous) => {
  if (restoringGraphHistory) return;
  if (resetGraphHistory) {
    undoGraphHistory.length = 0;
    redoGraphHistory.length = 0;
    pendingGraphHistoryEntry = null;
    resetGraphHistory = false;
  } else if (
    (state.graph !== previous.graph && graphContentSignature(state.graph) !== graphContentSignature(previous.graph))
    || state.settings.centralTone !== previous.settings.centralTone
    || state.settings.bpm !== previous.settings.bpm
  ) {
    const sliderBpmChange = toneSliderPointerId !== null
      && state.graph === previous.graph
      && state.settings.centralTone === previous.settings.centralTone
      && state.settings.bpm !== previous.settings.bpm;
    if (sliderBpmChange && toneSliderHistoryRecorded) return;
    undoGraphHistory.push(pendingGraphHistoryEntry ?? graphHistoryEntry(previous.graph, previous.settings));
    if (sliderBpmChange) toneSliderHistoryRecorded = true;
    if (undoGraphHistory.length > 100) undoGraphHistory.shift();
    redoGraphHistory.length = 0;
    pendingGraphHistoryEntry = null;
  }
});
store.subscribe((state, previous) => {
  if (applyingModalHistory) return;
  const before = appModalHistoryEntry(previous);
  const after = appModalHistoryEntry(state);
  if (!before && after) pushModalHistoryEntry(after);
  else if (before && !after) closeModalHistoryEntry(before.kind);
  else if (before?.kind === "node" && after?.kind === "node"
    && before.nodeId !== after.nodeId && currentModalHistoryEntry()?.kind === "node") {
    replaceModalHistoryEntry(after);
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

function pauseForBackground(): void {
  const wasPlaying = performPlaying;
  stopPerformLoop();
  saveInteractionState();
  const settings = store.getState().settings;
  if (settings.midiEnabled && settings.midiPortId) {
    for (const channel of new Set([settings.progressionMidiChannel, settings.bassMidiChannel, settings.drumsMidiChannel])) {
      void sendMidiData(settings.midiPortId, [0xb0 + channel - 1, 123, 0]).catch(reportMidiError);
    }
  }
  if (audioContextRef?.state === "running") {
    void audioContextRef.suspend().catch(reportAudioError);
  }
  if (wasPlaying) reportPlatformStatus("lifecycle", "Playback paused in background. Return to the app and tap Play to resume.");
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseForBackground();
});
window.addEventListener("sonic-app-background", pauseForBackground);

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
