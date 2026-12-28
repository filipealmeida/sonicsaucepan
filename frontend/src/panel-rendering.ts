import type { AppState } from "./app-state";
import { styleAvailabilityMessage, type ChordStyle } from "./chord-catalog";
import { escapeAttr, escapeHtml } from "./html";
import { WAVEFORMS, BASS_PRESET_OPTIONS, BASS_PRESET_LABELS } from "./setting-options";
import { PERFORMANCE_FILTER_TYPES, type PerformanceFilter } from "./synth-audio";
import { soundSummaries } from "./sound-summary";

export const SAVED_LOOPS_PAGE_SIZE = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildDebugFooter(state: AppState, summary: string[], debugFooterDraft: string): string {
  if (!state.settings.debugFooterEnabled) {
    return "";
  }

  const summaryRows = summary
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

export function buildAppMenuPanel(state: AppState, styles: ChordStyle[]): string {
  const activeStyle = styles.find((style) => style.id === state.activeStyleId);
  const styleMessage = styleAvailabilityMessage(state.catalog, state.activeStyleId);
  return `
    <div class="settings-modal app-menu-modal ${state.settings.showAppMenuPanel ? "open" : ""}" aria-hidden="${state.settings.showAppMenuPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-app-menu-action="close" aria-label="Close app menu"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="App menu">
        <header class="settings-header"><h2>App menu</h2><button class="settings-close" data-app-menu-action="close" aria-label="Close app menu">×</button></header>
        <div class="settings-fields">
          <h3 class="app-menu-heading">Musical preferences</h3>
          <label class="settings-field">
            <span>Chord style</span>
            <select data-app-menu-setting="chord-style" data-focus-key="chord-style">
              ${!activeStyle ? `<option value="${escapeAttr(state.activeStyleId)}" selected>Unavailable: ${escapeHtml(state.activeStyleId)}</option>` : ""}
              ${styles.map((style) => `<option value="${escapeAttr(style.id)}" ${style.id === state.activeStyleId ? "selected" : ""}>${escapeHtml(style.name)}</option>`).join("")}
            </select>
          </label>
          <p class="panel-intro context-help">Chord style changes available choices, not existing progressions, instruments, or effects.</p>
          ${styleMessage ? `<p class="panel-intro" role="status">${escapeHtml(styleMessage)}</p>` : ""}
          <label class="settings-field inline"><span>Always Play Chords</span><input type="checkbox" data-app-menu-setting="always-play-chords" data-focus-key="always-play-chords" aria-describedby="always-play-help" ${state.settings.alwaysPlayChords ? "checked" : ""} /></label>
          <p class="panel-intro context-help" id="always-play-help">When on, choosing a chord in the picker previews it even while a loop is playing. When off, those previews are silent during playback; the loop still plays. When stopped, choosing a chord previews it either way.</p>
          <label class="settings-field inline"><span>Show help and hints</span><input type="checkbox" data-app-menu-setting="show-context-help" data-focus-key="show-context-help" ${state.settings.showContextHelp ? "checked" : ""} /></label>
          <details class="app-help"><summary>Help</summary>
            <h3>Graph</h3><p>Pan and zoom the canvas. In Edit mode, + copies the selected chord, Remove deletes it, and Fit shows the loop. Tap the selected chord to change it.</p>
            <h3>Views</h3><p>The view control cycles through Graph, Loop only, and Editor. Escape exits full view.</p>
            <h3>Loop / Play chords</h3><p>Edit mode loops the graph. Parallel loops play simultaneously. Play chords pauses looping; tap or keyboard-select a chord to hear it and see its notes without changing the progression.</p>
            <h3>Key / tempo</h3><p>Use the tone and tempo controls to transpose and set BPM. Rhythm / timing contains time signature and timing controls.</p>
            <h3>Keyboard</h3><p>Open Keyboard controls beside the graph for the complete keyboard reference and accessible chord picker.</p>
            <h3>MIDI</h3><p>Use the MIDI header button to connect a port and choose channels. If MIDI is unavailable, local audio remains available.</p>
          </details>
          <section class="app-menu-section" aria-labelledby="diagnostics-heading">
            <h3 class="app-menu-heading" id="diagnostics-heading">Diagnostics</h3>
            <p class="panel-intro context-help">Show the debug console to inspect status and logs.</p>
            <label class="settings-field inline"><span>Debug console</span><input type="checkbox" data-app-menu-setting="debug-footer" data-focus-key="debug-footer" ${state.settings.debugFooterEnabled ? "checked" : ""} /></label>
          </section>
          <section class="app-menu-section app-menu-danger" aria-labelledby="data-heading">
            <h3 class="app-menu-heading" id="data-heading">App data</h3>
            <p class="panel-intro">Reset All removes saved loops, the current workspace and its tab backup, view and panel choices, and preferences on this device. This cannot be undone. You can cancel at the confirmation.</p>
            <button class="reset-all-button" data-app-menu-action="reset-all" type="button">Reset All</button>
          </section>
        </div>
      </section>
    </div>
  `;
}

function buildPerformanceFilter(type: PerformanceFilter): string {
  const labels: Record<PerformanceFilter, string> = {
    lowpass: "Low-pass", highpass: "High-pass", bandpass: "Band-pass", notch: "Notch",
  };
  const label = labels[type];
  const frequencyLabel = type === "bandpass" || type === "notch" ? "Center frequency" : "Filter cutoff";
  return `
    <details class="effect-card" data-performance-filter="${type}">
      <summary>${label} filter <span data-filter-status>· Off</span></summary>
      <div class="effect-performance">
        <button type="button" class="effect-pad" data-effect-pad aria-label="Hold and slide for ${label.toLowerCase()} filter">Hold &amp; slide</button>
        <label class="settings-field"><span>${frequencyLabel}: <b data-filter-value>1095</b> Hz</span>
          <input type="range" min="0" max="100" value="50" data-filter-cutoff aria-label="${label} ${frequencyLabel.toLowerCase()}" aria-valuetext="1095 Hz"></label>
        ${type === "lowpass" || type === "highpass" ? `
          <label class="settings-field"><span>Resonance: <b data-filter-resonance-value>1</b> dB</span>
            <input type="range" min="0" max="12" step="0.5" value="1" data-filter-resonance aria-label="${label} resonance"></label>
        ` : ""}
        <label class="effect-enable"><input type="checkbox" data-filter-latch> Latch ${label.toLowerCase()} filter (use slider to adjust)</label>
      </div>
    </details>
  `;
}

export function buildPerformanceFilters(): string {
  return `
    <div class="settings-modal filters-modal" aria-hidden="true">
    <button class="settings-backdrop" type="button" data-filters-close aria-label="Close live filters"></button>
    <section id="performance-filters" class="settings-panel performance-filters" role="dialog" aria-modal="true" tabindex="-1" aria-label="Live filters">
      <div class="settings-top">
        <header class="settings-header"><h2>Live filters</h2><button class="settings-close" type="button" data-filters-close aria-label="Close live filters">×</button></header>
        <div class="settings-actions">
          <p data-filters-active role="status">Active: none</p>
          <button class="settings-action-button" type="button" data-filters-release>Release all filters</button>
        </div>
      </div>
      <p class="context-help">Filters affect chord audio live, not bass, metronome or external MIDI.</p>
      <p class="context-help">Without latch, hold and slide a pad; release to turn it off. Keyboard: hold Space or Enter on a pad; use the frequency and resonance sliders with arrow keys. Check Latch to keep a filter on until unchecked or released.</p>
      <p class="context-help">Frequency sets where the filter acts; resonance emphasizes frequencies near the cutoff.</p>
      <p class="context-help">Closing this surface, opening a modal, leaving the app or losing window focus releases all filters, including latches. Filters are not saved.</p>
      <div class="performance-filter-list">${PERFORMANCE_FILTER_TYPES.map(buildPerformanceFilter).join("")}</div>
    </section>
    </div>
  `;
}

export function buildPerformPanel(state: AppState, storageMarkup: string): string {
  const settings = state.settings;
  const waveformOptions = WAVEFORMS
    .map((wave) => `<option value="${wave}" ${wave === settings.waveform ? "selected" : ""}>${escapeHtml(wave[0].toUpperCase() + wave.slice(1))}</option>`)
    .join("");
  const bassPresetOptions = BASS_PRESET_OPTIONS
    .map((p) => `<option value="${p}" ${p === settings.bassPreset ? "selected" : ""}>${escapeHtml(BASS_PRESET_LABELS[p])}</option>`)
    .join("");
  const rack = settings.effectRack ?? {
    chorusEnabled: settings.effects === "chorus", chorusDepth: 7,
    delayEnabled: settings.effects === "delay", delayTime: 220, delayFeedback: 32, delayMix: 24,
  };
  const summaries = soundSummaries(settings);

  return `
    <div class="settings-modal perform-modal ${settings.showPerformPanel ? "open" : ""}" aria-hidden="${settings.showPerformPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-perform-action="close" aria-label="Close Sound"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Sound">
        <header class="settings-header">
          <h2>Sound</h2>
          <button class="settings-close" data-perform-action="close" aria-label="Close Sound">×</button>
        </header>
        <div class="settings-fields">
          ${storageMarkup}
          <p class="panel-intro context-help">Changes are live. Sounding and already scheduled notes do not change.</p>
          <section class="sound-section" aria-labelledby="sound-chord-heading">
          <h3 id="sound-chord-heading">Chord sound &amp; playback</h3>
          <p class="sound-summary context-help" data-sound-summary="chord">${escapeHtml(summaries.chord)}</p>
          <label class="settings-field">
            <span>Global waveform</span>
            <select data-perform-setting="waveform">${waveformOptions}</select>
          </label>
          <label class="settings-field">
            <span>Chord playback</span>
            <select data-perform-setting="chord-playback-style">
              <option value="block" ${settings.chordPlaybackStyle === "block" ? "selected" : ""}>Block chords</option>
              <option value="arpeggio" ${settings.chordPlaybackStyle === "arpeggio" ? "selected" : ""}>Ascending arpeggio</option>
            </select>
          </label>
          <p class="panel-intro context-help">Chord overrides take precedence. Changes apply at the next chord; previews remain block chords.</p>
          </section>
          <section class="sound-section" aria-labelledby="sound-bass-heading">
          <h3 id="sound-bass-heading">Bass</h3>
          <p class="sound-summary context-help" data-sound-summary="bass">${escapeHtml(summaries.bass)}</p>
          <div class="settings-field inline">
            <span>Bass</span>
            <button type="button" class="settings-toggle" data-perform-action="toggle-bass" aria-pressed="${settings.bassEnabled}">Bass ${settings.bassEnabled ? "on" : "off"}</button>
          </div>
          <label class="settings-field">
            <span>Global bass pattern</span>
            <select data-perform-setting="bass-preset">${bassPresetOptions}</select>
          </label>
          <p class="panel-intro context-help" data-sound-summary="bassState">${escapeHtml(summaries.bassState)}</p>
          </section>
          <section class="sound-section" aria-labelledby="sound-rhythm-heading">
          <h3 id="sound-rhythm-heading">Rhythm &amp; metronome</h3>
          <p class="sound-summary context-help" data-sound-summary="rhythm">${escapeHtml(summaries.rhythm)}</p>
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
          <p class="panel-intro context-help" data-sound-summary="rhythmState">${escapeHtml(summaries.rhythmState)}</p>
          <p class="panel-intro context-help">Changes apply on the next tick. Beats set click or hi-hat spacing.</p>
          </section>
        </div>
      </section>
    </div>
    <div class="settings-modal effects-modal ${settings.showEffectsPanel ? "open" : ""}" aria-hidden="${settings.showEffectsPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-effects-action="close" aria-label="Close Effects"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Effects">
        <header class="settings-header"><h2>Effects</h2><button class="settings-close" data-effects-action="close" aria-label="Close Effects">×</button></header>
        <div class="settings-fields">
          ${storageMarkup}
          <section class="sound-section effects-rack" aria-label="Global chord effects rack">
            <h3>Global chord effects rack</h3>
            <p class="sound-summary" data-sound-summary="effects">${escapeHtml(summaries.effects)}</p>
            <p class="panel-intro context-help">The global rack runs Chorus → Delay on chord audio, not bass, metronome or external MIDI. A chord effects override replaces the entire rack with its selected effect; it does not add to the rack. Chords set to inherit use this rack, including its current Chorus and Delay settings.</p>
            <div class="effect-card">
              <label class="effect-enable"><input type="checkbox" data-effect-enabled="chorusEnabled" ${rack.chorusEnabled ? "checked" : ""}> Enable chorus</label>
              <details>
              <summary>Chorus settings <span data-sound-summary="chorus">${escapeHtml(summaries.chorus)}</span></summary>
              <label class="settings-field"><span>Width: <b data-effect-value="chorusDepth">${rack.chorusDepth}</b> cents</span>
                <input type="range" min="0" max="30" step="1" value="${rack.chorusDepth}" data-effect-param="chorusDepth"></label>
              </details>
            </div>
            <div class="effect-card">
              <label class="effect-enable"><input type="checkbox" data-effect-enabled="delayEnabled" ${rack.delayEnabled ? "checked" : ""}> Enable delay</label>
              <details>
              <summary>Delay settings <span data-sound-summary="delay">${escapeHtml(summaries.delay)}</span></summary>
              <label class="settings-field"><span>Time: <b data-effect-value="delayTime">${rack.delayTime}</b> ms</span>
                <input type="range" min="20" max="1000" step="10" value="${rack.delayTime}" data-effect-param="delayTime"></label>
              <label class="settings-field"><span>Feedback: <b data-effect-value="delayFeedback">${rack.delayFeedback}</b>%</span>
                <input type="range" min="0" max="80" step="1" value="${rack.delayFeedback}" data-effect-param="delayFeedback"></label>
              <label class="settings-field"><span>Mix: <b data-effect-value="delayMix">${rack.delayMix}</b>%</span>
                <input type="range" min="0" max="100" step="1" value="${rack.delayMix}" data-effect-param="delayMix"></label>
              </details>
            </div>
          </section>
        </div>
      </section>
    </div>
    <div class="settings-modal equalizer-modal ${settings.showEqualizerPanel ? "open" : ""}" aria-hidden="${settings.showEqualizerPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-equalizer-action="close" aria-label="Close Equalizer"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Equalizer">
        <div class="settings-top">
          <header class="settings-header"><h2>Equalizer</h2><button class="settings-close" data-equalizer-action="close" aria-label="Close Equalizer">×</button></header>
          <div class="settings-actions"><button class="settings-action-button" type="button" data-equalizer-action="reset">Reset equalizer</button></div>
        </div>
        <div class="settings-fields">
          <p class="panel-intro context-help">Shapes chord audio live, including effect tails. Does not affect bass, metronome or external MIDI.</p>
          ${(["low", "mid", "high"] as const).map((band) => `<label class="settings-field">
            <span>${band[0].toUpperCase() + band.slice(1)} (${band === "low" ? "200 Hz" : band === "mid" ? "1 kHz" : "4 kHz"}): <b data-equalizer-value="${band}">${settings.equalizer?.[band] ?? 0}</b> dB</span>
            <input type="range" min="-12" max="12" step="1" value="${settings.equalizer?.[band] ?? 0}" data-equalizer-band="${band}">
          </label>`).join("")}
        </div>
      </section>
    </div>
  `;
}

export function buildSavedLoopsPanel(state: AppState, storageMarkup: string, hasUnsavedChanges: boolean): string {
  const settings = state.settings;
  const pageCount = Math.max(1, Math.ceil(state.savedLoops.length / SAVED_LOOPS_PAGE_SIZE));
  const page = clamp(state.savedLoopsPage, 0, pageCount - 1);
  const pageStart = page * SAVED_LOOPS_PAGE_SIZE;
  const pageLoops = state.savedLoops.slice(pageStart, pageStart + SAVED_LOOPS_PAGE_SIZE);
  const selectedLoop = state.savedLoops.find((loop) => loop.id === state.savedLoopSelectedId);
  const saveError = state.status.startsWith("Could not save the current loop.")
    || state.status.startsWith("Save cancelled.")
    ? `<p class="saved-loop-error" role="alert">${escapeHtml(state.status)}</p>`
    : "";
  const rows = pageLoops
    .map((loop, pageOffset) => {
      const index = pageStart + pageOffset;
      const selected = loop.id === state.savedLoopSelectedId;
      return `
        <li>
          <button class="saved-loop-item ${selected ? "active" : ""}" data-saved-loop-id="${escapeAttr(loop.id)}" type="button" aria-label="Load loop ${escapeAttr(loop.name)}${selected ? " (current saved loop)" : ""}">
            <span class="saved-loop-position">${index + 1}</span>
            <span class="saved-loop-name">${escapeHtml(loop.name)}</span>
            <span>Load${selected ? " · Current" : ""}</span>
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
          <h2>Loops</h2>
          <button class="settings-close" data-saved-loops-action="close" aria-label="Close saved loops">×</button>
        </header>
        <div class="settings-fields">
          ${storageMarkup}
          ${saveError}
          <div class="saved-loop-context">
            <p><strong>Current workspace:</strong> ${selectedLoop ? `based on saved loop "${escapeHtml(selectedLoop.name)}"` : "not yet saved as a loop"}.</p>
            <p><strong>Changes:</strong> ${hasUnsavedChanges ? "Unsaved changes" : selectedLoop ? "Matches the last saved or loaded state" : "No changes yet"}.</p>
          </div>
          <p class="panel-intro context-help">A saved loop includes its chords, layout, tempo, sound and effects, chord and bass voicing, metronome and MIDI settings.</p>
          ${selectedLoop ? `<p class="panel-intro">Save changes replaces the contents of "${escapeHtml(selectedLoop.name)}" after confirmation. Save a copy creates a separate loop using the name below, leaving "${escapeHtml(selectedLoop.name)}" unchanged. The copy becomes the current saved loop.</p>` : `<p class="panel-intro">Save a new loop using the name below. Existing saved loops are never replaced by name.</p>`}
          <label class="settings-field">
            <span>${selectedLoop ? "Copy name" : "Loop name"}</span>
            <input type="text" value="${escapeAttr(state.savedLoopDraft)}" placeholder="Type loop name" data-saved-loop-input="name" />
          </label>
          <p class="panel-intro context-help">Names must be unique, ignoring case. Leave the name blank to generate one.</p>
          <div class="saved-loop-actions">
            ${selectedLoop ? `<button class="saved-loop-save-btn" data-saved-loops-action="save" data-focus-key="saved-loop-save" type="button">Save changes to ${escapeHtml(selectedLoop.name)}</button>` : ""}
            <button class="saved-loop-save-btn" data-saved-loops-action="copy" data-focus-key="saved-loop-copy" type="button">${selectedLoop ? "Save a copy" : "Save new loop"}</button>
          </div>
          <div class="saved-loop-list-wrap">
            <span class="saved-loop-label" id="saved-loops-list-label">Saved loops</span>
            <p class="panel-intro context-help">Load a loop to replace the current workspace. Unsaved changes are protected before loading.</p>
            <ol class="saved-loop-list" aria-labelledby="saved-loops-list-label" start="${pageStart + 1}">${rows || `<li class="saved-loop-empty">No saved loops yet. Save your workspace above to return to it later.</li>`}</ol>
          </div>
          ${pageCount > 1 ? `<nav class="saved-loop-pages" aria-label="Saved loops pages">
            ${Array.from({ length: pageCount }, (_, index) => {
              const active = index === page;
              return `<button class="saved-loop-page-btn ${active ? "active" : ""}" data-saved-loops-page="${index}" data-focus-key="saved-loop-page-${index}" type="button" aria-label="Page ${index + 1}" ${active ? 'aria-current="page"' : ""}>${index + 1}</button>`;
            }).join("")}
          </nav>` : ""}
          <div class="saved-loop-index" role="status">${state.savedLoops.length ? `Showing ${pageStart + 1}–${pageStart + pageLoops.length} of ` : ""}${state.savedLoops.length} saved loop${state.savedLoops.length === 1 ? "" : "s"}${pageCount > 1 ? ` · page ${page + 1} of ${pageCount}` : ""}</div>
        </div>
      </section>
    </div>
  `;
}
