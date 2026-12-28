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
const { findSavedLoopByName, buildSavedLoopRecord, currentLoopStateSignature } = await import(await moduleUrl("saved-loop-model"));

test("saved-loop names match case-insensitively while excluding the edited record", () => {
  const loops = [{ id: "1", name: " First " }, { id: "2", name: "Second" }];
  assert.equal(findSavedLoopByName(loops, "first").id, "1");
  assert.equal(findSavedLoopByName(loops, " FIRST ", "1"), null);
  assert.equal(findSavedLoopByName(loops, "  "), null);
});

test("saved records snapshot graph and viewport while signatures detect changes", () => {
  const state = {
    activeStyleId: "original", graph: { nodes: { 0: { id: 0, chordName: "C", nextId: 0 } }, headId: 0, selectedNodeId: 0 },
    selectedFamilyIndex: 0, selectedChordIndex: 0, chordFanVisible: false,
    settings: {
      centralTone: "C", bpm: 120, beatsPerChord: 4, performMidiChannel: 3,
      chordPlaybackStyle: "arpeggio",
      effectRack: { chorusEnabled: true, chorusDepth: 12, delayEnabled: true, delayTime: 480, delayFeedback: 32, delayMix: 24 },
      chordVoicing: { mode: "note", pointer: 55, octaves: 0 },
      bassVoicing: { mode: "note", pointer: 31, octaves: 0 },
    },
  };
  const scene = { sceneZoom: 1, scenePan: { x: 2, y: 3 }, nodeOffsets: { 0: { x: 4, y: 5 } } };
  const signature = currentLoopStateSignature(state, scene);
  const record = buildSavedLoopRecord(state, "id", "name", scene);
  assert.deepEqual(record.graph.headIds, [0]);
  assert.equal(record.settings.performMidiChannel, 3);
  assert.equal(record.settings.chordPlaybackStyle, "arpeggio");
  state.settings.chordVoicing.pointer = 60;
  assert.equal(record.settings.chordVoicing.pointer, 55);
  state.settings.effectRack.delayTime = 600;
  assert.equal(record.settings.effectRack.delayTime, 480);
  assert.notEqual(currentLoopStateSignature(state, scene), signature);
  state.graph.nodes[0].chordName = "D";
  scene.scenePan.x = 9;
  scene.nodeOffsets[0].x = 10;
  assert.equal(record.graph.nodes[0].chordName, "C");
  assert.equal(record.scenePan.x, 2);
  assert.equal(record.nodeOffsets[0].x, 4);
  assert.notEqual(currentLoopStateSignature(state, scene), signature);
});
