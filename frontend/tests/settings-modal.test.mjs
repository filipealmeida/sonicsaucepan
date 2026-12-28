import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const readSource = (name) => readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
const [html, catalog, modal] = await Promise.all(["html", "chord-catalog", "settings-modal"].map(readSource));
const modalJs = compile(modal)
  .replace('"./chord-catalog"', JSON.stringify(dataUrl(compile(catalog))))
  .replace('"./html"', JSON.stringify(dataUrl(compile(html))));
const { buildSettingsPanel } = await import(dataUrl(modalJs));

test("MIDI panel retains controls, selected values and escaped content", () => {
  const state = {
    settings: {
      showPanel: true, centralTone: "Bb", progressionMidiChannel: 3, drumsMidiChannel: 10,
      bassMidiChannel: 2, performMidiChannel: 3, midiEnabled: true, alwaysPlayChords: false,
      debugFooterEnabled: false, midiPortId: 'port"1', midiPorts: [{ id: 'port"1', name: "<Keys>" }],
    },
    status: "<ready>",
    midiConnection: { status: "connected", message: "<connected>" },
  };
  const markup = buildSettingsPanel(state, '<p data-storage-notice>warning</p>');
  assert.match(markup, /settings-modal open/);
  assert.match(markup, /role="dialog" aria-modal="true"/);
  assert.match(markup, /value="port&quot;1" selected>&lt;Keys&gt;/);
  assert.match(markup, /data-storage-notice/);
  assert.match(markup, /&lt;connected&gt;/);
  assert.match(markup, /Selected output: &lt;Keys&gt;/);
  assert.match(markup, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(markup, /MIDI outputs: destinations Sonic Saucepan sends notes to, not input controllers/);
  assert.match(markup, /Progression sends chord progression notes/);
  assert.match(markup, /Bass sends the bass line/);
  assert.match(markup, /percussion and metronome notes/);
  assert.match(markup, /manually auditioned notes/);
  assert.match(markup, /Local audio remains available whether MIDI is on or off/);
  assert.match(markup, /data-setting="drums-midi-channel"/);
  assert.match(markup, /data-setting="perform-midi-channel"[^>]*><option value="1"[^]*<option value="3" selected/);
});

test("disabled MIDI and an empty port list retain their controls", () => {
  const markup = buildSettingsPanel({
    settings: { midiPorts: [], midiEnabled: false, showPanel: false },
    status: "",
    midiConnection: { status: "off", message: "MIDI is off. Local audio remains available." },
  }, "");
  assert.match(markup, /aria-hidden="true"/);
  assert.match(markup, /data-setting="midi-port" disabled/);
  assert.match(markup, /No MIDI outputs found/);
  assert.match(markup, /data-midi-action="refresh"/);
});

test("Perform MIDI channel is available and defaults to channel 3", () => {
  const markup = buildSettingsPanel({
    settings: { midiPorts: [], midiEnabled: true, performMidiChannel: 3 },
    status: "",
    midiConnection: { status: "connected", message: "MIDI connected" },
  }, "");
  assert.match(markup, /Perform MIDI Channel/);
  assert.match(markup, /data-setting="perform-midi-channel"/);
  assert.match(markup, /<option value="3" selected>3<\/option>/);
  const order = ["progression-midi-channel", "bass-midi-channel", "drums-midi-channel", "perform-midi-channel"]
    .map((setting) => markup.indexOf(`data-setting="${setting}"`));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});
