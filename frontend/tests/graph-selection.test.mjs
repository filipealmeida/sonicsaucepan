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
const { createGraphSelection } = await import(await moduleUrl("graph-selection"));

test("selection distinguishes editing from audition and rejects unavailable styles", () => {
  const node = { id: 0, chordName: "C", customChordEnabled: true, customChordRawInput: "C E G" };
  let state = {
    graph: { nodes: { 0: node }, selectedNodeId: 0 }, expandedNodeId: null,
    catalog: { families: [{ styleId: "original", name: "Major", chords: [] }] },
    activeStyleId: "original", settings: { centralTone: "C" }, selectedFamilyIndex: 0, selectedChordIndex: 0,
  };
  const store = { getState: () => state, setState: (patch) => { state = { ...state, ...patch }; } };
  const saved = [];
  const auditioned = [];
  const expanded = [];
  let editing = true;
  const selection = createGraphSelection({
    store, isEditing: () => editing, saveGraph: (graph) => saved.push(graph), findPickerChord: () => null,
    syncSelectionToNode: (...args) => auditioned.push(args), wrapIndex: (i, n) => (i + n) % n,
    styleName: (id) => id, expandNode: (id) => expanded.push(id),
  });
  selection.selectNode(0, true);
  assert.equal(state.expandedNodeId, 0);
  assert.deepEqual(expanded, [0]);
  assert.equal(saved.length, 1);
  editing = false;
  selection.selectNode(0);
  assert.equal(state.expandedNodeId, null);
  assert.equal(auditioned.length, 1);
  assert.equal(auditioned[0][2].updateSelection, false);
  assert.equal(saved.length, 1);
  node.muted = true;
  selection.selectNode(0);
  assert.equal(auditioned.length, 1);
  assert.match(state.status, /muted/);
  selection.selectStyle("missing");
  assert.equal(state.activeStyleId, "original");
  assert.match(state.status, /unavailable/);
});
