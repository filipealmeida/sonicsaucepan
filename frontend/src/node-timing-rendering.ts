import type { AppState, GraphNode } from "./app-state";
import { effectiveNodeChordLabel, parseNodeCustomChord } from "./chord-playback";
import { escapeAttr, escapeHtml } from "./html";
import { graphHeadIds, graphSequence, progressionGroups } from "./loop-graph";
import { BASS_PRESET_LABELS, BASS_PRESET_OPTIONS, EFFECT_OPTIONS, WAVEFORMS } from "./setting-options";
import { BEATS_PER_CHORD_OPTIONS, bpcLabel, normalizeBeatsPerChord, effectiveBeatsPerChordForNode, effectiveWaveformForNode, effectiveEffectsForNode, effectiveBassPresetForNode } from "./settings-logic";

export function buildNodeTimingPanel(state: AppState, storageMarkup: string, nodeTimingDraftInputValue: (state: AppState, node: GraphNode) => string): string {
  const settings = state.settings;
  const sequence = graphSequence(state.graph);
  const initialIds = graphHeadIds(state.graph);
  const groups = progressionGroups(state.graph);
  const activeNodeId = state.nodeTimingModalNodeId ?? state.graph.selectedNodeId;
  const activeNode = state.graph.nodes[activeNodeId] ?? null;
  const activeLoopIndex = groups.findIndex((group) => group.some((node) => node.id === activeNodeId));
  const activeStepIndex = activeLoopIndex < 0
    ? -1
    : groups[activeLoopIndex].findIndex((node) => node.id === activeNodeId);
  const activeLocation = activeLoopIndex < 0 ? "Loop and step unavailable" : `Loop ${activeLoopIndex + 1} · step ${activeStepIndex + 1}`;
  const nodeOptions = groups
    .flatMap((group, loopIndex) => group.map((node, stepIndex) => {
      const label = `Loop ${loopIndex + 1} · step ${stepIndex + 1} · ${effectiveNodeChordLabel(state, node)}${initialIds.includes(node.id) ? " · loop start" : ""}`;
      return `<option value="${node.id}" ${node.id === activeNodeId ? "selected" : ""}>${escapeHtml(label)}</option>`;
    }))
    .join("");
  const overrideOptions = BEATS_PER_CHORD_OPTIONS
    .map((value) => `<option value="${value}" ${activeNode?.beatsPerChordOverride === value ? "selected" : ""}>${escapeHtml(bpcLabel(value))}</option>`)
    .join("");
  const effective = activeNode
    ? bpcLabel(effectiveBeatsPerChordForNode(state, activeNode.id))
    : bpcLabel(normalizeBeatsPerChord(state.settings.beatsPerChord));
  const loopStarts = groups
    .map((group, index) => `Loop ${index + 1}: ${group[0] ? effectiveNodeChordLabel(state, group[0]) : "unavailable"}`)
    .join(" · ");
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
  const effectiveEffects = activeNode?.effectsOverride == null
    ? `Global rack · Chorus ${state.settings.effectRack.chorusEnabled ? "on" : "off"} · Delay ${state.settings.effectRack.delayEnabled ? "on" : "off"}`
    : `${effectiveEffectsForNode(state, activeNode)} only (replaces global rack)`;
  const effectiveBass = activeNode ? effectiveBassPresetForNode(state, activeNode) : state.settings.bassPreset;
  const durationSource = activeNode?.beatsPerChordOverride == null ? "Inherits global duration" : "Chord override";
  const waveformSource = activeNode?.waveformOverride == null ? "Inherits global waveform" : "Chord override";
  const effectsSource = activeNode?.effectsOverride == null ? "Inherits global rack" : "Chord override · replaces global rack";
  const bassSource = activeNode?.bassPresetOverride == null ? "Inherits global bass pattern" : "Chord override";
  const effectOverrideLabel = activeNode?.effectsOverride === "none"
    ? "No effects"
    : activeNode?.effectsOverride === "chorus"
      ? "Chorus only"
      : activeNode?.effectsOverride === "delay"
        ? "Delay only"
        : effectiveEffects;
  const effectiveBassLabel = BASS_PRESET_LABELS[effectiveBass];

  return `
    <div class="settings-modal node-timing-modal ${settings.showNodeTimingPanel ? "open" : ""}" aria-hidden="${settings.showNodeTimingPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-node-timing-action="close" aria-label="Close chord details"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Chord details">
        <header class="settings-header">
          <h2>Chord details</h2>
          <button class="settings-close" data-node-timing-action="close" aria-label="Close chord details">×</button>
        </header>
        <div class="settings-fields">
          ${storageMarkup}
          <label class="settings-field">
            <span>Chord</span>
            <select data-node-timing-setting="node-id">${nodeOptions}</select>
          </label>
          <div class="chord-detail-section">
            <h3>Timing</h3>
            <label class="settings-field">
              <span>Duration</span>
              <select data-node-timing-setting="beats-override">
                <option value="inherit" ${(activeNode?.beatsPerChordOverride ?? null) === null ? "selected" : ""}>Use global · ${escapeHtml(bpcLabel(state.settings.beatsPerChord))}</option>
                ${overrideOptions}
              </select>
            </label>
            <div class="settings-field inline node-timing-info">
              <span data-node-timing-duration-source>${durationSource} · effective duration</span>
              <strong data-node-timing-effective-duration>${escapeHtml(effective)}</strong>
            </div>
            <label class="settings-field inline">
              <span>Mute chord</span>
              <input type="checkbox" data-node-timing-setting="muted" ${muted ? "checked" : ""} />
            </label>
          </div>
          <div class="chord-detail-section">
            <h3>Sound overrides</h3>
            <label class="settings-field">
              <span>Waveform</span>
              <select data-node-timing-setting="waveform-override">
                <option value="inherit" ${activeNode?.waveformOverride == null ? "selected" : ""}>Use global · ${escapeHtml(state.settings.waveform)}</option>
                ${waveformOptions}
              </select>
            </label>
            <div class="settings-field inline node-timing-info">
              <span data-node-timing-waveform-source>${waveformSource} · effective waveform</span>
              <strong data-node-timing-effective-waveform>${escapeHtml(effectiveWaveform)}</strong>
            </div>
            <label class="settings-field">
              <span>Effects</span>
              <select data-node-timing-setting="effects-override">
                <option value="inherit" ${activeNode?.effectsOverride == null ? "selected" : ""}>Use global effects rack</option>
                ${effectsOptions}
              </select>
            </label>
            <div class="settings-field inline node-timing-info">
              <span data-node-timing-effects-source>${effectsSource} · effective effects</span>
              <strong data-node-timing-effective-effects>${escapeHtml(activeNode?.effectsOverride == null ? effectiveEffects : effectOverrideLabel)}</strong>
            </div>
            <p class="panel-intro context-help">A chord effects override replaces the entire global rack; it does not add an effect to the global rack. Choose “Use global effects rack” to inherit it again.</p>
            <label class="settings-field">
              <span>Bass pattern</span>
              <select data-node-timing-setting="bass-override">
                <option value="inherit" ${activeNode?.bassPresetOverride == null ? "selected" : ""}>Use global · ${escapeHtml(BASS_PRESET_LABELS[state.settings.bassPreset])}</option>
                ${bassOptions}
              </select>
            </label>
            <div class="settings-field inline node-timing-info">
              <span data-node-timing-bass-source>${bassSource} · effective bass</span>
              <strong data-node-timing-effective-bass>${escapeHtml(effectiveBassLabel)}</strong>
            </div>
          </div>
          <details class="advanced-chord" ${customEnabled ? "open" : ""}>
          <summary>Advanced · custom chord & loop start</summary>
          <div class="settings-fields">
          <div class="settings-field inline node-timing-info">
            <span>Selected position</span>
            <strong data-node-timing-position>${escapeHtml(activeLocation)}</strong>
          </div>
          <p class="panel-intro">Parallel loops play simultaneously. Each loop has its own start: ${escapeHtml(loopStarts || "none")}.</p>
          <button class="saved-loop-save-btn node-timing-head-btn" data-node-timing-action="make-head" type="button" ${isActiveNodeHead ? "disabled" : ""}>${isActiveNodeHead ? "Already this loop’s start" : "Start this loop here"}</button>
          <p class="panel-intro context-help">This changes the start of the selected chord’s loop only; other loops keep their starts.</p>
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
        </div>
      </section>
    </div>
  `;
}
