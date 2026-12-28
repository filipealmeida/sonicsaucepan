import type { StoreApi } from "zustand/vanilla";
import type { AppSettings, AppState, LoopGraph, SavedLoopRecord } from "./app-state";
import { identifyLegacyChords, styleAvailabilityMessage, styleSelection, transposeCatalogForCentralTone, type ChordCatalog } from "./chord-catalog";
import { createEmptyGraph, graphSequence } from "./loop-graph";
import { SAVED_LOOPS_PAGE_SIZE } from "./panel-rendering";
import { buildSavedLoopRecord as createSavedLoopRecord, currentLoopStateSignature as savedLoopSignature, findSavedLoopByName, nextGeneratedLoopName } from "./saved-loop-model";
import { normalizeMetronomeSound } from "./settings-logic";
import { DEFAULT_BASS_VOICING, DEFAULT_CHORD_VOICING } from "./chord-playback";

type LoopScene = { sceneZoom: number; scenePan: { x: number; y: number }; nodeOffsets: Record<number, { x: number; y: number }> };
type UnsavedChangesChoice = "save" | "discard" | "cancel";
type PendingWorkspaceAction = "load" | "clear";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createSavedLoopController({
  root, store, catalogTemplate, scene, persistence, stopPlayback,
  resetHistory, setTrigger, updateSettings, confirm, appendDebugLog,
  chooseUnsavedChanges,
}: {
  root: HTMLElement;
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  catalogTemplate: ChordCatalog;
  scene: {
    nodeOffsets: LoopScene["nodeOffsets"];
    current: () => LoopScene;
    setViewport: (zoom: number, pan: { x: number; y: number }) => void;
    trim: (graph: LoopGraph) => void;
  };
  persistence: {
    saveLoops: (loops: SavedLoopRecord[]) => boolean;
    saveGraph: (graph: LoopGraph) => void;
    saveSettings: (settings: AppSettings) => void;
    sanitizeGraph: (graph: unknown) => LoopGraph | null;
  };
  stopPlayback: () => void;
  resetHistory: () => void;
  setTrigger: (trigger: string | null) => void;
  updateSettings: (patch: Partial<AppSettings>, status?: string) => void;
  confirm: (message: string) => boolean;
  appendDebugLog: (message: string) => void;
  chooseUnsavedChanges: (
    action: PendingWorkspaceAction,
    hasUnsavedChanges: boolean,
    saveTargetName: string | null,
    targetLoopName?: string,
    newLoopName?: string,
  ) => Promise<UnsavedChangesChoice>;
}) {
  const { nodeOffsets } = scene;
  function currentLoopStateSignature(state: AppState): string {
    return savedLoopSignature(state, scene.current());
  }

  const initialState = store.getState();
  const initialLoop = initialState.savedLoops.find((loop) => loop.id === initialState.savedLoopSelectedId);
  const initialCatalog = initialLoop
    ? transposeCatalogForCentralTone(catalogTemplate, initialLoop.settings.centralTone)
    : null;
  const initialSelection = initialLoop && initialCatalog
    ? styleSelection(initialCatalog, initialLoop.activeStyleId ?? "original", initialLoop.selectedFamilyIndex, initialLoop.selectedChordIndex)
    : null;
  let activeSavedLoopSignature = initialLoop && initialCatalog && initialSelection
    ? savedLoopSignature({
      ...initialState,
      graph: identifyLegacyChords(initialLoop.graph, initialCatalog),
      activeStyleId: initialLoop.activeStyleId ?? "original",
      ...initialSelection,
      chordFanVisible: initialLoop.chordFanVisible,
      settings: { ...initialState.settings, ...initialLoop.settings },
    }, {
      sceneZoom: initialLoop.sceneZoom ?? 1,
      scenePan: initialLoop.scenePan ?? { x: 0, y: 0 },
      nodeOffsets: initialLoop.nodeOffsets ?? {},
    })
    : currentLoopStateSignature(initialState);
  let restoreSavedLoopNameFocus = false;
  let savedLoopNameCursor = 0;

  function shouldPromptToSaveCurrent(state: AppState): boolean {
    return hasUnsavedChanges(state);
  }

  function hasUnsavedChanges(state: AppState): boolean {
    return (!state.savedLoopSelectedId && graphSequence(state.graph).length > 0)
      || currentLoopStateSignature(state) !== activeSavedLoopSignature;
  }

  async function clearWorkspace(startNewLoop = false): Promise<void> {
    let state = store.getState();
    const hasChords = graphSequence(state.graph).length > 0;
    if (!startNewLoop && !hasChords) return;
    const changed = hasUnsavedChanges(state);
    if (hasChords || changed) {
      const choice = await chooseUnsavedChanges("clear", changed, changed ? saveTargetLoopName(state) : null, undefined, currentSavedLoopDraftValue(state).trim());
      if (choice === "cancel") return;
      if (choice === "save") {
        if (!saveCurrentLoopState()) return;
        state = store.getState();
      }
    }

    stopPlayback();

    const nextLoopName = nextGeneratedLoopName(state.savedLoops);
    const graph = createEmptyGraph();

    for (const key of Object.keys(nodeOffsets)) {
      delete nodeOffsets[Number(key)];
    }
    scene.setViewport(1, { x: 0, y: 0 });

    persistence.saveGraph(graph);
    resetHistory();
    const nextState: AppState = {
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
    };
    activeSavedLoopSignature = currentLoopStateSignature(nextState);
    restoreSavedLoopNameFocus = true;
    savedLoopNameCursor = nextLoopName.length;
    store.setState(nextState);
    appendDebugLog(`[ui] cleared workspace name="${nextLoopName}"`);
  }

  function buildSavedLoopRecord(state: AppState, id: string, name: string): SavedLoopRecord {
    return createSavedLoopRecord(state, id, name, scene.current());
  }

  function currentSavedLoopDraftValue(state: AppState): string {
    const liveInputValue = root?.querySelector<HTMLInputElement>("input[data-saved-loop-input='name']")?.value;
    if (typeof liveInputValue === "string") {
      return liveInputValue;
    }
    return state.savedLoopDraft;
  }

  function saveTargetLoopName(state: AppState): string | null {
    const selectedLoop = state.savedLoops.find((loop) => loop.id === state.savedLoopSelectedId) ?? null;
    return selectedLoop?.name ?? null;
  }

  function saveCurrentLoopState(mode: "update" | "copy" = "update"): boolean {
    const state = store.getState();
    const selectedLoop = state.savedLoops.find((loop) => loop.id === state.savedLoopSelectedId) ?? null;
    const targetLoop = mode === "update" ? selectedLoop : null;
    const name = targetLoop?.name ?? (currentSavedLoopDraftValue(state).trim() || nextGeneratedLoopName(state.savedLoops));
    if (!targetLoop && findSavedLoopByName(state.savedLoops, name)) {
      restoreSavedLoopNameFocus = true;
      savedLoopNameCursor = name.length;
      store.setState({ ...state, status: `Save cancelled. A saved loop named "${name}" already exists. Choose a different name; your workspace and saved loops are unchanged.` });
      return false;
    }
    if (targetLoop && !confirm(`Save changes to the saved loop "${targetLoop.name}"? This replaces its saved contents.`)) {
      store.setState({ ...state, status: `Save cancelled. The saved loop "${targetLoop.name}" was not overwritten; your workspace is unchanged.` });
      return false;
    }
    const id = targetLoop?.id ?? `loop-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const nextRecord = buildSavedLoopRecord(state, id, name);
    const savedLoops = [nextRecord, ...state.savedLoops.filter((loop) => loop.id !== id)];
    if (!persistence.saveLoops(savedLoops)) {
      store.setState({ ...state, status: "Could not save the current loop. Your workspace is unchanged." });
      return false;
    }
    activeSavedLoopSignature = currentLoopStateSignature(state);
    restoreSavedLoopNameFocus = true;
    savedLoopNameCursor = name.length;
    store.setState({
      ...state,
      savedLoops,
      savedLoopSelectedId: id,
      savedLoopDraft: name,
      savedLoopsPage: 0,
      status: `Saved loop ${name}`,
    });
    appendDebugLog(`[ui] saved loop id=${id} name="${name}"`);
    return true;
  }

  async function loadSavedLoopState(loopId: string): Promise<void> {
    let state = store.getState();
    let loop = state.savedLoops.find((entry) => entry.id === loopId);
    if (!loop) {
      return;
    }
    let restoredGraph = persistence.sanitizeGraph(loop.graph);
    if (!restoredGraph) return;

    if (shouldPromptToSaveCurrent(state)) {
      const choice = await chooseUnsavedChanges("load", true, saveTargetLoopName(state), loop.name, currentSavedLoopDraftValue(state).trim());
      if (choice === "cancel") return;
      if (choice === "save") {
        if (!saveCurrentLoopState()) return;
        state = store.getState();
        loop = state.savedLoops.find((entry) => entry.id === loopId);
        if (!loop) return;
        restoredGraph = persistence.sanitizeGraph(loop.graph);
        if (!restoredGraph) return;
      }
    }

    stopPlayback();

    const settings: AppSettings = {
      ...state.settings,
      ...loop.settings,
      chordVoicing: loop.settings.chordVoicing ?? { ...DEFAULT_CHORD_VOICING },
      bassVoicing: loop.settings.bassVoicing ?? { ...DEFAULT_BASS_VOICING },
      bassEnabled: loop.settings.bassEnabled !== false,
      metronomeEnabled: loop.settings.metronomeEnabled === true,
      metronomeBeat: loop.settings.metronomeBeat === "eighth" ? "eighth" : "quarter",
      metronomeSound: normalizeMetronomeSound(loop.settings.metronomeSound),
      progressionMidiChannel: clamp(Number(loop.settings.progressionMidiChannel) || Number(loop.settings.midiChannel) || 1, 1, 16),
      performMidiChannel: clamp(Number(loop.settings.performMidiChannel) || 3, 1, 16),
      drumsMidiChannel: clamp(Number(loop.settings.drumsMidiChannel) || 10, 1, 16),
      bassMidiChannel: clamp(Number(loop.settings.bassMidiChannel) || 2, 1, 16),
      showPanel: false,
      showAppMenuPanel: false,
      showPerformPanel: false,
      showEffectsPanel: false,
      showEqualizerPanel: false,
      showSavedLoopsPanel: false,
      midiPorts: state.settings.midiPorts,
    };
    const catalog = transposeCatalogForCentralTone(catalogTemplate, settings.centralTone);
    const graph = identifyLegacyChords(restoredGraph, catalog);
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
    scene.trim(graph);

    scene.setViewport(clamp(Number(loop.sceneZoom) || 1, 0.30, 1.85), {
      x: Number(loop.scenePan?.x) || 0,
      y: Number(loop.scenePan?.y) || 0,
    });

    const { selectedFamilyIndex, selectedChordIndex } = styleSelection(catalog, activeStyleId, loop.selectedFamilyIndex, loop.selectedChordIndex);

    persistence.saveSettings(settings);
    persistence.saveGraph(graph);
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
    resetHistory();
    activeSavedLoopSignature = currentLoopStateSignature(nextState);
    store.setState(nextState);
    appendDebugLog(`[ui] loaded loop id=${loop.id} name="${loop.name}"`);
  }

  function openSavedLoopsPanel(trigger: string | null): void {
    setTrigger(trigger);
    const state = store.getState();
    const selectedLoop = state.savedLoops.find((loop) => loop.id === state.savedLoopSelectedId);
    const nextDraft = selectedLoop?.name
      ?? (state.savedLoopDraft.trim() ? state.savedLoopDraft : nextGeneratedLoopName(state.savedLoops));
    if (nextDraft !== state.savedLoopDraft) store.setState({ savedLoopDraft: nextDraft });
    restoreSavedLoopNameFocus = true;
    savedLoopNameCursor = nextDraft.length;
    updateSettings({ showSavedLoopsPanel: true }, "Saved loops opened");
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
      saveCurrentLoopState("copy");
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

    shell.querySelector<HTMLButtonElement>("button[data-saved-loops-action='copy']")?.addEventListener("click", () => {
      saveCurrentLoopState("copy");
    });

    shell.querySelector<HTMLButtonElement>("button[data-saved-loops-action='new']")?.addEventListener("click", () => {
      void clearWorkspace(true);
    });

    shell.querySelectorAll<HTMLButtonElement>("button[data-saved-loop-id]").forEach((button) => {
      button.addEventListener("click", () => {
        const loopId = button.dataset.savedLoopId ?? "";
        if (!loopId) {
          return;
        }
        void loadSavedLoopState(loopId);
      });
    });

    shell.querySelectorAll<HTMLButtonElement>("button[data-saved-loops-page]").forEach((button) => {
      button.addEventListener("click", () => {
        const requestedPage = Number(button.dataset.savedLoopsPage ?? 0);
        const state = store.getState();
        const pageCount = Math.max(1, Math.ceil(state.savedLoops.length / SAVED_LOOPS_PAGE_SIZE));
        const page = clamp(requestedPage, 0, pageCount - 1);
        restoreSavedLoopNameFocus = false;
        store.setState({
          ...state,
          savedLoopsPage: page,
        });
      });
    });
  }

  return {
    clearWorkspace: () => clearWorkspace(), save: saveCurrentLoopState, load: loadSavedLoopState, open: openSavedLoopsPanel, bind: bindSavedLoopsPanel,
    hasUnsavedChanges,
    get restoreNameFocus() { return restoreSavedLoopNameFocus; },
    set restoreNameFocus(value: boolean) { restoreSavedLoopNameFocus = value; },
    get nameCursor() { return savedLoopNameCursor; },
  };
}
