import type { AppSettings, GraphNode, LoopGraph, PersistedInteractionState, SavedLoopRecord, VoicingSettings } from "./app-state";
import type { ChordCatalog } from "./chord-catalog";
import { nextAvailableNodeId } from "./loop-graph";
import { effectRackFromLegacy } from "./effects";
import { DEFAULT_BASS_VOICING, DEFAULT_CHORD_VOICING } from "./chord-playback";

type Report = (message: string) => void;
type ObjectValue = Record<string, unknown>;
const object = (value: unknown): value is ObjectValue => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nodeId = (value: unknown): value is number => finite(value) && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const beats = [0.125, 0.25, 0.5, 1, 2, 3, 4, 8];
const waveforms = ["sine", "square", "sawtooth", "triangle"];
const effects = ["none", "delay", "chorus"];
const bassPresets = ["off", "root", "root-octave", "root-fifth", "oom-pah", "stride"];

function field<T>(source: ObjectValue, key: string, fallback: T, valid: (value: unknown) => value is T, report: Report): T {
  const value = source[key];
  if (value === undefined) return fallback;
  if (valid(value)) return value;
  report(`Invalid ${key}; restored its default.`);
  return fallback;
}

const boolean = (value: unknown): value is boolean => typeof value === "boolean";
const string = (value: unknown): value is string => typeof value === "string";
const range = (min: number, max: number, integer = false) => (value: unknown): value is number =>
  finite(value) && value >= min && value <= max && (!integer || Number.isInteger(value));
const choice = <T extends string>(values: readonly T[]) => (value: unknown): value is T =>
  string(value) && values.some((option) => option === value);

function sanitizeVoicing(value: unknown, fallback: VoicingSettings, maxPointer: number, label: string, report: Report): VoicingSettings {
  if (value !== undefined && !object(value)) report(`Invalid ${label}; restored its default.`);
  const source = object(value) ? value : {};
  return {
    mode: field(source, "mode", fallback.mode, choice(["octave", "note"]), report),
    octaves: field(source, "octaves", fallback.octaves, range(-10, 10, true), report),
    pointer: field(source, "pointer", fallback.pointer, range(0, maxPointer, true), report),
  };
}

export function sanitizeSettings(value: unknown, defaults: AppSettings, report: Report): AppSettings {
  if (!object(value)) {
    report("Settings were invalid or missing; restored defaults.");
    return { ...defaults };
  }
  const result = { ...defaults };
  for (const key of ["debugFooterEnabled", "debugFooterCollapsed", "alwaysPlayChords", "showContextHelp", "bassEnabled", "metronomeEnabled", "midiEnabled"] as const) {
    result[key] = field(value, key, defaults[key], boolean, report);
  }
  result.centralTone = field(value, "centralTone", defaults.centralTone, choice(["A", "A#", "Bb", "B", "B#", "Cb", "C", "C#", "Db", "D", "D#", "Eb", "E", "E#", "Fb", "F", "F#", "Gb", "G", "G#", "Ab"]), report);
  for (const [key, min, max] of [["bpm", 40, 240], ["swing", 0, 75], ["humanizeAmount", 0, 100], ["accentStrength", 0, 150], ["layerWidth", 0, 100]] as const) {
    result[key] = field(value, key, defaults[key], range(min, max), report);
  }
  result.beatsPerChord = field(value, "beatsPerChord", defaults.beatsPerChord, (v): v is number => finite(v) && beats.includes(v), report);
  result.timeSignature = field(value, "timeSignature", defaults.timeSignature, choice(["4/4", "3/4", "6/8"]), report);
  result.waveform = field(value, "waveform", defaults.waveform, choice(["sine", "square", "sawtooth", "triangle"]), report);
  result.effects = field(value, "effects", defaults.effects, choice(["none", "delay", "chorus"]), report);
  const rackDefaults = effectRackFromLegacy(result.effects);
  if (value.effectRack !== undefined && !object(value.effectRack)) report("Invalid effectRack; restored legacy effects.");
  const rack = object(value.effectRack) ? value.effectRack : {};
  result.effectRack = {
    chorusEnabled: field(rack, "chorusEnabled", rackDefaults.chorusEnabled, boolean, report),
    chorusDepth: field(rack, "chorusDepth", rackDefaults.chorusDepth, range(0, 30), report),
    delayEnabled: field(rack, "delayEnabled", rackDefaults.delayEnabled, boolean, report),
    delayTime: field(rack, "delayTime", rackDefaults.delayTime, range(20, 1000), report),
    delayFeedback: field(rack, "delayFeedback", rackDefaults.delayFeedback, range(0, 80), report),
    delayMix: field(rack, "delayMix", rackDefaults.delayMix, range(0, 100), report),
  };
  if (value.equalizer !== undefined && !object(value.equalizer)) report("Invalid equalizer; restored its default.");
  const equalizer = object(value.equalizer) ? value.equalizer : {};
  result.equalizer = {
    low: field(equalizer, "low", 0, range(-12, 12), report),
    mid: field(equalizer, "mid", 0, range(-12, 12), report),
    high: field(equalizer, "high", 0, range(-12, 12), report),
  };
  result.bassPreset = field(value, "bassPreset", defaults.bassPreset, choice(["off", "root", "root-octave", "root-fifth", "oom-pah", "stride"]), report);
  result.chordPlaybackStyle = field(value, "chordPlaybackStyle", defaults.chordPlaybackStyle, choice(["block", "arpeggio"]), report);
  result.chordVoicing = sanitizeVoicing(value.chordVoicing, defaults.chordVoicing ?? DEFAULT_CHORD_VOICING, 116, "chord voicing", report);
  result.bassVoicing = sanitizeVoicing(value.bassVoicing, defaults.bassVoicing ?? DEFAULT_BASS_VOICING, 104, "bass voicing", report);
  result.metronomeBeat = field(value, "metronomeBeat", defaults.metronomeBeat, choice(["quarter", "eighth"]), report);
  result.metronomeSound = field(value, "metronomeSound", defaults.metronomeSound, choice(["click", "backbeat", "four-on-floor", "half-time", "funk", "latin"]), report);
  result.midiPortId = field(value, "midiPortId", defaults.midiPortId, string, report);
  result.midiChannel = field(value, "midiChannel", defaults.midiChannel, range(1, 16, true), report);
  result.progressionMidiChannel = field(value, "progressionMidiChannel", result.midiChannel, range(1, 16, true), report);
  result.performMidiChannel = field(value, "performMidiChannel", defaults.performMidiChannel, range(1, 16, true), report);
  result.drumsMidiChannel = field(value, "drumsMidiChannel", defaults.drumsMidiChannel, range(1, 16, true), report);
  result.bassMidiChannel = field(value, "bassMidiChannel", defaults.bassMidiChannel, range(1, 16, true), report);
  return result;
}

export function sanitizeGraph(value: unknown, catalog: ChordCatalog, report: Report): LoopGraph | null {
  if (!object(value) || !object(value.nodes)) {
    report("Graph was invalid; could not restore it.");
    return null;
  }
  const nodes: Record<number, GraphNode> = {};
  const rawLinks = new Map<number, unknown>();
  const chordIds = new Set(catalog.families.flatMap((family) => family.chords.map((chord) => chord.id)));
  for (const [key, raw] of Object.entries(value.nodes)) {
    const id = Number(key);
    if (!nodeId(id) || String(id) !== key || !object(raw) || !string(raw.chordName) || !raw.chordName.trim()) {
      report(`Skipped malformed graph node ${key}.`);
      continue;
    }
    if (raw.id !== undefined && raw.id !== id) report(`Repaired node ID ${key}.`);
    const node: GraphNode = {
      id, type: field(raw, "type", "chord-selection", choice(["chord-selection"]), report),
      chordName: raw.chordName,
      nextId: id,
    };
    rawLinks.set(id, raw.nextId);
    if (raw.chordId !== undefined) {
      if (string(raw.chordId) && raw.chordId.length > 0) {
        node.chordId = raw.chordId;
        if (!chordIds.has(raw.chordId)) report(`Chord ID on node ${id} is unavailable; identity preserved.`);
      } else report(`Invalid chordId on node ${id}; retained chord name.`);
    }
    node.beatsPerChordOverride = field(raw, "beatsPerChordOverride", null, (v): v is number | null => v === null || finite(v) && beats.includes(v), report);
    node.waveformOverride = field(raw, "waveformOverride", null, (v): v is GraphNode["waveformOverride"] => v === null || choice(waveforms)(v), report);
    node.effectsOverride = field(raw, "effectsOverride", null, (v): v is GraphNode["effectsOverride"] => v === null || choice(effects)(v), report);
    node.bassPresetOverride = field(raw, "bassPresetOverride", null, (v): v is GraphNode["bassPresetOverride"] => v === null || choice(bassPresets)(v), report);
    for (const key of ["muted", "customChordEnabled", "customChordTransposeWithCentralTone"] as const) {
      node[key] = field(raw, key, false, boolean, report);
    }
    node.customChordInputKind = field(raw, "customChordInputKind", "tones", choice(["tones", "midi"] as const), report);
    node.customChordRawInput = field(raw, "customChordRawInput", "", string, report);
    nodes[id] = node;
  }
  const ids = Object.keys(nodes).map(Number).sort((a, b) => a - b);
  if (!ids.length && Object.keys(value.nodes).length) {
    report("No valid graph nodes remained.");
    return null;
  }
  const predecessor = new Map<number, number>();
  const broken: number[] = [];
  for (const id of ids) {
    const next = rawLinks.get(id);
    if (!nodeId(next) || !nodes[next]) {
      broken.push(id);
      continue;
    }
    if (predecessor.has(next)) {
      report("Graph has ambiguous overlapping links; could not restore it.");
      return null;
    }
    nodes[id].nextId = next;
    predecessor.set(next, id);
  }
  for (const id of broken) {
    report(`Repaired broken link on node ${id}.`);
    const seen = new Set<number>();
    let next = rawLinks.get(id);
    while (nodeId(next) && !nodes[next] && !seen.has(next)) {
      seen.add(next);
      const raw = value.nodes[String(next)];
      if (!object(raw)) break;
      next = raw.nextId;
    }
    if (nodeId(next) && nodes[next] && !predecessor.has(next)) {
      nodes[id].nextId = next;
      predecessor.set(next, id);
    } else {
      let start = id;
      while (predecessor.has(start)) start = predecessor.get(start)!;
      nodes[id].nextId = start;
      predecessor.set(start, id);
    }
  }
  const cycleByNode = new Map<number, number>();
  for (const id of ids) {
    if (cycleByNode.has(id)) continue;
    let cursor = id;
    do {
      cycleByNode.set(cursor, id);
      cursor = nodes[cursor].nextId;
    } while (cursor !== id);
  }
  const heads: number[] = [];
  const headCycles = new Set<number>();
  if (value.headIds !== undefined && !Array.isArray(value.headIds)) report("Invalid graph heads; repaired from headId.");
  const candidates = Array.isArray(value.headIds) ? [...value.headIds] : [];
  if (value.headId !== candidates[0]) candidates.push(value.headId);
  for (const head of candidates) {
    if (head === undefined || head === -1 && !ids.length) continue;
    if (!nodeId(head) || !nodes[head]) {
      report("Invalid graph head; removed.");
    } else if (headCycles.has(cycleByNode.get(head)!)) {
      report("Duplicate graph head; removed.");
    } else {
      heads.push(head);
      headCycles.add(cycleByNode.get(head)!);
    }
  }
  for (const id of ids) {
    const cycle = cycleByNode.get(id)!;
    if (!headCycles.has(cycle)) {
      heads.push(id);
      headCycles.add(cycle);
      report("Missing graph head; restored a disconnected loop.");
    }
  }
  const headId = heads[0] ?? -1;
  const selectedNodeId = nodeId(value.selectedNodeId) && nodes[value.selectedNodeId] ? value.selectedNodeId : headId;
  if (value.selectedNodeId !== undefined && value.selectedNodeId !== selectedNodeId) report("Invalid selected node; restored graph head.");
  const maxId = ids.length ? ids[ids.length - 1] : -1;
  const minimumNext = maxId === Number.MAX_SAFE_INTEGER - 1 ? 0 : maxId + 1;
  const fallbackNext = nextAvailableNodeId(nodes, minimumNext);
  const nextNodeId = field(value, "nextNodeId", fallbackNext,
    (v): v is number => nodeId(v) && !nodes[v], report);
  return { headId, headIds: heads, selectedNodeId, nextNodeId, nodes };
}

function point(value: unknown, report: Report): { x: number; y: number } {
  if (!object(value)) {
    if (value !== undefined) report("Invalid position; restored origin.");
    return { x: 0, y: 0 };
  }
  return { x: field(value, "x", 0, finite, report), y: field(value, "y", 0, finite, report) };
}

function styleId(value: unknown, styles: readonly string[], report: Report): string {
  if (value === undefined) return "original";
  if (!string(value) || !value.trim()) {
    report("Invalid style ID; restored Original.");
    return "original";
  }
  if (!styles.includes(value)) report(`Chord style "${value}" is unavailable; existing chords preserved.`);
  return value;
}

export function sanitizeInteraction(value: unknown, graph: LoopGraph, catalog: ChordCatalog, styles: readonly string[], report: Report): PersistedInteractionState {
  if (!object(value)) {
    report("Interaction state was invalid; restored defaults.");
    return {};
  }
  const offsets: Record<number, { x: number; y: number }> = {};
  if (value.nodeOffsets !== undefined && !object(value.nodeOffsets)) report("Invalid node offsets; restored defaults.");
  if (object(value.nodeOffsets)) {
    for (const [key, offset] of Object.entries(value.nodeOffsets)) {
      const id = Number(key);
      if (!nodeId(id) || String(id) !== key || !graph.nodes[id]) {
        report(`Discarded offset for unknown node ${key}.`);
        continue;
      }
      offsets[id] = point(offset, report);
    }
  }
  const activeStyleId = styleId(value.activeStyleId, styles, report);
  const firstFamily = catalog.families.findIndex((family) => family.styleId === activeStyleId);
  const familyIndex = field(value, "selectedFamilyIndex", firstFamily, range(-1, catalog.families.length - 1, true), report);
  const chordCount = catalog.families[familyIndex]?.chords.length ?? 0;
  return {
    activeStyleId,
    ...(value.selectedFamilyIndex === undefined ? {} : { selectedFamilyIndex: familyIndex }),
    ...(value.selectedChordIndex === undefined ? {} : { selectedChordIndex: field(value, "selectedChordIndex", 0, range(0, Math.max(0, chordCount - 1), true), report) }),
    chordFanVisible: field(value, "chordFanVisible", false, boolean, report),
    sceneZoom: field(value, "sceneZoom", 1, range(0.30, 1.85), report),
    scenePan: point(value.scenePan, report),
    nodeOffsets: offsets,
    savedLoopSelectedId: field(value, "savedLoopSelectedId", null, (v): v is string | null => v === null || string(v), report),
    ...(value.savedLoopDraft === undefined ? {} : { savedLoopDraft: field(value, "savedLoopDraft", "", string, report) }),
    savedLoopsPage: field(value, "savedLoopsPage", 0, range(0, Number.MAX_SAFE_INTEGER, true), report),
  };
}

export function sanitizePanels(value: unknown, report: Report): { progressionOpen: boolean; chordNotesOpen: boolean } {
  if (!object(value)) {
    report("Panel preferences were invalid; restored defaults.");
    return { progressionOpen: true, chordNotesOpen: false };
  }
  return {
    progressionOpen: field(value, "progressionOpen", true, boolean, report),
    chordNotesOpen: field(value, "chordNotesOpen", false, boolean, report),
  };
}

export function sanitizeSavedLoops(value: unknown, defaults: AppSettings, catalog: ChordCatalog, styles: readonly string[], report: Report): SavedLoopRecord[] {
  if (!Array.isArray(value)) {
    report("Saved loops were not an array; could not restore them.");
    return [];
  }
  const loops: SavedLoopRecord[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    if (!object(raw) || !string(raw.id) || !raw.id.trim() || !string(raw.name) || ids.has(raw.id)) {
      report("Skipped malformed or duplicate saved loop.");
      continue;
    }
    const graph = sanitizeGraph(raw.graph, catalog, report);
    if (!graph) {
      report(`Could not restore saved loop "${raw.name}".`);
      continue;
    }
    const {
      showPanel, showAppMenuPanel, showPerformPanel, showEffectsPanel, showEqualizerPanel, showSavedLoopsPanel, showNodeTimingPanel,
      debugFooterCollapsed, alwaysPlayChords, showContextHelp, midiPorts, ...settings
    } = sanitizeSettings(raw.settings, defaults, report);
    const interaction = sanitizeInteraction(raw, graph, catalog, styles, report);
    loops.push({
      id: raw.id, name: raw.name, graph, settings,
      activeStyleId: interaction.activeStyleId,
      selectedFamilyIndex: interaction.selectedFamilyIndex ?? 0,
      selectedChordIndex: interaction.selectedChordIndex ?? 0,
      chordFanVisible: interaction.chordFanVisible ?? false,
      sceneZoom: interaction.sceneZoom ?? 1,
      scenePan: point(raw.scenePan, report),
      nodeOffsets: Object.fromEntries(Object.entries(interaction.nodeOffsets ?? {}).map(([id, offset]) => [id, { x: offset.x ?? 0, y: offset.y ?? 0 }])),
      updatedAt: field(raw, "updatedAt", "", (v): v is string => string(v) && (v === "" || Number.isFinite(Date.parse(v))), report),
    });
    ids.add(raw.id);
  }
  return loops;
}

export function readStored(getStorage: () => Pick<Storage, "getItem">, key: string, report: Report): unknown {
  try {
    const raw = getStorage().getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch (error) {
    report(`Could not read saved data (${error instanceof Error ? error.message : String(error)}). The app may use defaults; check storage permissions and avoid clearing site or app data if you need your saved loops.`);
    return undefined;
  }
}

export function writeStored(getStorage: () => Pick<Storage, "setItem">, key: string, value: unknown, report: Report): boolean {
  try {
    getStorage().setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    report(`Could not save data (${error instanceof Error ? error.message : String(error)}). Changes are not saved to this storage. Check storage permissions or free space, then try saving again.`);
    return false;
  }
}
