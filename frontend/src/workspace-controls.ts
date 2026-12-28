import type { StoreApi } from "zustand/vanilla";
import type { AppSettings, AppState } from "./app-state";
import type { ChordEntry } from "./chord-catalog";

type SettingsPatch = (patch: Partial<AppSettings>, status?: string) => void;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

type WorkspaceControlsOptions = {
  root: HTMLElement;
  store: Pick<StoreApi<AppState>, "getState" | "setState">;
  togglePanel: (panel: "progression" | "chord-notes") => void;
  setPanelOpen: (panel: "progression" | "chord-notes", open: boolean) => void;
  saveChordPanelPreferences: () => void;
  updateChordNotes: () => void;
  render: () => void;
  setModalTriggerKey: (key: string | null) => void;
  tonePopoverOpen: () => boolean;
  setTonePopoverOpen: (open: boolean) => void;
  loopModeEdit: () => boolean;
  setLoopModeEdit: (editing: boolean) => void;
  priorEditSelectionId: () => number;
  setPriorEditSelectionId: (id: number) => void;
  findPickerChord: (state: AppState, node: AppState["graph"]["nodes"][number] | undefined) => { familyIndex: number; chordIndex: number } | null;
  playback: { playing: boolean; stop: () => void; toggle: () => void };
  updateSettings: SettingsPatch;
  normalizeCentralTone: (value: unknown) => string;
  centralTones: readonly string[];
  normalizeBpm: (value: unknown) => number;
  normalizeTimeSignature: (value: unknown) => AppSettings["timeSignature"];
  normalizeBeatsPerChord: (value: unknown) => number;
  normalizeSwing: (value: unknown) => number;
  normalizeHumanizeAmount: (value: unknown) => number;
  normalizeAccentStrength: (value: unknown) => number;
  normalizeLayerWidth: (value: unknown) => number;
  beginToneSliderGesture: (pointerId: number) => void;
  refreshMidi: () => Promise<boolean>;
  openChordSheet: (state: AppState) => void;
  getSelectedChordFamily: (state: AppState) => { chords: ChordEntry[] };
  styleAvailabilityMessage: (catalog: AppState["catalog"], styleId: string) => string;
  graphEditor: {
    addInitialNode: (chord?: ChordEntry, fromEditor?: boolean) => void;
    addNode: (nodeId?: number, fromEditor?: boolean) => void;
    removeNode: (nodeId: number, restoreFocus?: boolean) => void;
  };
  playChordPreview: (chord: ChordEntry, options: { velocity: number; humanize: boolean }) => void;
  savedLoopController: { clearWorkspace: () => void; open: (trigger: string) => void };
  cancelAdd: () => void;
  restoreGraphHistory: (direction: "undo" | "redo") => void;
  nodeTiming: { open: (nodeId: number) => void };
  graphSelection: {
    selectFamily: (index: number) => void;
    selectNode: (nodeId: number, expandIfSelected?: boolean, fromEditor?: boolean) => void;
  };
  selectChord: (index: number, fromEditor?: boolean) => void;
  revealNode: (canvas: HTMLCanvasElement, nodeId: number) => void;
  centerGraph: () => void;
};

export function createWorkspaceControls(options: WorkspaceControlsOptions) {
  function bind(shell: HTMLElement): void {
    shell.querySelectorAll<HTMLButtonElement>("[data-panel-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        options.togglePanel(button.dataset.panelToggle === "progression" ? "progression" : "chord-notes");
        options.saveChordPanelPreferences();
        options.render();
      });
    });
    options.updateChordNotes();
    shell.querySelector<HTMLButtonElement>("button[data-action='app-menu']")?.addEventListener("click", () => {
      options.setModalTriggerKey("app-menu");
      options.updateSettings({ showAppMenuPanel: true }, "App menu opened");
    });
    shell.querySelector<HTMLButtonElement>("button[data-action='recover-style']")?.addEventListener("click", () => {
      options.setModalTriggerKey("style-recovery");
      options.updateSettings({ showAppMenuPanel: true }, "Choose an available chord style");
      options.root.querySelector<HTMLSelectElement>("[data-app-menu-setting='chord-style']")?.focus({ preventScroll: true });
    });
    shell.querySelector<HTMLButtonElement>("button[data-action='tone-popover']")?.addEventListener("click", () => {
      options.setTonePopoverOpen(!options.tonePopoverOpen());
      options.render();
    });
    shell.querySelector<HTMLButtonElement>("button[data-action='loop-mode']")?.addEventListener("click", () => {
      const editing = !options.loopModeEdit();
      options.setLoopModeEdit(editing);
      if (!editing) {
        options.setPriorEditSelectionId(options.store.getState().graph.selectedNodeId);
        options.playback.stop();
        options.store.setState({ expandedNodeId: null, chordFanVisible: false, status: "Play chords mode. Tap a chord to audition it." });
      } else {
        const state = options.store.getState();
        const previousId = options.priorEditSelectionId();
        const restoreId = state.graph.nodes[previousId] ? previousId : state.graph.selectedNodeId;
        const match = options.findPickerChord(state, state.graph.nodes[restoreId]);
        options.store.setState({
          graph: { ...state.graph, selectedNodeId: restoreId },
          selectedFamilyIndex: match?.familyIndex ?? state.selectedFamilyIndex,
          selectedChordIndex: match?.chordIndex ?? state.selectedChordIndex,
          status: "Edit mode. Loop playback remains stopped.",
        });
      }
      options.render();
    });
    shell.querySelector<HTMLButtonElement>("[data-tone-action='close']")?.addEventListener("click", () => {
      options.setTonePopoverOpen(false);
      options.render();
      options.root.querySelector<HTMLElement>("[data-focus-key='key']")?.focus({ preventScroll: true });
    });
    const toneSelect = shell.querySelector<HTMLSelectElement>("select[data-tone-setting='central-tone']");
    toneSelect?.addEventListener("change", () => options.updateSettings(
      { centralTone: options.normalizeCentralTone(toneSelect.value) },
      `Central tone set to ${toneSelect.value}; progression transposed`,
    ));
    shell.querySelector<HTMLButtonElement>("[data-tone-action='tone-prev']")?.addEventListener("click", () => {
      const index = options.centralTones.indexOf(options.normalizeCentralTone(options.store.getState().settings.centralTone));
      const tone = options.centralTones[(index - 1 + options.centralTones.length) % options.centralTones.length];
      options.updateSettings({ centralTone: tone }, `Central tone set to ${tone}; progression transposed`);
    });
    shell.querySelector<HTMLButtonElement>("[data-tone-action='tone-next']")?.addEventListener("click", () => {
      const index = options.centralTones.indexOf(options.normalizeCentralTone(options.store.getState().settings.centralTone));
      const tone = options.centralTones[(index + 1) % options.centralTones.length];
      options.updateSettings({ centralTone: tone }, `Central tone set to ${tone}; progression transposed`);
    });
    const bpmInput = shell.querySelector<HTMLInputElement>("input[data-tone-setting='bpm']");
    bpmInput?.addEventListener("input", () => {
      const bpm = Number(bpmInput.value);
      if (bpmInput.value !== "" && bpm >= 40 && bpm <= 240) options.updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
    });
    bpmInput?.addEventListener("change", () => {
      const bpm = options.normalizeBpm(bpmInput.value);
      options.updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
    });
    shell.querySelector<HTMLButtonElement>("[data-tone-action='bpm-minus']")?.addEventListener("click", () => {
      const bpm = clamp(options.store.getState().settings.bpm - 1, 40, 240);
      options.updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
    });
    shell.querySelector<HTMLButtonElement>("[data-tone-action='bpm-plus']")?.addEventListener("click", () => {
      const bpm = clamp(options.store.getState().settings.bpm + 1, 40, 240);
      options.updateSettings({ bpm }, `Tempo set to ${bpm} BPM`);
    });
    shell.querySelector<HTMLSelectElement>("select[data-tone-setting='time-signature']")?.addEventListener("change", (event) => {
      options.updateSettings({ timeSignature: options.normalizeTimeSignature((event.currentTarget as HTMLSelectElement).value) });
    });
    shell.querySelector<HTMLSelectElement>("select[data-tone-setting='beats-per-chord']")?.addEventListener("change", (event) => {
      options.updateSettings({ beatsPerChord: options.normalizeBeatsPerChord((event.currentTarget as HTMLSelectElement).value) });
    });
    shell.querySelector<HTMLButtonElement>("[data-tone-action='metronome']")?.addEventListener("click", () => {
      const metronomeEnabled = !options.store.getState().settings.metronomeEnabled;
      options.updateSettings({ metronomeEnabled }, `Metronome ${metronomeEnabled ? "on" : "off"}`);
    });
    shell.querySelector<HTMLSelectElement>("select[data-tone-setting='metronome-beat']")?.addEventListener("change", (event) => {
      const metronomeBeat = (event.currentTarget as HTMLSelectElement).value === "eighth" ? "eighth" : "quarter";
      options.updateSettings({ metronomeBeat }, `Metronome set to ${metronomeBeat} notes`);
    });
    shell.querySelector<HTMLButtonElement>("[data-tone-action='chord-details']")?.addEventListener("click", () => {
      options.setTonePopoverOpen(false);
      options.setModalTriggerKey("key");
      options.nodeTiming.open(options.store.getState().graph.selectedNodeId);
    });
    shell.querySelector<HTMLButtonElement>("[data-tone-action='sound']")?.addEventListener("click", () => {
      options.setTonePopoverOpen(false);
      options.setModalTriggerKey("key");
      options.updateSettings({ showPerformPanel: true }, "Sound opened");
    });
    shell.querySelector<HTMLInputElement>("input[data-tone-setting='swing']")?.addEventListener("input", (event) => {
      options.updateSettings({ swing: options.normalizeSwing((event.currentTarget as HTMLInputElement).value) });
    });
    shell.querySelector<HTMLInputElement>("input[data-tone-setting='humanize']")?.addEventListener("input", (event) => {
      options.updateSettings({ humanizeAmount: options.normalizeHumanizeAmount((event.currentTarget as HTMLInputElement).value) });
    });
    shell.querySelector<HTMLInputElement>("input[data-tone-setting='accent']")?.addEventListener("input", (event) => {
      options.updateSettings({ accentStrength: options.normalizeAccentStrength((event.currentTarget as HTMLInputElement).value) });
    });
    shell.querySelector<HTMLInputElement>("input[data-tone-setting='layer-width']")?.addEventListener("input", (event) => {
      options.updateSettings({ layerWidth: options.normalizeLayerWidth((event.currentTarget as HTMLInputElement).value) });
    });
    shell.querySelectorAll<HTMLInputElement>("input[data-tone-range]").forEach((slider) => {
      slider.addEventListener("pointerdown", (event) => options.beginToneSliderGesture(event.pointerId));
      slider.addEventListener("input", () => {
        const value = Number(slider.value);
        switch (slider.dataset.toneRange) {
          case "bpm": options.updateSettings({ bpm: options.normalizeBpm(value) }, `Tempo set to ${value} BPM`); break;
          case "swing": options.updateSettings({ swing: options.normalizeSwing(value) }); break;
          case "humanize": options.updateSettings({ humanizeAmount: options.normalizeHumanizeAmount(value) }); break;
          case "accent": options.updateSettings({ accentStrength: options.normalizeAccentStrength(value) }); break;
          case "layer-width": options.updateSettings({ layerWidth: options.normalizeLayerWidth(value) }); break;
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
        options.setModalTriggerKey(button.dataset.focusKey ?? null);
        options.updateSettings({ showPanel: true }, "MIDI panel opened");
      });
    });

    shell.querySelector<HTMLButtonElement>("button[data-action='add-initial']")?.addEventListener("click", () => {
      options.setPanelOpen("progression", true);
      options.store.setState({ chordPickerMode: "add-layer", status: "Choose the first chord of your new parallel loop." });
      options.root.querySelector<HTMLElement>("[data-chord-index]")?.focus();
    });
    shell.querySelector<HTMLButtonElement>("button[data-action='share-chord-sheet']")?.addEventListener("click", () => options.openChordSheet(options.store.getState()));
    shell.querySelectorAll<HTMLButtonElement>("button[data-action='start-loop']").forEach((button) => {
      button.addEventListener("click", () => {
        const state = options.store.getState();
        const chord = options.getSelectedChordFamily(state).chords[0];
        if (!chord) {
          options.store.setState({ status: options.styleAvailabilityMessage(state.catalog, state.activeStyleId) || "Unable to start: no starting chord is available." });
          return;
        }
        options.graphEditor.addInitialNode(chord);
        if (state.settings.alwaysPlayChords || !options.playback.playing) options.playChordPreview(chord, { velocity: 1, humanize: false });
        const target = state.graphFullView
          ? options.root.querySelector<HTMLElement>("[data-focus-key='graph-add']")
          : options.root.querySelector<HTMLElement>(".step-chip.selected") ?? options.root.querySelector<HTMLElement>("[data-focus-key='toggle-progression']");
        target?.focus({ preventScroll: true });
      });
    });
    shell.querySelectorAll<HTMLButtonElement>("button[data-action='add']").forEach((button) => {
      button.addEventListener("click", () => options.graphEditor.addNode());
    });
    shell.querySelectorAll<HTMLButtonElement>("[data-add-after-node]").forEach((button) => {
      button.addEventListener("click", () => {
        options.graphEditor.addNode(Number(button.dataset.addAfterNode), true);
        const selectedId = options.store.getState().graph.selectedNodeId;
        options.root.querySelector<HTMLElement>(`[data-focus-key="node-${selectedId}"]`)?.focus();
      });
    });
    shell.querySelector<HTMLButtonElement>("button[data-action='clear-workspace']")?.addEventListener("click", options.savedLoopController.clearWorkspace);
    shell.querySelector<HTMLButtonElement>("button[data-action='cancel-add']")?.addEventListener("click", options.cancelAdd);
    shell.querySelectorAll<HTMLButtonElement>("button[data-action='remove']").forEach((button) => {
      button.addEventListener("click", () => options.graphEditor.removeNode(options.store.getState().graph.selectedNodeId, button.dataset.focusKey === "remove"));
    });
    shell.querySelector<HTMLButtonElement>("button[data-action='undo']")?.addEventListener("click", () => options.restoreGraphHistory("undo"));
    shell.querySelector<HTMLButtonElement>("button[data-action='redo']")?.addEventListener("click", () => options.restoreGraphHistory("redo"));
    shell.querySelector<HTMLButtonElement>("button[data-action='edit-node']")?.addEventListener("click", () => {
      options.setModalTriggerKey("edit-node");
      options.nodeTiming.open(options.store.getState().graph.selectedNodeId);
    });
    shell.querySelectorAll<HTMLButtonElement>("button[data-action='perform-options']").forEach((button) => {
      button.addEventListener("click", () => {
        options.setModalTriggerKey(button.dataset.focusKey ?? null);
        options.updateSettings({ showPerformPanel: true }, "Sound opened");
      });
      for (const [action, setting, label] of [
        ["effects", "showEffectsPanel", "Effects"],
        ["equalizer", "showEqualizerPanel", "Equalizer"],
      ] as const) {
        shell.querySelectorAll<HTMLButtonElement>(`button[data-action='${action}']`).forEach((button) => {
          button.addEventListener("click", () => {
            options.setModalTriggerKey(button.dataset.focusKey ?? null);
            options.updateSettings({ [setting]: true }, `${label} opened`);
          });
        });
      }
    });
    shell.querySelector<HTMLSelectElement>("select[data-action='family']")?.addEventListener("change", (event) => {
      options.graphSelection.selectFamily(Number((event.currentTarget as HTMLSelectElement).value));
    });
    shell.querySelectorAll<HTMLButtonElement>("button[data-chord-index]").forEach((button) => {
      button.addEventListener("click", () => options.selectChord(Number(button.dataset.chordIndex), true));
    });
    shell.querySelectorAll<HTMLButtonElement>("button[data-node-id]").forEach((button) => {
      button.addEventListener("click", () => {
        const nodeId = Number(button.dataset.nodeId);
        options.graphSelection.selectNode(nodeId, false, true);
        const canvas = options.root.querySelector<HTMLCanvasElement>(".webgl-stage");
        if (canvas) options.revealNode(canvas, nodeId);
      });
    });

    shell.querySelector<HTMLButtonElement>("button[data-action='recenter']")?.addEventListener("click", options.centerGraph);
    shell.querySelector<HTMLButtonElement>("button[data-action='full-view']")?.addEventListener("click", () => {
      const { graphFullView, graphLoopOnly } = options.store.getState();
      options.store.setState({
        graphFullView: !graphLoopOnly,
        graphLoopOnly: graphFullView && !graphLoopOnly,
      });
      options.centerGraph();
    });
    shell.querySelector<HTMLButtonElement>("button[data-action='saved-loops']")?.addEventListener("click", () => {
      options.savedLoopController.open("saved");
    });
    shell.querySelectorAll<HTMLButtonElement>("button[data-action='perform']").forEach((button) => {
      button.addEventListener("click", options.playback.toggle);
    });
  }

  return { bind };
}
