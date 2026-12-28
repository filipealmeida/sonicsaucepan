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
const { buildNodeTimingPanel } = await import(await moduleUrl("node-timing-rendering"));
const { normalizeBeatsPerChord, effectiveBassPresetForNode } = await import(await moduleUrl("settings-logic"));

test("chord details show override sources, effective values and loop context", () => {
  const node = {
    id: 0, type: "chord-selection", chordName: "C", nextId: 1, customChordEnabled: true,
    customChordRawInput: "C E G", beatsPerChordOverride: 0.5, waveformOverride: "sawtooth",
    effectsOverride: "chorus", bassPresetOverride: "stride",
  };
  const inherited = { id: 1, type: "chord-selection", chordName: "G", nextId: 0 };
  const parallel = { id: 2, type: "chord-selection", chordName: "Am", nextId: 2 };
  const state = {
    graph: { nodes: { 0: node, 1: inherited, 2: parallel }, headId: 0, headIds: [0, 2], selectedNodeId: 0 }, nodeTimingModalNodeId: 0,
    settings: {
      showNodeTimingPanel: true, beatsPerChord: 4, centralTone: "C", waveform: "sine", effects: "none",
      effectRack: { chorusEnabled: false, chorusDepth: 7, delayEnabled: true, delayTime: 220, delayFeedback: 32, delayMix: 24 },
      bassPreset: "root", bassEnabled: true,
    },
  };
  const markup = buildNodeTimingPanel(state, '<p data-storage-notice>warning</p>', () => "C <E>");
  assert.match(markup, /aria-label="Chord details"/);
  assert.match(markup, /data-node-timing-effective-duration>1\/2 beat/);
  assert.match(markup, /Chord override · effective waveform/);
  assert.match(markup, /data-node-timing-effective-waveform>sawtooth/);
  assert.match(markup, /Chord override · replaces global rack · effective effects/);
  assert.match(markup, /data-node-timing-effective-effects>Chorus only/);
  assert.match(markup, /data-node-timing-effective-bass>Stride/);
  assert.match(markup, /Use global effects rack/);
  assert.match(markup, /A chord effects override replaces the entire global rack/);
  assert.match(markup, /Loop 1 · step 1 · C E G · loop start/);
  assert.match(markup, /Loop 2: Am/);
  assert.match(markup, /Parallel loops play simultaneously/);
  assert.match(markup, /Already this loop’s start/);
  assert.match(markup, /value="C &lt;E&gt;"/);
  assert.match(markup, /data-node-timing-custom-preview>invalid/);
  assert.match(markup, /data-storage-notice/);
  assert.equal(effectiveBassPresetForNode(state, node), "stride");
  assert.equal(normalizeBeatsPerChord(0.3), 0.25);

  const inheritedMarkup = buildNodeTimingPanel({ ...state, nodeTimingModalNodeId: 1 }, "", () => "");
  assert.match(inheritedMarkup, /Start this loop here/);
  assert.match(inheritedMarkup, /Inherits global waveform · effective waveform/);
  assert.match(inheritedMarkup, /data-node-timing-effective-waveform>sine/);
  assert.match(inheritedMarkup, /Inherits global rack · effective effects/);
  assert.match(inheritedMarkup, /Global rack · Chorus off · Delay on/);
  assert.match(inheritedMarkup, /Inherits global bass pattern · effective bass/);
});
