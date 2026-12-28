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
const { createGraphEditor } = await import(await moduleUrl("graph-editor"));

test("graph editing copies node overrides and stops playback when the last node is removed", () => {
  const chord = { full_name: "C", id: "c" };
  let state = {
    graph: { nodes: {}, headId: -1, headIds: [], selectedNodeId: -1, nextNodeId: 0 },
    catalog: { families: [{ name: "Major", styleId: "original", chords: [chord] }] }, activeStyleId: "original",
    selectedFamilyIndex: 0, selectedChordIndex: 0, settings: { centralTone: "C" },
  };
  const store = { getState: () => state, setState: (patch) => { state = { ...state, ...patch }; } };
  const offsets = {};
  const velocities = {};
  const saved = [];
  let editing = false;
  let stopped = 0;
  const editor = createGraphEditor({
    root: { querySelector: () => null }, store, isEditing: () => editing,
    nodeOffsets: offsets, nodeVelocities: velocities, saveGraph: (graph) => saved.push(graph),
    findPickerChord: () => null, getSelectedChord: () => chord, initMissingNodeOffsets: () => {},
    trimNodeOffsets: () => {}, graphHistoryEntry: (graph) => ({ graph, nodeOffsets: {} }),
    setPendingHistory: () => {}, stopPlayback: () => { stopped += 1; }, centerGraph: () => {}, appendDebugLog: () => {},
  });
  editor.addInitialNode(chord);
  assert.equal(saved.length, 0);
  editing = true;
  editor.addInitialNode(chord);
  assert.deepEqual(state.graph.headIds, [0]);
  Object.assign(state.graph.nodes[0], { muted: true, beatsPerChordOverride: 0.5, customChordEnabled: true, customChordRawInput: "C E G" });
  editor.addNode();
  assert.equal(state.graph.selectedNodeId, 1);
  assert.equal(state.graph.nodes[1].muted, true);
  assert.equal(state.graph.nodes[1].beatsPerChordOverride, 0.5);
  assert.equal(state.graph.nodes[1].customChordRawInput, "C E G");
  editor.removeNode();
  assert.equal(stopped, 0);
  editor.removeNode();
  assert.equal(stopped, 1);
  assert.deepEqual(state.graph.nodes, {});
  state.graph.nextNodeId = Number.MAX_SAFE_INTEGER - 1;
  editor.addInitialNode(chord);
  assert.equal(state.graph.selectedNodeId, Number.MAX_SAFE_INTEGER - 1);
  assert.equal(state.graph.nextNodeId, 0);
  editor.addInitialNode(chord);
  assert.equal(state.graph.selectedNodeId, 0);
  assert.equal(state.graph.nextNodeId, 1);
});
