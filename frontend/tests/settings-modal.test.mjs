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
      bassMidiChannel: 2, midiEnabled: true, alwaysPlayChords: false,
      debugFooterEnabled: false, midiPortId: 'port"1', midiPorts: [{ id: 'port"1', name: "<Keys>" }],
    },
    status: "<ready>",
  };
  const markup = buildSettingsPanel(state, '<p data-storage-notice>warning</p>');
  assert.match(markup, /settings-modal open/);
  assert.match(markup, /role="dialog" aria-modal="true"/);
  assert.match(markup, /value="port&quot;1" selected>&lt;Keys&gt;/);
  assert.match(markup, /data-storage-notice/);
  assert.match(markup, /&lt;ready&gt;/);
  assert.match(markup, /data-setting="drums-midi-channel"/);
});

test("disabled MIDI and an empty port list retain their controls", () => {
  const markup = buildSettingsPanel({
    settings: { midiPorts: [], midiEnabled: false, showPanel: false },
    status: "",
  }, "");
  assert.match(markup, /aria-hidden="true"/);
  assert.match(markup, /data-setting="midi-port" disabled/);
  assert.match(markup, /No MIDI outputs found/);
});
