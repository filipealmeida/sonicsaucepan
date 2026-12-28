import type { AppSettings, LoopGraph, PersistedInteractionState, SavedLoopRecord } from "./app-state";
import type { ChordCatalog } from "./chord-catalog";
import {
  readStored, writeStored, sanitizeGraph, sanitizeSettings, sanitizeInteraction, sanitizePanels, sanitizeSavedLoops,
} from "./persistence";

type StorageOperation = "read" | "write" | "recovery";

type AppPersistenceOptions = {
  keys: {
    workspace: string;
    settings: string;
    interaction: string;
    savedLoops: string;
    panels: string;
  };
  localStorage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
  sessionStorage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
  report: (key: string, operation: StorageOperation | "clear") => (message: string) => void;
  clearWriteNotice: (key: string) => void;
  defaults: () => AppSettings;
  catalog: ChordCatalog;
  styles: readonly string[];
  normalizeSavedLoops: (loops: SavedLoopRecord[]) => SavedLoopRecord[];
};

export function createAppPersistence(options: AppPersistenceOptions) {
  const { keys } = options;
  const report = options.report;
  let savedLoopsReadIncomplete = false;

  function readLocal(key: string): unknown {
    return readStored(options.localStorage, key, report(key, "read"));
  }

  function writeLocal(key: string, value: unknown): boolean {
    const saved = writeStored(options.localStorage, key, value, report(key, "write"));
    if (saved) options.clearWriteNotice(key);
    return saved;
  }

  function sanitizeLoopGraph(graph: unknown): LoopGraph | null {
    return sanitizeGraph(graph, options.catalog, report(keys.workspace, "recovery"));
  }

  function sanitizeSavedLoopGraph(graph: unknown): LoopGraph | null {
    return sanitizeGraph(graph, options.catalog, report(keys.savedLoops, "recovery"));
  }

  function loadSavedGraph(): LoopGraph | null {
    const local = readLocal(keys.workspace);
    const graph = local === undefined ? null : sanitizeLoopGraph(local);
    if (graph) return graph;
    const sessionKey = `${keys.workspace}:session`;
    const session = readStored(options.sessionStorage, keys.workspace, report(sessionKey, "read"));
    const fallback = session === undefined ? null : sanitizeLoopGraph(session);
    if (fallback) {
      report(keys.workspace, "recovery")("Restored workspace from session storage; it may not survive closing this tab.");
    }
    return fallback;
  }

  function saveGraph(graph: LoopGraph): void {
    const saved = writeLocal(keys.workspace, graph);
    const sessionKey = `${keys.workspace}:session`;
    const sessionSaved = writeStored(options.sessionStorage, keys.workspace, graph, report(sessionKey, "write"));
    if (sessionSaved) {
      options.clearWriteNotice(sessionKey);
      if (!saved) {
        report(keys.workspace, "write")("Could not save workspace locally. Kept it in this tab only; closing the tab may lose changes. Check storage permissions or free space, then make an edit to retry.");
      }
    }
  }

  function loadSettings(): AppSettings {
    const defaults = options.defaults();
    const raw = readLocal(keys.settings);
    return raw === undefined ? defaults : sanitizeSettings(raw, defaults, report(keys.settings, "recovery"));
  }

  function saveSettings(settings: AppSettings): void {
    const persisted = {
      debugFooterEnabled: settings.debugFooterEnabled,
      debugFooterCollapsed: settings.debugFooterCollapsed,
      alwaysPlayChords: settings.alwaysPlayChords,
      showContextHelp: settings.showContextHelp,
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
      effectRack: settings.effectRack,
      equalizer: settings.equalizer,
      chordPlaybackStyle: settings.chordPlaybackStyle,
      bassPreset: settings.bassPreset,
      chordVoicing: settings.chordVoicing,
      bassVoicing: settings.bassVoicing,
      bassEnabled: settings.bassEnabled,
      metronomeEnabled: settings.metronomeEnabled,
      metronomeBeat: settings.metronomeBeat,
      metronomeSound: settings.metronomeSound,
      midiEnabled: settings.midiEnabled,
      midiPortId: settings.midiPortId,
      midiChannel: settings.midiChannel,
      progressionMidiChannel: settings.progressionMidiChannel,
      performMidiChannel: settings.performMidiChannel,
      drumsMidiChannel: settings.drumsMidiChannel,
      bassMidiChannel: settings.bassMidiChannel,
    };
    writeLocal(keys.settings, persisted);
  }

  function loadInteractionState(graph: LoopGraph, savedLoops: readonly SavedLoopRecord[]): PersistedInteractionState {
    const raw = readLocal(keys.interaction);
    const interaction: PersistedInteractionState = raw === undefined
      ? {}
      : sanitizeInteraction(raw, graph, options.catalog, options.styles, report(keys.interaction, "recovery"));
    if (interaction.savedLoopSelectedId != null && !savedLoops.some((loop) => loop.id === interaction.savedLoopSelectedId)) {
      report(keys.interaction, "recovery")("Selected saved loop was unavailable; cleared the selection.");
      interaction.savedLoopSelectedId = null;
    }
    return interaction;
  }

  function saveInteractionState(payload: PersistedInteractionState): void {
    writeLocal(keys.interaction, payload);
  }

  function loadSavedLoops(): SavedLoopRecord[] {
    const raw = readStored(options.localStorage, keys.savedLoops, (message) => {
      savedLoopsReadIncomplete = true;
      report(keys.savedLoops, "read")(message);
    });
    if (raw === undefined) return [];
    const loops = sanitizeSavedLoops(
      raw, options.defaults(), options.catalog, options.styles, report(keys.savedLoops, "recovery"),
    );
    if (!Array.isArray(raw) || loops.length !== raw.length) savedLoopsReadIncomplete = true;
    return options.normalizeSavedLoops(loops);
  }

  function saveSavedLoops(loops: SavedLoopRecord[]): boolean {
    if (savedLoopsReadIncomplete) {
      report(keys.savedLoops, "write")("Cannot save loops because existing saved data could not be fully read. Existing data was left unchanged; check storage or restore it, then reload before trying again.");
      return false;
    }
    return writeLocal(keys.savedLoops, loops);
  }

  function loadPanels(): { progressionOpen: boolean; chordNotesOpen: boolean } | undefined {
    const raw = readLocal(keys.panels);
    return raw === undefined ? undefined : sanitizePanels(raw, report(keys.panels, "recovery"));
  }

  function savePanels(preferences: { progressionOpen: boolean; chordNotesOpen: boolean }): void {
    writeLocal(keys.panels, preferences);
  }

  function resetAll(): boolean {
    let succeeded = true;
    for (const key of [keys.workspace, keys.settings, keys.interaction, keys.savedLoops, keys.panels]) {
      try {
        options.localStorage().removeItem(key);
        options.clearWriteNotice(key);
      } catch (error) {
        succeeded = false;
        report(key, "clear")(`Could not clear saved data (${error instanceof Error ? error.message : String(error)}).`);
      }
    }

    const sessionKey = `${keys.workspace}:session`;
    try {
      options.sessionStorage().removeItem(keys.workspace);
      options.clearWriteNotice(sessionKey);
    } catch (error) {
      succeeded = false;
      report(sessionKey, "clear")(`Could not clear saved data (${error instanceof Error ? error.message : String(error)}).`);
    }
    return succeeded;
  }

  return {
    sanitizeLoopGraph, sanitizeSavedLoopGraph, loadSavedGraph, saveGraph, loadSettings, saveSettings,
    loadInteractionState, saveInteractionState, loadSavedLoops, saveSavedLoops,
    loadPanels, savePanels, resetAll,
  };
}
