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
const { createNodePlayback } = await import(await moduleUrl("node-playback"));

test("custom node selection saves state but does not retrigger sound during playback", () => {
  const node = { id: 0, chordName: "C", nextId: 0, customChordEnabled: true, customChordRawInput: "C E G" };
  let state = {
    graph: { nodes: { 0: node }, selectedNodeId: 0 }, catalog: { families: [] }, activeStyleId: "original",
    settings: { centralTone: "C", waveform: "sine", effects: "none", alwaysPlayChords: false },
    selectedFamilyIndex: 0, selectedChordIndex: 0, chordFanVisible: false,
  };
  const played = [];
  const saved = [];
  const store = { getState: () => state, setState: (patch) => { state = { ...state, ...patch }; } };
  const select = createNodePlayback({ store, saveGraph: (graph) => saved.push(graph), playChordPreview: (...args) => played.push(args), isPlaying: () => true });
  select(0, "selected");
  assert.equal(played.length, 0);
  assert.equal(saved.length, 1);
  assert.equal(state.status, "selected");
  select(0, "performing", { updateSelection: false, sustainMs: 200, arpeggiate: true });
  assert.equal(saved.length, 1);
  assert.deepEqual(played[0][1].midiNotesOverride, [60, 64, 67]);
  assert.equal(played[0][1].sustainMs, 200);
  assert.equal(played[0][1].arpeggiate, true);
  assert.equal(played[0][1].inheritEffects, true);
  node.effectsOverride = "none";
  select(0, "override", { updateSelection: false });
  assert.equal(played.at(-1)[1].inheritEffects, false);
  assert.equal(played.at(-1)[1].effectsOverride, "none");
  node.muted = true;
  select(0, "muted", { updateSelection: false });
  assert.equal(played.length, 2);
});
