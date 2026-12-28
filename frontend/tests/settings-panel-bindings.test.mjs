import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const cache = new Map();
async function moduleUrl(name) {
  if (cache.has(name)) return cache.get(name);
  const source = await readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
  let code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  for (const match of [...code.matchAll(/from "(\.\/[^"]+)"/g)]) {
    code = code.replace(`"${match[1]}"`, JSON.stringify(await moduleUrl(match[1].slice(2))));
  }
  const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  cache.set(name, url);
  return url;
}
const { createSettingsPanelBindings } = await import(await moduleUrl("settings-panel-bindings"));

function control(value = "") {
  return { value, checked: false, handlers: {}, addEventListener(event, handler) { this.handlers[event] = handler; } };
}
function shell(controls) {
  return { querySelector: (selector) => controls[selector] ?? null, querySelectorAll: () => [] };
}

test("MIDI settings wait for a successful refresh and clamp channel choices", async () => {
  const enabled = control();
  const channel = control("20");
  const performChannel = control("11");
  const updates = [];
  const logs = [];
  let disabled = 0;
  let success = false;
  const panel = createSettingsPanelBindings({
    getSettings: () => ({ midiPortId: "connected" }),
    updateSettings: (...args) => updates.push(args),
    selectStyle: () => {}, refreshMidi: async () => success, appendDebugLog: (message) => logs.push(message),
    setMidiOff: () => { disabled += 1; },
  });
  panel.bindSettingsPanel(shell({
    "input[data-setting='midi-enabled']": enabled,
    "select[data-setting='progression-midi-channel']": channel,
    "select[data-setting='perform-midi-channel']": performChannel,
  }));
  enabled.checked = true;
  await enabled.handlers.change();
  assert.deepEqual(updates, [[{ midiEnabled: true }, "Connecting to MIDI..."]]);
  success = true;
  await enabled.handlers.change();
  assert.deepEqual(updates.at(-1), [{ midiEnabled: true }, "MIDI enabled"]);
  assert.match(logs.at(-1), /connected/);
  channel.handlers.change();
  assert.deepEqual(updates.at(-1), [{ midiChannel: 16, progressionMidiChannel: 16 }, "Progression MIDI channel set to 16"]);
  performChannel.handlers.change();
  assert.deepEqual(updates.at(-1), [{ performMidiChannel: 11 }, "Perform MIDI channel set to 11"]);
  enabled.checked = false;
  await enabled.handlers.change();
  assert.deepEqual(updates.at(-1), [{ midiEnabled: false }, "MIDI disabled"]);
  assert.equal(disabled, 1);
});

test("sound controls normalize input and update the live label", () => {
  const bpm = control("300");
  const label = { textContent: "" };
  const bass = control();
  const chordPlayback = control("arpeggio");
  const updates = [];
  const panel = createSettingsPanelBindings({
    getSettings: () => ({ bassEnabled: false }),
    updateSettings: (...args) => updates.push(args),
    selectStyle: () => {}, refreshMidi: async () => true, setMidiOff: () => {}, appendDebugLog: () => {},
  });
  panel.bindPerformPanel(shell({
    "input[data-perform-setting='bpm']": bpm,
    "[data-live-label='bpm']": label,
    "[data-perform-action='toggle-bass']": bass,
    "select[data-perform-setting='chord-playback-style']": chordPlayback,
  }));
  bpm.handlers.input();
  assert.equal(label.textContent, "BPM (240)");
  assert.deepEqual(updates.at(-1), [{ bpm: 240 }, "Tempo set to 240 BPM"]);
  bass.handlers.click();
  assert.deepEqual(updates.at(-1), [{ bassEnabled: true }, "Global bass on"]);
  chordPlayback.handlers.change({ currentTarget: chordPlayback });
  assert.deepEqual(updates.at(-1), [{ chordPlaybackStyle: "arpeggio" }, "Chord playback set to ascending arpeggio"]);
});

test("Reset All action delegates to the confirmed reset handler", () => {
  const reset = control();
  let resets = 0;
  const panel = createSettingsPanelBindings({
    getSettings: () => ({}), updateSettings: () => {}, selectStyle: () => {},
    refreshMidi: async () => true, setMidiOff: () => {}, appendDebugLog: () => {}, resetAll: () => { resets += 1; },
    setPerformanceFilter: () => {},
  });
  panel.bindAppMenuPanel(shell({ "button[data-app-menu-action='reset-all']": reset }));
  reset.handlers.click();
  assert.equal(resets, 1);
});
