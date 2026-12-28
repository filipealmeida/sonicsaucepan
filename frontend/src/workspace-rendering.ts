import type { AppState } from "./app-state";
import { CENTRAL_TONES } from "./chord-catalog";
import { effectiveNodeChordLabel } from "./chord-playback";
import { getSelectedChordFamily, selectedGraphNode, visibleFamilyIndices } from "./catalog-selection";
import { styleAvailabilityMessage } from "./chord-catalog";
import { escapeAttr, escapeHtml } from "./html";
import { graphHeadIds, graphSequence, progressionGroups } from "./loop-graph";
import { TIME_SIGNATURES } from "./setting-options";
import { BEATS_PER_CHORD_OPTIONS, bpcLabel } from "./settings-logic";
import { buildVoicingControl } from "./voicing-controls";

type WorkspaceView = {
  auditionNotes: string[];
  midiBackendActive: boolean;
  platformStatuses: string[];
  storageMarkup: string;
  loopModeEdit: boolean;
  tonePopoverOpen: boolean;
  graphKeyboardOpen: boolean;
  graphHelpOpen: boolean;
  progressionOpen: boolean;
  chordNotesOpen: boolean;
  performPlaying: boolean;
  performTracks: Record<number, { cursorNodeId: number | null }>;
  canUndo: boolean;
  canRedo: boolean;
  voicingOpen: boolean;
  panels: { debug: string; settings: string; appMenu: string; perform: string; nodeTiming: string; savedLoops: string };
};

function rhythmSlider(label: string, setting: string, max: number, value: number, help: string): string {
  return `<div class="rhythm-control">
    <label class="rhythm-control-heading"><span>${label}</span><span class="rhythm-value"><input type="number" min="0" max="${max}" value="${value}" data-tone-setting="${setting}" aria-label="${label}" /><span aria-hidden="true">%</span></span></label>
    <input type="range" min="0" max="${max}" value="${value}" data-tone-setting="${setting}-slider" data-tone-range="${setting}" aria-label="${label} slider" />
    <p class="rhythm-help">${help}</p>
  </div>`;
}

function graphIcon(icon: "fit" | "expand" | "maximize" | "collapse" | "sound" | "voicing" | "filters" | "effects" | "equalizer" | "help" | "add" | "remove" | "undo" | "redo" | "edit" | "audition" | "play" | "pause"): string {
  const paths = {
    edit: '<path d="M4 20h4l11-11-4-4L4 16v4zM13 7l4 4"/>',
    audition: '<path d="M9 18V5l10-2v13M9 8l10-2"/><ellipse cx="6.5" cy="18.5" rx="2.5" ry="1.5"/><ellipse cx="16.5" cy="16.5" rx="2.5" ry="1.5"/>',
    play: '<path d="m8 5 11 7-11 7z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="3"/>',
    expand: '<path d="M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6"/>',
    maximize: '<path d="M9 4H4v5M4 4l5 5M15 4h5v5M20 4l-5 5M20 15v5h-5M20 20l-5-5M9 20H4v-5M4 20l5-5"/>',
    collapse: '<path d="M14 4v6h6M20 4l-6 6M10 20v-6H4M4 20l6-6"/>',
    sound: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    voicing: '<path d="M4 5h16v14H4zM8 5v8M12 5v8M16 5v8M7 13h10"/>',
    filters: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
    effects: '<path d="M4 12h3l2-6 4 12 2-6h5"/><path d="M18 5v4M16 7h4"/>',
    equalizer: '<path d="M5 4v16M12 4v16M19 4v16"/><path d="M3 9h4M10 15h4M17 7h4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1.2-1.5 2.5M12 17h.01"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    remove: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    undo: '<path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6"/>',
    redo: '<path d="m15 7 5 5-5 5M20 12H10a6 6 0 0 0-6 6"/>',
  };
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon]}</svg>`;
}

export function buildWorkspaceMarkup(state: AppState, view: WorkspaceView): string {
  const { auditionNotes, midiBackendActive, platformStatuses, storageMarkup, loopModeEdit, tonePopoverOpen, graphKeyboardOpen, progressionOpen, chordNotesOpen, performPlaying, performTracks, canUndo, canRedo, panels } = view;
  const family = getSelectedChordFamily(state);
  const selectedNode = selectedGraphNode(state);
  const sequence = graphSequence(state.graph);
  const groups = progressionGroups(state.graph);
  const selectedLabel = selectedNode ? effectiveNodeChordLabel(state, selectedNode) : "chord";
  const durationOverrides = Object.values(state.graph.nodes).filter((node) => node.beatsPerChordOverride != null).length;
  const selectedPosition = groups.reduce<{ loop: number; step: number } | null>((position, group, loopIndex) => {
    const stepIndex = group.findIndex((chord) => chord.id === state.graph.selectedNodeId);
    return stepIndex < 0 ? position : { loop: loopIndex + 1, step: stepIndex + 1 };
  }, null);
  const isAdding = state.chordPickerMode === "add-layer";
  const firstChordName = family.chords[0]?.full_name ?? "chord";
  const styleMessage = styleAvailabilityMessage(state.catalog, state.activeStyleId);
  const progressionName = state.savedLoopDraft.trim() || "untitled_loop";
  const status = escapeHtml(state.status);

  const initialIds = new Set(graphHeadIds(state.graph));
  const midiPort = state.settings.midiPorts.find((port) => port.id === state.settings.midiPortId);
  const midiReady = state.settings.midiEnabled && midiBackendActive && !!midiPort;
  const midiLabel = midiReady ? midiPort.name : state.settings.midiEnabled ? "Reconnect MIDI" : "Connect MIDI";
  const viewActionLabel = state.graphLoopOnly ? "Exit full view" : state.graphFullView ? "Loop only view" : "Full view";
  const platformStatusMarkup = `<p class="platform-status" data-platform-status role="status" ${platformStatuses.some(Boolean) ? "" : "hidden"}>${escapeHtml(platformStatuses.filter(Boolean).join(" "))}</p>`;

  return `
    <div class="stage-shell ${state.graphFullView ? "graph-full-view" : ""} ${state.graphLoopOnly ? "graph-loop-only" : ""} ${state.expandedNodeId !== null ? "picker-expanded" : ""} ${view.graphHelpOpen ? "show-graph-help" : ""} ${state.settings.showContextHelp ? "show-context-help" : ""}">
      <header class="app-header">
        <div class="brand"><button class="brand-mark app-menu-trigger" data-action="app-menu" data-focus-key="app-menu" type="button" aria-label="Open app menu" aria-haspopup="dialog" aria-expanded="${state.settings.showAppMenuPanel}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><div><span class="brand-name">sonic saucepan</span><span class="brand-subtitle">your little loop lab</span></div></div>
        <div class="header-actions">
          <button class="header-button midi-button ${midiReady ? "connected" : ""}" data-action="settings" data-focus-key="midi" type="button" aria-label="${escapeAttr(midiLabel)}" title="${escapeAttr(midiLabel)}"><span class="midi-dot"></span><span class="midi-label-full">${escapeHtml(midiLabel)}</span><span class="midi-label-short" aria-hidden="true">MIDI</span></button>
          <button class="header-button" data-action="saved-loops" data-focus-key="saved" type="button">Loops</button>
        </div>
        ${state.graphLoopOnly ? "" : storageMarkup + platformStatusMarkup}
      </header>
      <main class="workspace">
        <section class="graph-panel" aria-label="Chord graph">
          <div class="graph-heading">
            <div><span class="eyebrow">YOUR LOOP</span><h1>${escapeHtml(progressionName.replaceAll("_", " "))}</h1></div>
            <div class="key-popover-anchor">
              <button class="key-pill" data-action="tone-popover" data-focus-key="key" type="button" aria-label="Change key and tempo, currently ${escapeAttr(state.settings.centralTone)}, ${state.settings.bpm} BPM; rhythm and metronome settings" aria-haspopup="dialog" aria-expanded="${tonePopoverOpen}"><strong>${escapeHtml(state.settings.centralTone)}</strong><span data-key-tempo-bpm>${state.settings.bpm} BPM</span><span class="key-pill-arrow" aria-hidden="true"></span></button>
              ${tonePopoverOpen ? `
                <section class="tone-popover" role="dialog" aria-label="Key and tempo" tabindex="-1">
                  <header class="settings-header tone-popover-heading"><h2>Key &amp; tempo</h2><button class="settings-close" type="button" data-tone-action="close" aria-label="Close key and tempo">×</button></header>
                  <p class="panel-intro context-help">Changing the central tone transposes the progression. Custom notes transpose only when enabled in chord details.</p>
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
                    <summary data-focus-key="rhythm-summary">Rhythm / timing · ${state.settings.timeSignature} · ${escapeHtml(bpcLabel(state.settings.beatsPerChord))} per chord · metronome ${state.settings.metronomeEnabled ? "on" : "off"}</summary>
                    <div class="rhythm-grid">
                      <label><span>Time signature</span><select data-tone-setting="time-signature" aria-label="Time signature">${TIME_SIGNATURES.map((v) => `<option value="${v}" ${v === state.settings.timeSignature ? "selected" : ""}>${v}</option>`).join("")}</select></label>
                      <label><span>Beats per chord (default)</span><select data-tone-setting="beats-per-chord" aria-label="Beats per chord">${BEATS_PER_CHORD_OPTIONS.map((v) => `<option value="${v}" ${v === state.settings.beatsPerChord ? "selected" : ""}>${bpcLabel(v)}</option>`).join("")}</select></label>
                      <div class="rhythm-help-block">
                        <p class="rhythm-help">Time signature sets the bar and drum accents; chord duration is measured in quarter-note beats.</p>
                        <p class="rhythm-help rhythm-status">${durationOverrides} chord${durationOverrides === 1 ? " has" : "s have"} a duration override.${selectedNode ? ` Selected ${escapeHtml(selectedLabel)}: ${selectedNode.beatsPerChordOverride == null ? "uses the default" : `${escapeHtml(bpcLabel(selectedNode.beatsPerChordOverride))} override`}.` : ""}</p>
                        ${selectedNode ? '<button type="button" class="rhythm-link" data-tone-action="chord-details">Edit selected chord duration</button>' : ""}
                      </div>
                      <div class="rhythm-help-block">
                        <button type="button" class="rhythm-link" data-tone-action="metronome" aria-pressed="${state.settings.metronomeEnabled}">Metronome ${state.settings.metronomeEnabled ? "on" : "off"}</button>
                      </div>
                      <label><span>Metronome beat spacing</span><select data-tone-setting="metronome-beat" aria-label="Metronome beat spacing"><option value="quarter" ${state.settings.metronomeBeat === "quarter" ? "selected" : ""}>Quarter notes</option><option value="eighth" ${state.settings.metronomeBeat === "eighth" ? "selected" : ""}>Eighth notes</option></select></label>
                      <div class="rhythm-help-block">
                        <p class="rhythm-help">Spacing controls clicks or hi-hats, not the time signature. BPM counts quarter notes.</p>
                        <button type="button" class="rhythm-link" data-tone-action="sound">Metronome sound in Sound settings</button>
                      </div>
                      ${rhythmSlider("Swing", "swing", 75, state.settings.swing, "Alternates longer and shorter beats across all loops, bass and drums, including sub-beat chords.")}
                      ${rhythmSlider("Humanize", "humanize", 100, state.settings.humanizeAmount, "Adds small timing and pitch variations to local chord and bass audio.")}
                      ${rhythmSlider("Accent strength", "accent", 150, state.settings.accentStrength, "Changes the volume contrast between beats within a chord.")}
                      ${rhythmSlider("Layer width", "layer-width", 100, state.settings.layerWidth, "Adjusts detuning between local chord synth layers.")}
                      <p class="rhythm-help rhythm-help-block">Changes apply as playback schedules the next beat or note.</p>
                    </div>
                  </details>
                </section>
              ` : ""}
            </div>
          </div>
          ${styleMessage ? `<div class="style-warning"><span role="status">${escapeHtml(styleMessage)}</span><button type="button" data-action="recover-style" data-focus-key="style-recovery" aria-haspopup="dialog">Choose chord style</button></div>` : ""}
          ${state.graphLoopOnly ? `<div class="graph-notices">${storageMarkup}${platformStatusMarkup}</div>` : ""}
          <div class="graph-canvas-wrap">
            <canvas class="webgl-stage" aria-label="Chord graph. Open Keyboard controls for accessible chords and commands."></canvas>
            <div class="overlay" aria-hidden="true"></div>
            ${sequence.length === 0 ? `<div class="canvas-empty-state"><span>${loopModeEdit ? "Start your loop" : "No chords to play"}</span><button class="canvas-empty-add" data-action="start-loop" data-focus-key="empty-add" type="button" ${loopModeEdit && !styleMessage ? "" : 'disabled'}>+ Add ${escapeHtml(firstChordName)}</button>${!loopModeEdit ? "<small>Switch to Edit mode or use the progression editor to add chords</small>" : styleMessage ? "<small>Choose an available chord style to start.</small>" : state.graphFullView ? "" : "<small>Or choose another chord in the progression</small>"}</div>` : !loopModeEdit && selectedNode ? `<div class="canvas-hint audition-hint" role="status"><strong>Selected · ${escapeHtml(selectedLabel)}</strong><span>Notes: ${auditionNotes.length ? escapeHtml(auditionNotes.join(" – ")) : "unavailable"}</span><small>${status}</small></div>` : `<div class="canvas-hint" ${view.graphHelpOpen || state.expandedNodeId !== null ? "" : "hidden"}>${state.expandedNodeId !== null ? "Choose a group, then a chord <span>·</span> Tap chord to close" : "Tap the selected chord to change it"}</div>`}
            <details class="graph-keyboard" ${graphKeyboardOpen ? "open" : ""}>
              <summary data-focus-key="graph-keyboard">Keyboard controls</summary>
              <div class="graph-keyboard-content">
                <p>While focus is in Keyboard controls: [ / ] selects the previous / next chord; arrows pan; F fits the loop; + or = zooms in, − or _ zooms out.</p>
                <p>In Edit mode: C copies; Delete or Backspace removes; Shift + arrows moves the selected chord; O opens or closes the picker; D opens chord details; Escape closes the picker. Choose a chord, then a group and chord in the picker.</p>
                <p>In Play chords mode, choose a chord to hear it and see its notes. Outside controls and dialogs, Space starts or pauses the loop; Escape exits full view. Escape also closes open panels.</p>
                <p>For live filters, hold Space or Enter on a pad and use arrow keys on its sliders. Voicing controls also use arrow keys.</p>
                <div class="graph-keyboard-nodes" role="group" aria-label="Graph chords">
                  ${groups.map((group, groupIndex) => group.map((node, index) => {
                    const playing = Object.values(performTracks).some((track) => track.cursorNodeId === node.id);
                    const selected = node.id === state.graph.selectedNodeId;
                    const name = `Loop ${groupIndex + 1}, step ${index + 1}, ${effectiveNodeChordLabel(state, node)}${initialIds.has(node.id) ? ", loop start" : ""}${selected ? ", selected" : ""}${node.muted ? ", muted" : ""}`;
                    return `<button type="button" data-graph-node="${node.id}" data-focus-key="graph-node-${node.id}" data-node-name="${escapeAttr(name)}" aria-label="${escapeAttr(name + (playing ? ", playing" : ""))}" aria-pressed="${selected}" ${selected ? 'aria-current="step"' : ""}>${escapeHtml(effectiveNodeChordLabel(state, node))}${initialIds.has(node.id) ? " ↻" : ""}</button>`;
                  }).join("")).join("") || "<span>No chords yet.</span>"}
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
          </div>
          <div class="graph-controls">
            <div id="graph-help" ${view.graphHelpOpen ? "" : "hidden"}>
              <p class="graph-control-help">${loopModeEdit ? "Play chords lets you play over the loop. + copies the selected chord." : "Play chords mode · Tap a chord to hear it over the loop."}</p>
              <p class="graph-extra-help">Drag empty canvas to pan, pinch or scroll to zoom; Fit shows the whole loop. View cycles between graph and editor layouts.</p>
            </div>
            <div class="canvas-tools" role="group" aria-label="Graph view controls">
              <button class="loop-mode-toggle ${loopModeEdit ? "edit" : "audition"}" data-action="loop-mode" data-focus-key="loop-mode" type="button" aria-label="${loopModeEdit ? "Edit mode; switch to Play chords" : "Play chords mode; switch to Edit"}" title="${loopModeEdit ? "Edit mode; switch to Play chords" : "Play chords mode; switch to Edit"}">${graphIcon(loopModeEdit ? "edit" : "audition")}</button>
              <button data-action="recenter" data-focus-key="recenter" type="button" aria-label="Fit loop" title="Fit loop">${graphIcon("fit")}</button>
              <button data-action="full-view" data-focus-key="full-view" type="button" aria-label="${viewActionLabel}" title="${viewActionLabel}">${graphIcon(state.graphLoopOnly ? "collapse" : state.graphFullView ? "maximize" : "expand")}</button>
              <button data-action="undo" data-focus-key="graph-undo" type="button" aria-label="Undo graph edit" title="Undo graph edit" ${!loopModeEdit || !canUndo ? "disabled" : ""}>${graphIcon("undo")}</button>
              <button data-action="redo" data-focus-key="graph-redo" type="button" aria-label="Redo graph edit" title="Redo graph edit" ${!loopModeEdit || !canRedo ? "disabled" : ""}>${graphIcon("redo")}</button>
              <button data-voicing-toggle data-focus-key="graph-voicing" type="button" aria-label="Voicing" title="Voicing" aria-haspopup="dialog" aria-expanded="${view.voicingOpen}" aria-controls="voicing-panel">${graphIcon("voicing")}</button>
              <button data-filters-toggle data-focus-key="graph-filters" type="button" aria-label="Filters" title="Filters" aria-haspopup="dialog" aria-expanded="false" aria-controls="performance-filters">${graphIcon("filters")}<span class="filter-count" hidden></span></button>
              <button data-action="effects" data-focus-key="graph-effects" type="button" aria-label="Effects" title="Effects" aria-haspopup="dialog">${graphIcon("effects")}</button>
              <button data-action="equalizer" data-focus-key="graph-equalizer" type="button" aria-label="Equalizer" title="Equalizer" aria-haspopup="dialog">${graphIcon("equalizer")}</button>
              <button data-action="perform-options" data-focus-key="graph-sound" type="button" aria-label="Sound" title="Sound" aria-haspopup="dialog">${graphIcon("sound")}</button>
              <button class="${performPlaying ? "playing" : "paused"}" data-action="perform" data-focus-key="graph-play" type="button" aria-label="${performPlaying ? "Pause playback from Your Loop controls" : "Start loop from Your Loop controls"}" title="${performPlaying ? "Pause loop" : "Play loop"}" ${sequence.length === 0 ? "disabled" : ""}>${graphIcon(performPlaying ? "pause" : "play")}</button>
              <button data-action="${sequence.length === 0 ? "start-loop" : "add"}" data-focus-key="graph-add" type="button" aria-label="${sequence.length === 0 ? `Add ${escapeAttr(firstChordName)}` : `Copy ${escapeAttr(selectedLabel)} after itself`}" title="${!loopModeEdit ? "Switch to Edit mode to add chords" : sequence.length === 0 ? `Add ${escapeAttr(firstChordName)}` : `Copy ${escapeAttr(selectedLabel)} after itself`}" ${loopModeEdit && (sequence.length > 0 || !styleMessage) ? "" : "disabled"}>${graphIcon("add")}</button>
              <button data-action="remove" data-focus-key="graph-remove" type="button" aria-label="Remove selected chord" title="${loopModeEdit ? "Remove selected chord" : "Switch to Edit mode to remove chords"}" ${sequence.length === 0 || !loopModeEdit ? "disabled" : ""}>${graphIcon("remove")}</button>
              <button data-graph-help-toggle data-focus-key="graph-help" type="button" aria-label="Show graph help" title="Show graph help" aria-pressed="${view.graphHelpOpen}" aria-controls="graph-help">${graphIcon("help")}</button>
            </div>
          </div>
        </section>
        <section class="composer-panel" aria-label="Loop editor">
          <div class="collapsible-heading">
            <button class="section-toggle" data-panel-toggle="progression" data-focus-key="toggle-progression" type="button" aria-expanded="${progressionOpen}" aria-controls="progression-content"><span><span class="eyebrow">THE PROGRESSION · ${sequence.length} CHORD${sequence.length === 1 ? "" : "S"}</span><small>${selectedNode ? `${selectedPosition ? `Loop ${selectedPosition.loop} · step ${selectedPosition.step} selected · ` : ""}${escapeHtml(selectedLabel)}` : "Empty workspace"}</small></span><span aria-hidden="true">${progressionOpen ? "−" : "+"}</span></button>
          </div>
          <div id="progression-content" class="progression-content" ${progressionOpen ? "" : "hidden"}>
          <div class="progression-groups">
          ${groups.map((group, groupIndex) => `<div class="progression-group"><span class="loop-group-label">Loop ${groupIndex + 1}${groups.length > 1 ? " · plays simultaneously with other loops" : ""}</span><div class="steps-scroll" aria-label="Loop ${groupIndex + 1} chord steps">
            ${group.map((node, index) => {
              const selected = node.id === state.graph.selectedNodeId;
              const playing = Object.values(performTracks).some((track) => track.cursorNodeId === node.id);
              const chordLabel = effectiveNodeChordLabel(state, node);
              return `<button class="step-chip ${selected ? "selected" : ""} ${playing ? "is-playing" : ""}" data-node-id="${node.id}" data-focus-key="node-${node.id}" aria-label="Loop ${groupIndex + 1}, step ${index + 1}, ${escapeAttr(chordLabel)}${initialIds.has(node.id) ? ", loop start" : ""}${selected ? ", selected" : ""}${playing ? ", playing" : ""}" aria-pressed="${selected}" ${selected ? 'aria-current="step"' : ""} type="button"><span class="step-number">${initialIds.has(node.id) ? "↻ " : ""}${index + 1}</span><span class="playing-indicator" role="img" aria-label="Playing"></span><strong>${escapeHtml(chordLabel)}</strong>${node.muted ? '<span class="step-muted">muted</span>' : ""}</button>`;
            }).join("")}
            <button class="step-add" type="button" data-add-after-node="${group[group.length - 1].id}" aria-label="Add chord to loop ${groupIndex + 1}" title="Add chord to loop ${groupIndex + 1} by copying the last chord"><span aria-hidden="true">+</span></button>
          </div></div>`).join("")}
          ${groups.length > 1 ? '<p class="panel-intro parallel-loop-note">Parallel loops play simultaneously. Each row is a separate loop with its own start and step sequence.</p>' : ""}
          </div>
          <div class="picker-heading">
            <div class="picker-choice-row"><span>${isAdding ? "First chord of new loop" : !selectedNode ? "Choose your first chord" : `Replace ${escapeHtml(selectedLabel)} with`}</span>${isAdding ? '<button class="picker-cancel" data-action="cancel-add" data-focus-key="cancel-add" type="button">Cancel</button>' : ""}<label class="family-picker"><span class="sr-only">Chord group</span><select data-action="family" data-focus-key="family" aria-describedby="group-description" ${styleMessage ? "disabled" : ""}>${visibleFamilyIndices(state).map((index) => `<option value="${index}" ${index === state.selectedFamilyIndex ? "selected" : ""}>${escapeHtml(state.catalog.families[index].name)}</option>`).join("")}</select></label></div>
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
            <div id="chord-notes-content" ${chordNotesOpen ? "" : "hidden"}><p class="diagram-message">${loopModeEdit ? "While playing, this follows the playing chord in the selected chord's loop. Other loops play independently." : "Showing the selected chord. Loops play independently."}</p><div data-chord-notes-body></div></div>
          </section>
        </section>
      </main>
      ${panels.debug}
      <div class="settings-modal voicing-modal ${view.voicingOpen ? "open" : ""}" aria-hidden="${!view.voicingOpen}">
      <button class="settings-backdrop" type="button" data-voicing-close aria-label="Close voicing"></button>
      <section id="voicing-panel" class="settings-panel voicing-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Voicing">
        <header class="settings-header"><h2>Voicing</h2><button class="settings-close" type="button" data-voicing-close data-focus-key="voicing-close" aria-label="Close voicing">×</button></header>
        <p class="context-help">Global playback settings for every loop; Chord notes diagrams and suggested shapes do not change these settings.</p>
        <p class="context-help">Starting note is a lowest-note target, not an exact inversion. Octave shifts may be constrained by MIDI limits.</p>
        <p class="context-help">Changes apply to the next unscheduled chord boundary or bass pattern note in each loop. Sounding and already scheduled notes do not change; arpeggios are scheduled at the chord boundary.</p>
        <div class="voicing-controls">${buildVoicingControl("chord", state.settings)}${buildVoicingControl("bass", state.settings)}</div>
      </section>
      </div>
      <footer class="transport" aria-label="Playback controls">
        <button class="transport-play perform ${performPlaying ? "playing" : "paused"}" data-action="perform" data-focus-key="play" type="button" aria-label="${performPlaying ? "Pause loop" : "Play loop"}" title="${performPlaying ? "Pause loop" : "Play loop"}" ${sequence.length === 0 ? "disabled" : ""}><span aria-hidden="true">${performPlaying ? "Ⅱ" : "▶"}</span></button>
        <div class="transport-copy"><strong role="status">${!loopModeEdit ? "Play chords mode" : performPlaying ? "Playing loop" : sequence.length === 0 ? "Add a chord to play" : "Ready to play"}</strong><span>${loopModeEdit ? `${state.settings.bpm} BPM · ${state.settings.timeSignature} time` : performPlaying ? "Tap a chord to play over the loop" : "Tap a chord to audition · Play the loop anytime"}</span></div>
        <button class="sound-button voicing-button" data-voicing-toggle data-focus-key="voicing" type="button" aria-label="Voicing" title="Voicing" aria-haspopup="dialog" aria-expanded="${view.voicingOpen}" aria-controls="voicing-panel">${graphIcon("voicing")}</button>
        <button class="sound-button" data-filters-toggle data-focus-key="filters" type="button" aria-label="Filters" title="Filters" aria-haspopup="dialog" aria-expanded="false" aria-controls="performance-filters">${graphIcon("filters")}<span class="filter-count" hidden></span></button>
        <button class="sound-button" data-action="effects" data-focus-key="effects" type="button" aria-label="Effects" title="Effects" aria-haspopup="dialog">${graphIcon("effects")}</button>
        <button class="sound-button" data-action="equalizer" data-focus-key="equalizer" type="button" aria-label="Equalizer" title="Equalizer" aria-haspopup="dialog">${graphIcon("equalizer")}</button>
        <button class="sound-button" data-action="perform-options" data-focus-key="sound" type="button" aria-label="Sound" title="Sound" aria-haspopup="dialog">${graphIcon("sound")}</button>
      </footer>
      ${panels.settings}
      ${panels.appMenu}
      ${panels.perform}
      ${panels.nodeTiming}
      ${panels.savedLoops}
    </div>
  `;
}
