import type { AppState, GraphNode } from "./app-state";
import { parseNodeCustomChord } from "./chord-playback";
import { escapeAttr, escapeHtml } from "./html";
import { BASS_PRESET_LABELS } from "./setting-options";
import { bpcLabel, effectiveBassPresetForNode, effectiveBeatsPerChordForNode, effectiveWaveformForNode } from "./settings-logic";
import { soundSummaries } from "./sound-summary";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function patchToneSlider(root: HTMLElement, state: AppState, loopModeEdit: boolean, canUndo: boolean, canRedo: boolean): void {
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
  if (keyButton) keyButton.setAttribute("aria-label", `Change key and tempo, currently ${state.settings.centralTone}, ${state.settings.bpm} BPM; rhythm and metronome settings`);
  const keyBpm = root.querySelector<HTMLElement>("[data-key-tempo-bpm]");
  if (keyBpm) keyBpm.textContent = `${state.settings.bpm} BPM`;
  const transportTempo = root.querySelector<HTMLElement>(".transport-copy span");
  if (transportTempo && loopModeEdit) transportTempo.textContent = `${state.settings.bpm} BPM · ${state.settings.timeSignature} time`;
  const undo = root.querySelector<HTMLButtonElement>("[data-action='undo']");
  if (undo) undo.disabled = !loopModeEdit || !canUndo;
  const redo = root.querySelector<HTMLButtonElement>("[data-action='redo']");
  if (redo) redo.disabled = !loopModeEdit || !canRedo;
}

export function patchOpenModal(
  root: HTMLElement,
  state: AppState,
  draftValue: (state: AppState, node: GraphNode) => string,
  restoreSavedLoopNameFocus: boolean,
  savedLoopNameCursor: number,
): boolean {
  if (state.settings.showPanel) {
    const connectionStatus = root.querySelector<HTMLElement>("[data-midi-connection-status]");
    if (connectionStatus) {
      if (connectionStatus.textContent !== state.midiConnection.message) {
        connectionStatus.textContent = state.midiConnection.message;
      }
      connectionStatus.dataset.midiStatus = state.midiConnection.status;
    }
    const refreshButton = root.querySelector<HTMLButtonElement>("button[data-midi-action='refresh']");
    if (refreshButton) {
      refreshButton.textContent = state.midiConnection.status === "connected" ? "Refresh outputs" : "Connect / refresh outputs";
      refreshButton.disabled = state.midiConnection.status === "permission-pending";
    }
    const selectedPort = state.settings.midiPorts.find((port) => port.id === state.settings.midiPortId);
    const selectedOutput = root.querySelector<HTMLElement>("[data-midi-selected-output]");
    if (selectedOutput) {
      selectedOutput.textContent = `Selected output: ${selectedPort?.name ?? (state.settings.midiPortId ? `${state.settings.midiPortId} (not currently available)` : "None")}`;
    }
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
      "perform-midi-channel",
      "drums-midi-channel",
      "bass-midi-channel",
    ]) {
      const midiChannel = root.querySelector<HTMLSelectElement>(`select[data-setting='${selector}']`);
      if (midiChannel) midiChannel.disabled = !state.settings.midiEnabled;
    }
  }
  // Patch dynamic label text inside the open modal without rebuilding its DOM.
  const s = state.settings;
  root.querySelector(".stage-shell")?.classList.toggle("show-context-help", s.showContextHelp);
  if (s.showPerformPanel || s.showEffectsPanel) {
    for (const [key, value] of Object.entries(soundSummaries(s))) {
      const element = root.querySelector<HTMLElement>(`[data-sound-summary='${key}']`);
      if (element) element.textContent = value;
    }
  }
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
      const durationSource = root.querySelector<HTMLElement>("[data-node-timing-duration-source]");
      if (durationSource) {
        durationSource.textContent = `${activeNode.beatsPerChordOverride == null ? "Inherits global duration" : "Chord override"} · effective duration`;
      }
      const effectiveWaveform = root.querySelector<HTMLElement>("[data-node-timing-effective-waveform]");
      if (effectiveWaveform) {
        effectiveWaveform.textContent = effectiveWaveformForNode(state, activeNode);
      }
      const waveformSource = root.querySelector<HTMLElement>("[data-node-timing-waveform-source]");
      if (waveformSource) {
        waveformSource.textContent = `${activeNode.waveformOverride == null ? "Inherits global waveform" : "Chord override"} · effective waveform`;
      }
      const effectiveEffects = root.querySelector<HTMLElement>("[data-node-timing-effective-effects]");
      if (effectiveEffects) {
        effectiveEffects.textContent = activeNode.effectsOverride == null
          ? `Global rack · Chorus ${state.settings.effectRack.chorusEnabled ? "on" : "off"} · Delay ${state.settings.effectRack.delayEnabled ? "on" : "off"}`
          : activeNode.effectsOverride === "none"
            ? "No effects"
            : `${activeNode.effectsOverride[0].toUpperCase() + activeNode.effectsOverride.slice(1)} only (replaces global rack)`;
      }
      const effectsSource = root.querySelector<HTMLElement>("[data-node-timing-effects-source]");
      if (effectsSource) {
        effectsSource.textContent = `${activeNode.effectsOverride == null ? "Inherits global rack" : "Chord override · replaces global rack"} · effective effects`;
      }
      const effectiveBass = root.querySelector<HTMLElement>("[data-node-timing-effective-bass]");
      if (effectiveBass) {
        effectiveBass.textContent = BASS_PRESET_LABELS[effectiveBassPresetForNode(state, activeNode)];
      }
      const bassSource = root.querySelector<HTMLElement>("[data-node-timing-bass-source]");
      if (bassSource) {
        bassSource.textContent = `${activeNode.bassPresetOverride == null ? "Inherits global bass pattern" : "Chord override"} · effective bass`;
      }
      const customEnabled = activeNode.customChordEnabled === true;
      const customInputValue = draftValue(state, activeNode);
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

    }
  }
  return restoreSavedLoopNameFocus;
}
