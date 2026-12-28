import type { AppState } from "./app-state";
import { escapeAttr, escapeHtml } from "./html";

export function buildSettingsPanel(state: AppState, storageMarkup: string): string {
  const settings = state.settings;
  const progressionChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.progressionMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const bassChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.bassMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const drumsChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.drumsMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const performChannelOptions = Array.from({ length: 16 }, (_, index) => index + 1)
    .map((channel) => `<option value="${channel}" ${channel === settings.performMidiChannel ? "selected" : ""}>${channel}</option>`)
    .join("");
  const midiPortOptions = settings.midiPorts.length > 0
    ? settings.midiPorts
      .map((port) => `<option value="${escapeAttr(port.id)}" ${port.id === settings.midiPortId ? "selected" : ""}>${escapeHtml(port.name)}</option>`)
      .join("")
    : `<option value="">No MIDI outputs found</option>`;
  const selectedPort = settings.midiPorts.find((port) => port.id === settings.midiPortId);
  const selectedOutput = selectedPort?.name ?? (settings.midiPortId ? `${settings.midiPortId} (not currently available)` : "None");
  const connection = state.midiConnection;
  const refreshLabel = connection.status === "connected" ? "Refresh outputs" : "Connect / refresh outputs";
  const channelDescriptions = [
    "Progression sends chord progression notes.",
    "Bass sends the bass line.",
    "Drums / Metronome sends percussion and metronome notes.",
    "Perform sends manually auditioned notes.",
  ];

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
          <p class="panel-intro context-help">MIDI is optional. Local audio remains available whether MIDI is on or off.</p>
          <p class="midi-connection-status" data-midi-connection-status data-midi-status="${connection.status}" role="status" aria-live="polite" aria-atomic="true">${escapeHtml(connection.message)}</p>
          <label class="settings-field inline">
            <span>MIDI</span>
            <input type="checkbox" data-setting="midi-enabled" ${settings.midiEnabled ? "checked" : ""} />
          </label>
          <button class="midi-refresh-button" type="button" data-midi-action="refresh" ${connection.status === "permission-pending" ? "disabled" : ""}>${refreshLabel}</button>
          <p class="midi-selected-output" data-midi-selected-output>Selected output: ${escapeHtml(selectedOutput)}</p>
          <label class="settings-field">
            <span>MIDI Port (output)</span>
            <select data-setting="midi-port" ${settings.midiEnabled ? "" : "disabled"}>${midiPortOptions}</select>
          </label>
          <p class="midi-help">These are MIDI outputs: destinations Sonic Saucepan sends notes to, not input controllers.</p>
          <label class="settings-field">
            <span>Progression MIDI Channel</span>
            <select data-setting="progression-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${progressionChannelOptions}</select>
          </label>
          <p class="midi-channel-help">${channelDescriptions[0]}</p>
          <label class="settings-field">
            <span>Bass MIDI Channel</span>
            <select data-setting="bass-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${bassChannelOptions}</select>
          </label>
          <p class="midi-channel-help">${channelDescriptions[1]}</p>
          <label class="settings-field">
            <span>Drums / Metronome MIDI Channel</span>
            <select data-setting="drums-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${drumsChannelOptions}</select>
          </label>
          <p class="midi-channel-help">${channelDescriptions[2]}</p>
          <label class="settings-field">
            <span>Perform MIDI Channel</span>
            <select data-setting="perform-midi-channel" ${settings.midiEnabled ? "" : "disabled"}>${performChannelOptions}</select>
          </label>
          <p class="midi-channel-help">${channelDescriptions[3]}</p>
        </div>
      </section>
    </div>
  `;
}
