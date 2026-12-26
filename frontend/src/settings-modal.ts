import type { AppState } from "./app-state";
import { escapeAttr, escapeHtml } from "./html";

export function buildSettingsPanel(state: AppState, storageMarkup: string): string {
  const settings = state.settings;
  const progressionChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.progressionMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const drumsChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.drumsMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const bassChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.bassMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const midiPortOptions = settings.midiPorts.length > 0
    ? settings.midiPorts
      .map((port) => `<option value="${escapeAttr(port.id)}" ${port.id === settings.midiPortId ? "selected" : ""}>${escapeHtml(port.name)}</option>`)
      .join("")
    : `<option value="">No MIDI outputs found</option>`;

  return `
    <div class="settings-modal ${settings.showPanel ? "open" : ""}" aria-hidden="${settings.showPanel ? "false" : "true"}">
      <button class="settings-backdrop" data-settings-action="close" aria-label="Close settings"></button>
      <section class="settings-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="MIDI">
        <header class="settings-header">
          <h2>MIDI</h2>
          <button class="settings-close" data-settings-action="close" aria-label="Close settings">×</button>
        </header>
        <div class="settings-fields">
          ${storageMarkup}
          <p class="panel-intro">Send the loop to a MIDI instrument or app. Local audio remains available.</p>
          <label class="settings-field inline">
            <span>MIDI</span>
            <input type="checkbox" data-setting="midi-enabled" ${settings.midiEnabled ? "checked" : ""} />
          </label>
          <label class="settings-field">
            <span>MIDI Port</span>
            <select data-setting="midi-port" ${settings.midiEnabled ? "" : "disabled"}>${midiPortOptions}</select>
          </label>
          <label class="settings-field">
            <span>Progression MIDI Channel</span>
            <select data-setting="progression-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${progressionChannelOptions}</select>
          </label>
          <label class="settings-field">
            <span>Drums / Metronome MIDI Channel</span>
            <select data-setting="drums-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${drumsChannelOptions}</select>
          </label>
          <label class="settings-field">
            <span>Bass MIDI Channel</span>
            <select data-setting="bass-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${bassChannelOptions}</select>
          </label>
          <p class="panel-feedback" data-settings-feedback role="status">${escapeHtml(state.status)}</p>
        </div>
      </section>
    </div>
  `;
}
