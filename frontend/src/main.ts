import { buildLayout as calculateLayout, buildSceneGeometry as calculateSceneGeometry, buildHitZones as calculateHitZones, buildGraphNodeViews as calculateNodeViews, fittedGraphViewport, nodeViewport, nodeRevealOffset, type HitZone } from "./graph-scene";
import { buildChordSheet, diagramNotes } from "./chord-sheet";
import { createChordNotesPanel } from "./chord-notes-panel";
import { createMetronomeClock } from "./metronome-clock";
import { appModalHistoryEntry, createModalHistory, type ModalHistoryEntry } from "./modal-history";
import { createSettingsPanelBindings } from "./settings-panel-bindings";
import { createNodeTimingController } from "./node-timing-controller";
import { patchOpenModal, patchToneSlider } from "./live-ui";
import { bindStageKeyboard, captureRenderState, prepareRenderedShell, restoreRenderState, updateTonePopoverHeight } from "./render-lifecycle";
import { createGraphKeyboard } from "./graph-keyboard";
import { createCanvasInteractions } from "./canvas-interactions";
import { createGraphSelection } from "./graph-selection";
import { createGraphEditor } from "./graph-editor";
import { createStageLifecycle } from "./stage-lifecycle";
import { createDebugFooter } from "./debug-footer";
import { createAppPersistence } from "./app-persistence";
import { createGraphAnimation } from "./graph-animation";
import { createWorkspaceControls } from "./workspace-controls";
import { randomLoopName, cloneGraph } from "./saved-loop-model";
import { createSavedLoopController } from "./saved-loop-controller";
import { performStep as runPerformStep, type PerformTrackState } from "./playback-step";
import { createPlaybackController } from "./playback-controller";
import { createScreenWakeLock } from "./screen-wake-lock";
import { createNodePlayback } from "./node-playback";
import { buildWorkspaceMarkup } from "./workspace-rendering";
import { buildNodeTimingPanel } from "./node-timing-rendering";
import { normalizeTimeSignature, normalizeMetronomeSound, normalizeBpm, normalizeSwing, normalizeHumanizeAmount, normalizeAccentStrength, normalizeLayerWidth, normalizeBeatsPerChord } from "./settings-logic";
import { chordTonesFromIntervals, chordToMidi, voiceChord, midiNoteName, effectiveNodeChordLabel, DEFAULT_CHORD_VOICING, DEFAULT_BASS_VOICING } from "./chord-playback";
import { bindVoicingControls, patchVoicingControls } from "./voicing-controls";
import { bindDiagramPlayback } from "./diagram-rendering";
import { createMidiController, resolveConfiguredMidiPortName } from "./midi-controller";
import { getSelectedChordFamily, selectedGraphNode } from "./catalog-selection";
import { drawCanvasFrame, type GraphNodeView, type ActiveNodePulse } from "./canvas-rendering";
import { buildDebugFooter, buildAppMenuPanel, buildPerformPanel, buildPerformanceFilters, buildSavedLoopsPanel, SAVED_LOOPS_PAGE_SIZE } from "./panel-rendering";
import { bindPerformanceFilters } from "./performance-filters";
import { renderBassAudio, renderChordAudio, createChordOutput } from "./synth-audio";
import { effectRackFromLegacy } from "./effects";
import { createInitialGraph, createEmptyGraph, graphHeadIds, normalizeGraphHeads, graphSequence, progressionGroups } from "./loop-graph";
import { buildSettingsPanel } from "./settings-modal";
import { escapeHtml } from "./html";
import type { StageLayout, SceneGeometry } from "./graph-geometry";
import type { AppSettings, AppState, EffectOption, GraphHistoryEntry, GraphNode, LoopGraph, PersistedInteractionState, SavedLoopRecord, WaveformOption } from "./app-state";
import { Capacitor } from "@capacitor/core";
import { createStore } from "zustand/vanilla";
import catalogJson from "../../assets/chords/chord_strategy_A1.json";
import { NativeMidi } from "./plugins/native-midi";
import { CENTRAL_TONES, normalizeCentralTone, transposeCatalogForCentralTone, catalogForStyles, findChordInCatalog, identifyLegacyChords, styleAvailabilityMessage, styleSelection, transposedNodeChordName, type ChordCatalog, type ChordEntry, type ChordStyle } from "./chord-catalog";
import { stepGraphForces } from "./graph-forces";
import "./styles.css";

const STORAGE_KEY = "sonic-saucepan-session-graph-v1";
const SETTINGS_STORAGE_KEY = "sonic-saucepan-settings-v1";
const INTERACTION_STORAGE_KEY = "sonic-saucepan-interaction-v1";
const SAVED_LOOPS_STORAGE_KEY = "sonic-saucepan-saved-loops-v1";

const MAX_SEGMENTS = 16;
const CHORD_STYLES: ChordStyle[] = [
  { id: "original", name: "Original", description: "The original mix of chord groups.", families: catalogJson.families },
  ...catalogJson.styles,
];
const CATALOG_TEMPLATE = catalogForStyles(CHORD_STYLES);
const MAX_DEBUG_LOGS = 220;
const platformStatuses = { audio: "", midi: "", lifecycle: "" };
let voicingOpen = false;
let filtersOpen = false;
let graphHelpOpen = false;
const voicingResults = { chord: "No chord notes scheduled yet.", bass: "No bass notes scheduled yet." };

function reportVoicing(part: "chord" | "bass", notes: number[], unshifted: number[], nodeId: number): void {
  if (!notes.length) return;
  const voicing = part === "chord" ? store.getState().settings.chordVoicing : store.getState().settings.bassVoicing;
  const limited = voicing.mode === "octave" && notes.some((note, index) => note !== unshifted[index] + 12 * voicing.octaves);
  const state = store.getState();
  const groups = progressionGroups(state.graph);
  const groupIndex = groups.findIndex((group) => group.some((node) => node.id === nodeId));
  const stepIndex = groupIndex >= 0 ? groups[groupIndex].findIndex((node) => node.id === nodeId) : -1;
  const node = state.graph.nodes[nodeId];
  const location = groupIndex >= 0 ? `Loop ${groupIndex + 1}, step ${stepIndex + 1}` : `node ${nodeId}`;
  voicingResults[part] = `Last scheduled ${part} · ${location}${node ? ` · ${effectiveNodeChordLabel(state, node)}` : ""}: ${notes.map(midiNoteName).join(", ")}.${limited ? " MIDI limit constrained the requested octave shift." : ""}`;
  const result = root.querySelector<HTMLElement>(`[data-voicing-result="${part}"]`);
  if (result) result.textContent = voicingResults[part];
}

function reportPlatformStatus(kind: keyof typeof platformStatuses, message: string): void {
  platformStatuses[kind] = message;
  store.setState({ status: message || store.getState().status });
  updatePlatformStatus();
}

function updatePlatformStatus(): void {
  const element = root.querySelector<HTMLElement>("[data-platform-status]");
  if (element) {
    const text = Object.values(platformStatuses).filter(Boolean).join(" ");
    if (element.textContent !== text) element.textContent = text;
    element.hidden = !text;
  }
}

function reportAudioError(error: unknown): void {
  playback.stop();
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

function wrapIndex(index: number, length: number): number {
  if (length <= 0) {
    return 0;
  }
  const mod = index % length;
  return mod < 0 ? mod + length : mod;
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

function storageReporter(key: string, operation: "read" | "write" | "recovery" | "clear"): (message: string) => void {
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

function defaultSettings(): AppSettings {
  return {
    showPanel: false,
    showAppMenuPanel: false,
    showPerformPanel: false,
    showEffectsPanel: false,
    showEqualizerPanel: false,
    showSavedLoopsPanel: false,
    showNodeTimingPanel: false,
    debugFooterEnabled: false,
    debugFooterCollapsed: false,
    alwaysPlayChords: true,
    showContextHelp: false,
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
    effectRack: effectRackFromLegacy("none"),
    equalizer: { low: 0, mid: 0, high: 0 },
    chordPlaybackStyle: "block",
    bassPreset: "root",
    chordVoicing: { ...DEFAULT_CHORD_VOICING },
    bassVoicing: { ...DEFAULT_BASS_VOICING },
    bassEnabled: true,
    metronomeEnabled: false,
    metronomeBeat: "quarter",
    metronomeSound: "click",
    midiEnabled: false,
    midiPortId: "",
    midiChannel: 1,
    progressionMidiChannel: 1,
    performMidiChannel: 3,
    drumsMidiChannel: 10,
    bassMidiChannel: 2,
    midiPorts: [],
  };
}

const PANEL_STORAGE_KEY = "sonic-saucepan-chord-panels-v1";
const appPersistence = createAppPersistence({
  keys: {
    workspace: STORAGE_KEY,
    settings: SETTINGS_STORAGE_KEY,
    interaction: INTERACTION_STORAGE_KEY,
    savedLoops: SAVED_LOOPS_STORAGE_KEY,
    panels: PANEL_STORAGE_KEY,
  },
  localStorage: () => localStorage,
  sessionStorage: () => sessionStorage,
  report: storageReporter,
  clearWriteNotice: (key) => {
    storageNotices.delete(`${key}:write`);
    refreshStorageNotice();
  },
  defaults: defaultSettings,
  catalog: CATALOG_TEMPLATE,
  styles: CHORD_STYLES.map((style) => style.id),
  normalizeSavedLoops: (loops) => loops.map((loop) => ({
    ...loop,
    graph: identifyLegacyChords(loop.graph, transposeCatalogForCentralTone(CATALOG_TEMPLATE, loop.settings.centralTone)),
  })),
});
const {
  loadSavedGraph, saveGraph, loadSettings, saveSettings,
  loadSavedLoops, saveSavedLoops,
} = appPersistence;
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

function playBassNotes(
  midiNotes: number[],
  beatMs: number,
  options?: { velocity?: number; humanize?: boolean; accent?: number; humanizeAmount?: number; startTime?: number },
): void {
  if (midiNotes.length === 0) return;
  const sustainMs = Math.max(100, (beatMs * 0.78));
  midi.sendTimedNotes(
    midiNotes.map((note) => clamp(note, 0, 127)),
    store.getState().settings.bassMidiChannel,
    sustainMs,
    clamp(Math.round((options?.velocity ?? 1) * 96), 1, 127),
    "Bass",
    midiTimestamp(options?.startTime),
  );
  const context = prepareAudioContext();
  if (!context) return;

  renderBassAudio(context, midiNotes, beatMs, options);
}

let audioContextRef: AudioContext | null = null;
let chordOutput: ReturnType<typeof createChordOutput> | null = null;

function getChordOutput(context: AudioContext): ReturnType<typeof createChordOutput> {
  if (!chordOutput) {
    chordOutput = createChordOutput(context);
    chordOutput.setEqualizer(store.getState().settings.equalizer);
  }
  return chordOutput;
}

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
    if (playback.playing && audioContextRef?.state !== "running") {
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

function sendMidiPreview(
  chord: ChordEntry,
  sustainMs = 920,
  midiNotesOverride?: number[],
  labelOverride?: string,
  arpeggiate = false,
  startTime?: number,
): void {
  const settings = store.getState().settings;
  const midiNotes = (midiNotesOverride ?? chordToMidi(chord)).map((note) => clamp(note, 0, 127));
  const label = labelOverride ?? chord.full_name;
  if (arpeggiate) {
    midi.sendArpeggiatedNotes(midiNotes, settings.progressionMidiChannel, sustainMs, 96, label, midiTimestamp(startTime));
  } else {
    midi.sendTimedNotes(midiNotes, settings.progressionMidiChannel, sustainMs, 96, label, midiTimestamp(startTime));
  }
}

function midiTimestamp(startTime?: number): number | undefined {
  return startTime === undefined || !audioContextRef
    ? undefined
    : performance.now() + (startTime - audioContextRef.currentTime) * 1000;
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
    inheritEffects?: boolean;
    arpeggiate?: boolean;
    startTime?: number;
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

  const originalNotes = options?.midiNotesOverride ?? chordToMidi(chord);
  const voicedNotes = voiceChord(originalNotes, state.settings.chordVoicing);
  if (options?.pulseNodeId !== undefined && playback.playing) reportVoicing("chord", voicedNotes, voiceChord(originalNotes), options.pulseNodeId);
  const midiNotes = options?.arpeggiate ? [...voicedNotes].sort((a, b) => a - b) : voicedNotes;
  sendMidiPreview(chord, options?.sustainMs, midiNotes, chordLabel, options?.arpeggiate, options?.startTime);

  const context = prepareAudioContext();
  if (!context) return;

  renderChordAudio(context, midiNotes, waveform, effects, {
    ...options,
    effectRack: options?.effectsOverride === undefined || options.inheritEffects
      ? state.settings.effectRack
      : { ...state.settings.effectRack, chorusEnabled: effects === "chorus", delayEnabled: effects === "delay" },
    output: getChordOutput(context).input,
  });
}

function playDiagramNote(midiNote: number): void {
  const state = store.getState();
  midi.sendTimedNotes([midiNote], state.settings.performMidiChannel, 700, 96, "Perform");
  const context = prepareAudioContext();
  if (!context) return;
  renderChordAudio(context, [midiNote], state.settings.waveform, state.settings.effects, {
    sustainMs: 700,
    humanize: false,
    layerWidth: 0,
    effectRack: state.settings.effectRack,
    output: getChordOutput(context).input,
  });
}

function reportMidiError(error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  const message = `MIDI failed: ${detail}. Check the connection and MIDI permissions, then reconnect in the MIDI panel. Local audio remains available.`;
  appendDebugLog(`[midi] ${message}`);
  store.setState({ midiConnection: { status: "disconnected", message } });
  updateSettings({ midiEnabled: false }, message);
  reportPlatformStatus("midi", message);
}

const initialSettings = loadSettings();
const initialCatalog = transposeCatalogForCentralTone(CATALOG_TEMPLATE, initialSettings.centralTone);
const savedGraph = loadSavedGraph();
const startingGraph = identifyLegacyChords(normalizeGraphHeads(savedGraph ?? createEmptyGraph()), initialCatalog);
const initialSavedLoops = loadSavedLoops();
const persistedInteraction = appPersistence.loadInteractionState(startingGraph, initialSavedLoops);
const initialActiveStyleId = persistedInteraction.activeStyleId ?? "original";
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
  midiConnection: initialSettings.midiEnabled
    ? { status: "disconnected", message: "MIDI is not connected in this session. Choose Connect / refresh outputs to reconnect. Local audio remains available." }
    : { status: "off", message: "MIDI is off. Local audio remains available." },
  chordPickerMode: "change",
}));

const midi = createMidiController({
  native: NativeMidi,
  navigator,
  prefersNative: prefersNativeMidiBridge,
  getSettings: () => store.getState().settings,
  updatePorts: (ports) => {
    const state = store.getState();
    const hasSelected = ports.some((port) => port.id === state.settings.midiPortId);
    const settings = {
      ...state.settings,
      midiPorts: ports,
      midiPortId: hasSelected ? state.settings.midiPortId : (ports[0]?.id ?? state.settings.midiPortId),
    };
    saveSettings(settings);
    store.setState({ ...state, settings });
  },
  log: appendDebugLog,
  reportError: reportMidiError,
  reportAvailable: () => reportPlatformStatus("midi", ""),
  connectionChanged: (status, message) => {
    store.setState({ midiConnection: { status, message } });
    if (status === "permission-denied" || status === "unavailable" || status === "no-outputs" || status === "disconnected") {
      if (store.getState().settings.midiEnabled) updateSettings({ midiEnabled: false }, message);
      reportPlatformStatus("midi", message);
    } else {
      reportPlatformStatus("midi", "");
    }
  },
  setTimeout: (callback, delay) => window.setTimeout(callback, delay),
});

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
  const activeBackend = midi.backend ?? "inactive";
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
    `midi channels=progression:${state.settings.progressionMidiChannel}, perform:${state.settings.performMidiChannel}, drums:${state.settings.drumsMidiChannel}, bass:${state.settings.bassMidiChannel} selected-port=${configuredPort}`,
    `midi outputs(${state.settings.midiPorts.length})=${portNames}`,
    `audio-context=${audioState} status=${state.status}`,
  ];
}

let resettingAll = false;

function saveInteractionState(): void {
  if (resettingAll) return;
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
  appPersistence.saveInteractionState(payload);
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
  const compactPicker = store.getState().expandedNodeId !== null && window.matchMedia("(max-width: 700px)").matches;
  return calculateLayout(width, height, scenePan, sceneZoom, compactPicker);
}

function buildSceneGeometry(state: AppState, layout: StageLayout): SceneGeometry {
  return calculateSceneGeometry(state, layout, MAX_SEGMENTS);
}

function buildHitZones(layout: StageLayout, geometry: SceneGeometry, state: AppState): HitZone[] {
  return calculateHitZones(buildGraphNodeViews(state, layout), geometry, state, loopModeEdit);
}

function findPickerChord(state: AppState, node: GraphNode | undefined): { familyIndex: number; chordIndex: number } | null {
  const match = node ? findChordInCatalog(state.catalog, node.chordName, node.chordId) : null;
  return match && state.catalog.families[match.familyIndex].styleId === state.activeStyleId ? match : null;
}

let progressionOpen = true;
let chordNotesOpen = false;
const savedPanels = appPersistence.loadPanels();
if (savedPanels !== undefined) {
  ({ progressionOpen, chordNotesOpen } = savedPanels);
}

function saveChordPanelPreferences(): void {
  appPersistence.savePanels({ progressionOpen, chordNotesOpen });
}

function diagramNode(state: AppState): GraphNode | null {
  const selected = selectedGraphNode(state);
  if (!selected || !playback.playing) return selected;
  const group = progressionGroups(state.graph).find((nodes) => nodes.some((node) => node.id === selected.id));
  const track = group?.length ? playback.tracks[group[0].id] : undefined;
  return track?.cursorNodeId != null ? state.graph.nodes[track.cursorNodeId] ?? selected : selected;
}

const chordNotesPanel = createChordNotesPanel({
  root,
  getState: () => store.getState(),
  diagramNode,
  isPlaying: (node) => playback.playing && Object.values(playback.tracks).some((track) => track.cursorNodeId === node.id),
  isEditing: () => loopModeEdit,
  playMidiNote: playDiagramNote,
});

function openChordSheet(state: AppState): void {
  const markup = buildChordSheet(state);
  if (markup === null) return;
  const dialog = document.createElement("dialog");
  dialog.className = "chord-sheet-dialog";
  dialog.setAttribute("aria-labelledby", "chord-sheet-title");
  dialog.innerHTML = markup;
  bindDiagramPlayback(dialog, playDiagramNote);
  document.body.append(dialog);
    let historyHandled = false;
    const closeSheet = (): void => {
      historyHandled = true;
      dialog.close();
      modalHistory.close("sheet");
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
    if (!historyHandled && !dialog.hasAttribute("data-history-closing")) modalHistory.close("sheet");
  });
  closePerformanceFilters(false);
  dialog.showModal();
  modalHistory.push({ kind: "sheet", trigger: null });
}

function overlay(rootEl: HTMLElement, state: AppState, layout: StageLayout, geometry: SceneGeometry): void {
  const activeNodeTimingInput = document.activeElement instanceof HTMLInputElement && document.activeElement.matches("input[data-node-timing-input='custom-chord']")
    ? document.activeElement
    : null;
  if (activeNodeTimingInput) {
    nodeTiming.captureInput(activeNodeTimingInput);
  }

  const activeDebugInput = document.activeElement instanceof HTMLInputElement && document.activeElement.matches("input[data-debug-input]")
    ? document.activeElement
    : null;
  if (activeDebugInput) {
    debugFooter.captureInput(activeDebugInput);
  }

  const selectedNode = selectedGraphNode(state);
  const storageMarkup = storageStatusMarkup();
  rootEl.innerHTML = buildWorkspaceMarkup(state, {
    auditionNotes: !loopModeEdit && selectedNode ? diagramNotes(state, selectedNode).names : [],
    midiBackendActive: midi.backend !== null, platformStatuses: Object.values(platformStatuses), storageMarkup,
    loopModeEdit, tonePopoverOpen, graphKeyboardOpen, graphHelpOpen, progressionOpen, chordNotesOpen, performPlaying: playback.playing, performTracks: playback.tracks, voicingOpen,
    canUndo: undoGraphHistory.length > 0, canRedo: redoGraphHistory.length > 0,
    panels: {
      debug: buildDebugFooter(state, debugPanelMidiSummary(state), debugFooter.draft),
      settings: buildSettingsPanel(state, storageMarkup),
      appMenu: buildAppMenuPanel(state, CHORD_STYLES),
      perform: buildPerformPanel(state, storageMarkup),
      nodeTiming: buildNodeTimingPanel(state, storageMarkup, nodeTiming.draftValue),
      savedLoops: buildSavedLoopsPanel(state, storageMarkup, savedLoopController.hasUnsavedChanges(state)),
    },
  });
}

let sceneZoom = initialSceneZoom;
let scenePan = { ...initialScenePan };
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
let graphAnimation: ReturnType<typeof createGraphAnimation<HTMLCanvasElement, StageLayout>> | null = null;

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
  if (graphSequence(entry.graph).length === 0) playback.stop();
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
    radii[node.id] = Math.max(28, layout.centerRadius / sceneZoom * 0.8);
  }
  return stepGraphForces(sequence, nodeOffsets, nodeVelocities, linkDist, radii, forcePinnedNodeId);
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
reducedMotion.addEventListener("change", () => {
  graphAnimation?.wake();
});

const CENTER_PULSE_MS = 620;
const EDGE_TRANSITION_MS = 500;
let activeNodePulses: ActiveNodePulse[] = [];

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

const metronome = createMetronomeClock({
  getState: () => store.getState(),
  isPlaying: () => playback.playing,
  audioContext: metronomeAudioContext,
  sendTimedNotes: (notes, channel, duration, velocity, label, startTime) => midi.sendTimedNotes(notes, channel, duration, velocity, label, midiTimestamp(startTime)),
});

const screenWakeLock = createScreenWakeLock(navigator.wakeLock);
const playback = createPlaybackController({
  getState: () => store.getState(),
  isEditing: () => loopModeEdit,
  prepareAudio: () => prepareAudioContext() !== null,
  audioTime: () => getAudioContext().currentTime,
  onStart: () => {
    platformStatuses.lifecycle = "";
    screenWakeLock.start();
  },
  onStop: () => {
    screenWakeLock.stop();
    activeNodePulses = [];
    updatePlayingSteps();
    graphAnimation?.wake();
  },
  updatePlayingSteps,
  performStep,
  metronome,
  setStatus: (status) => store.setState({ status }),
  setTimeout: (callback, delay) => window.setTimeout(callback, delay),
  clearTimeout: (id) => window.clearTimeout(id),
});

function updatePlayingSteps(): void {
  const playingIds = new Set(Object.values(playback.tracks).map((track) => track.cursorNodeId));
  root.querySelectorAll<HTMLButtonElement>(".step-chip").forEach((button) => {
    button.classList.toggle("is-playing", playingIds.has(Number(button.dataset.nodeId)));
  });
  root.querySelectorAll<HTMLButtonElement>("[data-graph-node]").forEach((button) => {
    button.setAttribute("aria-label", `${button.dataset.nodeName ?? ""}${playingIds.has(Number(button.dataset.graphNode)) ? ", playing" : ""}`);
  });
  chordNotesPanel.update();
  requestSceneFrame();
}

function hasActivePulses(nowMs: number): boolean {
  return activeNodePulses.some((pulse) => nowMs - pulse.startMs < CENTER_PULSE_MS);
}

function hasActiveTransitions(nowMs: number): boolean {
  return !reducedMotion.matches && Object.values(playback.tracks).some(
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

const syncSelectionToNode = createNodePlayback({
  store, saveGraph, playChordPreview, isPlaying: () => playback.playing,
});

function performStep(track: PerformTrackState, startTime: number): void {
  runPerformStep(track, store.getState(), {
    updatePlayingSteps, syncSelectionToNode, playBassNotes,
    reportBassVoicing: (notes, unshifted, nodeId) => reportVoicing("bass", notes, unshifted, nodeId),
    reducedMotion: reducedMotion.matches, now: () => performance.now(),
    startTime,
  });
}

function buildGraphNodeViews(state: AppState, layout: StageLayout): GraphNodeView[] {
  return calculateNodeViews(state, layout, nodeOffsets, sceneZoom);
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

  animateViewport(nodeViewport(offset, scenePan, amount, zoom));
}

function revealNode(canvas: HTMLCanvasElement, nodeId: number): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const layout = buildLayout(rect.width, rect.height);
  const view = buildGraphNodeViews(store.getState(), layout).find((node) => node.nodeId === nodeId);
  if (!view) return;
  const offset = nodeRevealOffset(view, rect.width, rect.height);
  if (offset.x === 0 && offset.y === 0) return;
  animateViewport({ x: scenePan.x + offset.x, y: scenePan.y + offset.y, zoom: sceneZoom });
}

function centerGraph(): void {
  const canvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const target = fittedGraphViewport(store.getState(), nodeOffsets, rect.width, rect.height);
  if (target) animateViewport(target);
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

function trimNodeOffsets(graph: LoopGraph): void {
  const validIds = new Set(Object.keys(graph.nodes));
  for (const key of Object.keys(nodeOffsets)) {
    if (!validIds.has(key)) {
      delete nodeOffsets[Number(key)];
      delete nodeVelocities[Number(key)];
    }
  }
}

function drawGraphCanvas(canvas: HTMLCanvasElement, layout: StageLayout, geometry: SceneGeometry, state: AppState): void {
  const pulses = drawCanvasFrame(canvas, layout, geometry, state, {
    nodeViews: buildGraphNodeViews(state, layout), performTracks: playback.tracks, sceneZoom,
    reducedMotion: reducedMotion.matches, loopModeEdit, activeNodePulses, pulseNow: performance.now(),
  });
  if (pulses) activeNodePulses = pulses;
}

let hitZones: HitZone[] = [];
type Viewport = { x: number; y: number; zoom: number };
let viewportAnimation: { from: Viewport; to: Viewport; startMs: number } | null = null;
let modalTriggerKey: string | null = null;
let graphKeyboardOpen = false;

function closeAppModal(entry: ModalHistoryEntry): void {
  if (entry.kind === "settings") updateSettings({ showPanel: false }, "Settings closed");
  else if (entry.kind === "app") updateSettings({ showAppMenuPanel: false }, "App menu closed");
  else if (entry.kind === "sound") updateSettings({ showPerformPanel: false }, "Sound closed");
  else if (entry.kind === "effects") updateSettings({ showEffectsPanel: false }, "Effects closed");
  else if (entry.kind === "equalizer") updateSettings({ showEqualizerPanel: false }, "Equalizer closed");
  else if (entry.kind === "loops") updateSettings({ showSavedLoopsPanel: false }, "Saved loops closed");
  else if (entry.kind === "node") nodeTiming.close();
  else if (entry.kind === "voicing") setVoicingOpen(false);
  else if (entry.kind === "filters") closePerformanceFilters(true);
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
  } else if (entry.kind === "app") {
    updateSettings({ showAppMenuPanel: true }, "App menu opened");
  } else if (entry.kind === "sound") {
    updateSettings({ showPerformPanel: true }, "Sound opened");
  } else if (entry.kind === "effects") {
    updateSettings({ showEffectsPanel: true }, "Effects opened");
  } else if (entry.kind === "equalizer") {
    updateSettings({ showEqualizerPanel: true }, "Equalizer opened");
  } else if (entry.kind === "loops") {
    savedLoopController.open(entry.trigger);
  } else if (entry.kind === "node") {
    if (entry.nodeId === undefined || !store.getState().graph.nodes[entry.nodeId]) return false;
    nodeTiming.open(entry.nodeId);
  } else if (entry.kind === "voicing") {
    setVoicingOpen(true);
  } else if (entry.kind === "filters") {
    setFiltersOpen(true);
  } else {
    if (!progressionGroups(store.getState().graph).length) return false;
    openChordSheet(store.getState());
  }
  return true;
}

const modalHistory = createModalHistory({
  history: window.history,
  session: `${Date.now()}-${Math.random()}`,
  current: () => appModalHistoryEntry(store.getState(), modalTriggerKey)
    ?? (voicingOpen ? { kind: "voicing", trigger: modalTriggerKey } : null)
    ?? (filtersOpen ? { kind: "filters", trigger: modalTriggerKey } : null)
    ?? (document.querySelector("dialog.chord-sheet-dialog[open]") ? { kind: "sheet", trigger: null } : null),
  close: closeAppModal,
  restore: restoreModalHistoryEntry,
});
modalHistory.initialize();
window.addEventListener("popstate", modalHistory.onPopState);

const graphSelection = createGraphSelection({
  store, isEditing: () => loopModeEdit, saveGraph, findPickerChord, syncSelectionToNode, wrapIndex,
  styleName: (id) => CHORD_STYLES.find((style) => style.id === id)?.name ?? id,
  expandNode: (nodeId) => {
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
  },
});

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
    graphEditor.addInitialNode(chosen, fromEditor);
    if (state.settings.alwaysPlayChords || !playback.playing) playChordPreview(chosen, { velocity: 1, humanize: false });
    root.querySelector<HTMLElement>(".step-chip.selected")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }

  if (chosen) {
    if (state.settings.alwaysPlayChords || !playback.playing) {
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

const graphEditor = createGraphEditor({
  root, store, isEditing: () => loopModeEdit, nodeOffsets, nodeVelocities, saveGraph,
  findPickerChord, getSelectedChord, initMissingNodeOffsets, trimNodeOffsets, graphHistoryEntry,
  setPendingHistory: (entry) => { pendingGraphHistoryEntry = entry; },
  stopPlayback: () => playback.stop(), centerGraph, appendDebugLog,
});

let cancelPendingUnsavedDecision: (() => void) | null = null;
function chooseUnsavedChanges(
  action: "load" | "clear",
  hasUnsavedChanges: boolean,
  saveTargetName: string | null,
  targetLoopName?: string,
  newLoopName?: string,
): Promise<"save" | "discard" | "cancel"> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "unsaved-changes-dialog";
    dialog.setAttribute("aria-modal", "true");
    const actionDescription = action === "load"
      ? `load the saved loop "${escapeHtml(targetLoopName ?? "selected loop")}"`
      : "clear the workspace";
    const saveDescription = saveTargetName
      ? `Saving will update the existing saved loop "${escapeHtml(saveTargetName)}".`
      : newLoopName
        ? `Saving will create the new saved loop "${escapeHtml(newLoopName)}".`
        : "Saving will create a new saved loop with a generated name.";
    const clearDescription = action === "clear"
      ? "<p>Only the current workspace will be cleared. Saved loops will not be deleted.</p>"
      : "";
    dialog.setAttribute("aria-labelledby", "unsaved-changes-title");
    dialog.setAttribute("aria-describedby", "unsaved-changes-description");
    dialog.innerHTML = `
      <section class="unsaved-changes-panel">
        <h2 id="unsaved-changes-title">${hasUnsavedChanges ? `Unsaved changes before ${action === "load" ? "loading another loop" : "clearing the workspace"}` : "Clear workspace?"}</h2>
        <div id="unsaved-changes-description">
          ${hasUnsavedChanges ? `<p>You have unsaved changes. Choose what to do before you ${actionDescription}.</p><p>${saveDescription}</p>` : ""}
          ${clearDescription}
        </div>
        <div class="unsaved-changes-actions">
          ${hasUnsavedChanges ? `<button type="button" data-unsaved-choice="save">Save and continue</button><button type="button" data-unsaved-choice="discard">Discard and continue</button>` : `<button type="button" data-unsaved-choice="discard">Clear workspace</button>`}
          <button type="button" data-unsaved-choice="cancel">Cancel</button>
        </div>
      </section>
    `;
    const priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let settled = false;
    const finish = (choice: "save" | "discard" | "cancel") => {
      if (settled) return;
      settled = true;
      cancelPendingUnsavedDecision = null;
      if (dialog.open) dialog.close();
      dialog.remove();
      if (priorFocus?.isConnected) priorFocus.focus({ preventScroll: true });
      else root.querySelector<HTMLElement>("[data-focus-key='saved']")?.focus({ preventScroll: true });
      resolve(choice);
    };
    cancelPendingUnsavedDecision = () => finish("cancel");
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish("cancel");
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) finish("cancel");
    });
    dialog.querySelectorAll<HTMLButtonElement>("[data-unsaved-choice]").forEach((button) => {
      button.addEventListener("click", () => {
        const choice = button.dataset.unsavedChoice;
        if (choice === "save" || choice === "discard" || choice === "cancel") finish(choice);
      });
    });
    document.body.append(dialog);
    closePerformanceFilters(false);
    dialog.showModal();
  });
}

const savedLoopController = createSavedLoopController({
  root, store, catalogTemplate: CATALOG_TEMPLATE,
  scene: {
    nodeOffsets,
    current: () => ({ sceneZoom, scenePan, nodeOffsets }),
    setViewport: (zoom, pan) => { viewportAnimation = null; sceneZoom = zoom; scenePan = pan; },
    trim: trimNodeOffsets,
  },
  persistence: { saveLoops: saveSavedLoops, saveGraph, saveSettings, sanitizeGraph: appPersistence.sanitizeSavedLoopGraph },
  stopPlayback: () => playback.stop(),
  resetHistory: () => { resetGraphHistory = true; },
  setTrigger: (trigger) => { modalTriggerKey = trigger; },
  updateSettings, confirm: (message) => window.confirm(message), appendDebugLog, chooseUnsavedChanges,
});
window.addEventListener("popstate", () => cancelPendingUnsavedDecision?.());

function redrawCanvasOnly(canvas: HTMLCanvasElement, options?: { preserveOverlay?: boolean }): void {
  void canvas;
  void options;
  graphAnimation?.requestSceneFrame();
}

function paintScene(canvas: HTMLCanvasElement): void {
  const state = store.getState();
  const rect = canvas.getBoundingClientRect();
  const layout = buildLayout(rect.width, rect.height);
  const geometry = buildSceneGeometry(state, layout);
  hitZones = buildHitZones(layout, geometry, state);
  drawGraphCanvas(canvas, layout, geometry, state);

  const overlayEl = root.querySelector<HTMLElement>(".overlay");
  if (overlayEl) {
    overlayEl.innerHTML = "";
    overlayEl.style.transform = "none";
  }
}

graphAnimation = createGraphAnimation({
  getCanvas: () => root.querySelector<HTMLCanvasElement>(".webgl-stage"),
  buildLayout,
  canSimulate: () => !playback.playing && store.getState().expandedNodeId === null && !store.getState().settings.showSavedLoopsPanel,
  reducedMotion: () => reducedMotion.matches,
  stepForces: stepForceSimulation,
  advanceViewport: (now) => {
    if (store.getState().settings.showSavedLoopsPanel) return false;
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
    return viewportAnimation !== null;
  },
  hasActivePulses,
  hasActiveTransitions,
  paint: paintScene,
  requestFrame: (callback) => window.requestAnimationFrame(callback),
  cancelFrame: (id) => window.cancelAnimationFrame(id),
  now: () => performance.now(),
});

function requestSceneFrame(): void {
  graphAnimation?.requestSceneFrame();
}

const settingsPanelBindings = createSettingsPanelBindings({
  getSettings: () => store.getState().settings,
  updateSettings,
  selectStyle: graphSelection.selectStyle,
  refreshMidi: () => midi.refresh(),
  setMidiOff: () => midi.setOff(),
  appendDebugLog,
  resetAll: () => {
    if (!window.confirm("Reset all Sonic Saucepan saved loops, workspace and tab backup, view and panel choices, and preferences on this device? This cannot be undone. Choose Cancel to keep them.")) return;
    if (appPersistence.resetAll()) {
      resettingAll = true;
      window.location.reload();
    }
  },
});

const filterContainer = document.createElement("div");
filterContainer.innerHTML = buildPerformanceFilters();
function getFilterPanel(): HTMLElement {
  const panel = filterContainer.querySelector<HTMLElement>("#performance-filters");
  if (!(panel instanceof HTMLElement)) throw new Error("Expected live filters panel");
  return panel;
}
const filterPanel = getFilterPanel();
function getFilterModal(): HTMLElement {
  const modal = filterContainer.firstElementChild;
  if (!(modal instanceof HTMLElement)) throw new Error("Expected live filters modal");
  return modal;
}
const filterModal = getFilterModal();
let activeFilterNames: string[] = [];
function updateFilterButtons(): void {
  root.querySelectorAll<HTMLButtonElement>("[data-filters-toggle]").forEach((button) => {
    button.setAttribute("aria-expanded", String(filtersOpen));
    button.setAttribute("aria-label", activeFilterNames.length ? `Filters, active: ${activeFilterNames.join(", ")}` : "Filters, none active");
    const count = button.querySelector<HTMLElement>(".filter-count");
    if (count) {
      count.textContent = activeFilterNames.length ? String(activeFilterNames.length) : "";
      count.hidden = activeFilterNames.length === 0;
    }
  });
}
const releasePerformanceFilter = bindPerformanceFilters(filterPanel, (type, active, cutoff, resonance) => {
  if (!active && !chordOutput) return;
  const context = active ? prepareAudioContext() : audioContextRef;
  if (context && context.state !== "closed") getChordOutput(context).setFilter(type, active, cutoff, resonance);
}, (active) => {
  activeFilterNames = active;
  const summary = filterPanel.querySelector<HTMLElement>("[data-filters-active]");
  const text = `Active: ${active.length ? active.join(", ") : "none"}`;
  if (summary && summary.textContent !== text) summary.textContent = text;
  updateFilterButtons();
});
function closePerformanceFilters(restoreFocus: boolean): void {
  if (!filtersOpen) return;
  releasePerformanceFilter();
  filtersOpen = false;
  filterPanel.querySelectorAll<HTMLDetailsElement>("[data-performance-filter]").forEach((section) => {
    section.open = false;
    const cutoff = section.querySelector<HTMLInputElement>("[data-filter-cutoff]");
    const resonance = section.querySelector<HTMLInputElement>("[data-filter-resonance]");
    if (cutoff) {
      cutoff.value = cutoff.defaultValue;
      cutoff.setAttribute("aria-valuetext", "1095 Hz");
    }
    if (resonance) resonance.value = resonance.defaultValue;
    const value = section.querySelector<HTMLElement>("[data-filter-value]");
    const resonanceValue = section.querySelector<HTMLElement>("[data-filter-resonance-value]");
    if (value) value.textContent = "1095";
    if (resonanceValue) resonanceValue.textContent = "1";
  });
  modalHistory.close("filters");
  if (!restoreFocus) modalTriggerKey = null;
  render();
}
function setFiltersOpen(open: boolean): void {
  if (!open) {
    closePerformanceFilters(true);
    return;
  }
  filtersOpen = true;
  modalHistory.push({ kind: "filters", trigger: modalTriggerKey });
  render();
}
function setVoicingOpen(open: boolean): void {
  if (voicingOpen === open) return;
  voicingOpen = open;
  if (open) modalHistory.push({ kind: "voicing", trigger: modalTriggerKey });
  else modalHistory.close("voicing");
  render();
}
filterModal.querySelectorAll<HTMLButtonElement>("[data-filters-close]").forEach((button) => button.addEventListener("click", () => closePerformanceFilters(true)));
filterPanel.querySelector<HTMLButtonElement>("[data-filters-release]")?.addEventListener("click", releasePerformanceFilter);
window.addEventListener("blur", releasePerformanceFilter);
window.addEventListener("pagehide", releasePerformanceFilter);
window.visualViewport?.addEventListener("resize", () => updateTonePopoverHeight(root));
window.visualViewport?.addEventListener("scroll", () => updateTonePopoverHeight(root));

const debugFooter = createDebugFooter({ getSettings: () => store.getState().settings, updateSettings, appendDebugLog });

const nodeTiming = createNodeTimingController({ store, saveGraph, playChordPreview, appendDebugLog });

const workspaceControls = createWorkspaceControls({
  root, store,
  togglePanel: (panel) => {
    if (panel === "progression") progressionOpen = !progressionOpen;
    else chordNotesOpen = !chordNotesOpen;
  },
  setPanelOpen: (panel, open) => {
    if (panel === "progression") progressionOpen = open;
    else chordNotesOpen = open;
  },
  saveChordPanelPreferences, updateChordNotes: () => chordNotesPanel.update(), render,
  setModalTriggerKey: (key) => { modalTriggerKey = key; },
  tonePopoverOpen: () => tonePopoverOpen,
  setTonePopoverOpen: (open) => { tonePopoverOpen = open; },
  loopModeEdit: () => loopModeEdit,
  setLoopModeEdit: (editing) => { loopModeEdit = editing; },
  priorEditSelectionId: () => priorEditSelectionId,
  setPriorEditSelectionId: (id) => { priorEditSelectionId = id; },
  findPickerChord, playback, updateSettings,
  normalizeCentralTone, centralTones: CENTRAL_TONES, normalizeBpm, normalizeTimeSignature,
  normalizeBeatsPerChord, normalizeSwing, normalizeHumanizeAmount, normalizeAccentStrength, normalizeLayerWidth,
  beginToneSliderGesture: (pointerId) => {
    toneSliderPointerId = pointerId;
    toneSliderHistoryRecorded = false;
  },
  refreshMidi: () => midi.refresh(), openChordSheet,
  getSelectedChordFamily, styleAvailabilityMessage, graphEditor, playChordPreview,
  savedLoopController, cancelAdd, restoreGraphHistory, nodeTiming, graphSelection, selectChord,
  revealNode, centerGraph,
});

const bindCanvasInteractions = createCanvasInteractions({
  store, isEditing: () => loopModeEdit, getHitZones: () => hitZones,
  viewport: {
    current: () => ({ ...scenePan, zoom: sceneZoom }),
    target: () => viewportAnimation?.to ?? { ...scenePan, zoom: sceneZoom },
    animate: animateViewport,
    cancel: () => {
      if (viewportAnimation) saveInteractionState();
      viewportAnimation = null;
    },
    set: (value) => { scenePan.x = value.x; scenePan.y = value.y; sceneZoom = value.zoom; },
  },
  nodes: {
    move: (id, dx, dy) => {
      forcePinnedNodeId = id;
      nodeVelocities[id] = { vx: 0, vy: 0 };
      const offset = nodeOffsets[id] ?? { x: 0, y: 0 };
      nodeOffsets[id] = { x: offset.x + dx / sceneZoom, y: offset.y + dy / sceneZoom };
      if (dx !== 0 || dy !== 0) graphAnimation?.wake();
    },
    unpin: () => {
      if (forcePinnedNodeId === null) return;
      forcePinnedNodeId = null;
      graphAnimation?.wake();
    },
    finish: (id) => {
      const offset = nodeOffsets[id] ?? { x: 0, y: 0 };
      appendDebugLog(`[ui] drag node id=${id} offset=(${Math.round(offset.x)},${Math.round(offset.y)})`);
      saveInteractionState();
      graphAnimation?.wake();
    },
  },
  redraw: redrawCanvasOnly, saveInteractionState, openNodeDetails: (id) => nodeTiming.open(id),
  cycleSelectedNode: graphEditor.cycleSelectedNode, selectGraphNode: graphSelection.selectNode, selectFamily: graphSelection.selectFamily, selectChord, addNode: graphEditor.addNode, removeNode: graphEditor.removeNode,
});

const bindGraphKeyboard = createGraphKeyboard({
  root, store, isEditing: () => loopModeEdit, wrapIndex,
  selectGraphNode: graphSelection.selectNode, selectFamily: graphSelection.selectFamily, selectChord, addNode: graphEditor.addNode, removeNode: graphEditor.removeNode, centerGraph,
  revealNode,
  openNodeDetails: (id) => { modalTriggerKey = `graph-node-${id}`; nodeTiming.open(id); },
  zoomBy: (delta) => {
    const current = viewportAnimation?.to ?? { ...scenePan, zoom: sceneZoom };
    animateViewport({ ...current, zoom: clamp(current.zoom + delta, 0.30, 1.85) });
  },
  panBy: (dx, dy) => {
    const current = viewportAnimation?.to ?? { ...scenePan, zoom: sceneZoom };
    animateViewport({ ...current, x: current.x + dx, y: current.y + dy });
  },
  moveNode: (id, dx, dy) => {
    const offset = nodeOffsets[id] ?? { x: 0, y: 0 };
    nodeOffsets[id] = { x: offset.x + dx / sceneZoom, y: offset.y + dy / sceneZoom };
    nodeVelocities[id] = { vx: 0, vy: 0 };
    saveInteractionState();
    graphAnimation?.wake();
  },
});

const stageLifecycle = createStageLifecycle({
  root,
  createObserver: (callback) => new ResizeObserver(callback),
  updatePopover: () => updateTonePopoverHeight(root),
  redraw: redrawCanvasOnly,
});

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
  workspaceControls.bind(shell);
  shell.append(filterModal);
  filterModal.classList.toggle("open", filtersOpen);
  filterModal.setAttribute("aria-hidden", String(!filtersOpen));
  updateFilterButtons();
  shell.querySelectorAll<HTMLButtonElement>("[data-filters-toggle]").forEach((button) => button.addEventListener("click", () => {
    modalTriggerKey = button.dataset.focusKey ?? "filters";
    setFiltersOpen(true);
  }));
  shell.querySelector<HTMLButtonElement>("[data-graph-help-toggle]")?.addEventListener("click", () => {
    graphHelpOpen = !graphHelpOpen;
    render();
  });
  const voicingPanel = shell.querySelector<HTMLElement>("#voicing-panel");
  if (voicingPanel) {
    bindVoicingControls(voicingPanel, () => store.getState().settings, updateSettings);
    for (const part of ["chord", "bass"] as const) {
      const result = voicingPanel.querySelector<HTMLElement>(`[data-voicing-result="${part}"]`);
      if (result) result.textContent = voicingResults[part];
    }
    shell.querySelectorAll<HTMLButtonElement>("[data-voicing-toggle]").forEach((button) => button.addEventListener("click", () => {
      modalTriggerKey = button.dataset.focusKey ?? "voicing";
      setVoicingOpen(true);
    }));
    shell.querySelectorAll<HTMLButtonElement>("[data-voicing-close]").forEach((button) => button.addEventListener("click", () => setVoicingOpen(false)));
  }
  settingsPanelBindings.bindAppMenuPanel(shell);
  settingsPanelBindings.bindSettingsPanel(shell);
  settingsPanelBindings.bindPerformPanel(shell);
  nodeTiming.bind(shell);
  savedLoopController.bind(shell);
  debugFooter.bind(shell);
  bindCanvasInteractions(canvas);
  bindGraphKeyboard(shell);
  bindStageKeyboard(shell, store, cancelAdd);
  stageLifecycle.mount(canvas);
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
    playback.toggle();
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

function render(): void {
  const state = store.getState();
  const anyModalOpen = state.settings.showPanel
    || state.settings.showAppMenuPanel
    || state.settings.showPerformPanel
    || state.settings.showEffectsPanel
    || state.settings.showEqualizerPanel
    || state.settings.showSavedLoopsPanel
    || state.settings.showNodeTimingPanel || voicingOpen || filtersOpen;
  const modalKey = `${state.settings.showPanel}-${state.settings.showAppMenuPanel}-${state.settings.showPerformPanel}-${state.settings.showEffectsPanel}-${state.settings.showEqualizerPanel}-${state.settings.showSavedLoopsPanel}-${state.settings.showNodeTimingPanel}-${state.nodeTimingModalNodeId ?? "none"}-${voicingOpen}-${filtersOpen}`;
  const shellExists = !!root.querySelector(".stage-shell");
  if (toneSliderPointerId !== null && tonePopoverOpen && !anyModalOpen && shellExists) {
    patchToneSlider(root, state, loopModeEdit, undoGraphHistory.length > 0, redoGraphHistory.length > 0);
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
    savedLoopController.restoreNameFocus = patchOpenModal(root, state, nodeTiming.draftValue, savedLoopController.restoreNameFocus, savedLoopController.nameCursor);
    chordNotesPanel.update();
    return;
  }

  const snapshot = captureRenderState(root);
  if (snapshot.graphKeyboardOpen !== undefined) graphKeyboardOpen = snapshot.graphKeyboardOpen;
  const closingModal = wasModalOpen && !anyModalOpen;
  prevModalKey = modalKey;
  wasModalOpen = anyModalOpen;
  renderedStyleId = state.activeStyleId;

  const oldCanvas = root.querySelector<HTMLCanvasElement>(".webgl-stage");
  const placeholderLayout = buildLayout(oldCanvas?.clientWidth ?? window.innerWidth, oldCanvas?.clientHeight ?? window.innerHeight);
  const geometry = buildSceneGeometry(state, placeholderLayout);
  filterModal.remove();
  overlay(root, state, placeholderLayout, geometry);
  mountStage();
  prepareRenderedShell(root, snapshot.rhythmOpen, anyModalOpen);
  restoreRenderState(root, snapshot, {
    anyModalOpen, closingModal, modalTriggerKey, tonePopoverOpen,
    selectedNodeId: state.graph.selectedNodeId,
    onModalClosed: () => { modalTriggerKey = null; },
  });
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
  if (state.settings.equalizer !== previous.settings.equalizer && chordOutput) {
    chordOutput.setEqualizer(state.settings.equalizer);
  }
});
store.subscribe((state, previous) => {
  modalHistory.sync(appModalHistoryEntry(previous, modalTriggerKey), appModalHistoryEntry(state, modalTriggerKey));
});
store.subscribe((state, previous) => {
  if (previous.settings.showSavedLoopsPanel && !state.settings.showSavedLoopsPanel) graphAnimation?.wake();
  const keys = Object.keys(state) as Array<keyof AppState>;
  if (keys.every((key) => key === "debugLogs" || state[key] === previous[key])) {
    const log = root.querySelector<HTMLElement>("[data-debug-log]");
    if (log) {
      log.innerHTML = state.debugLogs.map((line) => `<div class="debug-log-line">${escapeHtml(line)}</div>`).join("");
      log.scrollTop = log.scrollHeight;
    }
    return;
  }
  if (state.settings !== previous.settings
    && keys.every((key) => key === "settings" || state[key] === previous[key])
    && (Object.keys(state.settings) as Array<keyof AppSettings>).every((key) =>
      key === "chordVoicing" || key === "bassVoicing" || state.settings[key] === previous.settings[key])) {
    patchVoicingControls(root, state.settings);
    chordNotesPanel.update();
    return;
  }
  if (playback.playing && state.graph !== previous.graph) playback.syncTracks();
  if (graphContentSignature(state.graph) !== graphContentSignature(previous.graph)) graphAnimation?.wake();
  render();
});
store.subscribe((state, previous) => {
  const keys = Object.keys(state) as Array<keyof AppState>;
  if (keys.some((key) => key !== "debugLogs" && key !== "status" && state[key] !== previous[key])) saveInteractionState();
});
render();
initMissingNodeOffsets();

requestSceneFrame();

function pauseForBackground(): void {
  releasePerformanceFilter();
  const wasPlaying = playback.playing;
  playback.stop();
  saveInteractionState();
  const settings = store.getState().settings;
  if (settings.midiEnabled && settings.midiPortId) {
    for (const channel of new Set([settings.progressionMidiChannel, settings.performMidiChannel, settings.bassMidiChannel, settings.drumsMidiChannel])) {
      void midi.send(settings.midiPortId, [0xb0 + channel - 1, 123, 0]).catch(reportMidiError);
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
  playback.stop();
  graphAnimation?.dispose();
  stageLifecycle.dispose();
});
