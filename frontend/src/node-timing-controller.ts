import type { StoreApi } from "zustand/vanilla";
import type { AppState, EffectOption, GraphNode, LoopGraph, WaveformOption } from "./app-state";
import { findChordInCatalog, type ChordEntry } from "./chord-catalog";
import { defaultCustomChordInputFromNode, parseNodeCustomChord, resolveNodeCustomPlaybackData } from "./chord-playback";
import { setNodeAsGraphHead } from "./loop-graph";
import { BASS_PRESET_LABELS } from "./setting-options";
import { bpcLabel, effectiveEffectsForNode, effectiveWaveformForNode, normalizeBassPreset, normalizeEffects, normalizeNodeBeatsOverride, normalizeWaveform } from "./settings-logic";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createNodeTimingController({ store, saveGraph, playChordPreview, appendDebugLog }: {
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  saveGraph: (graph: LoopGraph) => void;
  playChordPreview: (chord: ChordEntry, options: {
    pulseNodeId: number; midiNotesOverride?: number[]; tonesTextOverride?: string;
    labelOverride?: string; familyNameOverride?: string;
    waveformOverride?: WaveformOption; effectsOverride?: EffectOption; inheritEffects?: boolean;
  }) => void;
  appendDebugLog: (message: string) => void;
}) {
  let restoreNodeTimingChordInputFocus = false;
  let nodeTimingChordInputCursor = 0;
  let nodeTimingChordInputSelectionEnd = 0;
  let nodeTimingChordInputSelectionDirection: "forward" | "backward" | "none" = "none";
  const nodeTimingCustomChordDrafts: Record<number, string> = {};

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
        status: `Editing chord ${state.graph.nodes[nodeId]?.chordName ?? ""}`.trim(),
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
      }), enabled ? "Custom chord enabled" : "Catalog chord restored");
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
      }), mutedToggle.checked ? "Chord muted" : "Chord unmuted");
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
      }), override === null ? "Chord waveform now inherits global setting" : `Chord waveform set to ${override}`);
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
      }), override === null ? "Chord effects now inherit global rack" : `Chord effects override set to ${override}`);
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
      }), override === null ? "Chord bass now inherits global setting" : `Chord bass set to ${BASS_PRESET_LABELS[override]}`);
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
        status: `Set ${node.chordName} as this loop’s start`,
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
          ? `${node.chordName} now inherits global duration`
          : `${node.chordName} duration set to ${bpcLabel(override)}`,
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
          status: "Chord is muted",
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
          inheritEffects: node.effectsOverride == null,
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
          inheritEffects: node.effectsOverride == null,
        });
        store.setState({
          ...state,
          status: `Tested catalog chord ${chord.full_name}`,
        });
        return;
      }

      store.setState({
        ...state,
        status: "No valid chord available to test",
      });
    });
  }

  function captureInput(input: HTMLInputElement): void {
    restoreNodeTimingChordInputFocus = true;
    nodeTimingChordInputCursor = input.selectionStart ?? input.value.length;
    nodeTimingChordInputSelectionEnd = input.selectionEnd ?? nodeTimingChordInputCursor;
    nodeTimingChordInputSelectionDirection = input.selectionDirection ?? "none";
  }

  return { open: openNodeTimingPanel, close: closeNodeTimingPanel, bind: bindNodeTimingPanel, draftValue: nodeTimingDraftInputValue, captureInput };
}
