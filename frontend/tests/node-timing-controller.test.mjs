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
const { createNodeTimingController } = await import(await moduleUrl("node-timing-controller"));

test("chord details retain invalid drafts without saving and restore the cursor after rendering", () => {
  const node = { id: 0, type: "chord-selection", chordName: "C", nextId: 0, customChordEnabled: true, customChordRawInput: "C E G" };
  let state = {
    graph: { nodes: { 0: node }, headId: 0, selectedNodeId: 0 }, nodeTimingModalNodeId: null,
    settings: { centralTone: "C", showNodeTimingPanel: false }, catalog: { families: [] }, status: "",
  };
  const store = { getState: () => state, setState: (patch) => { state = { ...state, ...patch }; } };
  const saved = [];
  const controller = createNodeTimingController({ store, saveGraph: (graph) => saved.push(graph), playChordPreview: () => {}, appendDebugLog: () => {} });
  const input = {
    value: "invalid", selectionStart: 2, selectionEnd: 4, selectionDirection: "forward", handlers: {},
    addEventListener(event, handler) { this.handlers[event] = handler; },
    focus() { this.focused = true; },
    setSelectionRange(...range) { this.range = range; },
  };
  const shell = {
    querySelector: (selector) => selector === "input[data-node-timing-input='custom-chord']" ? input : null,
    querySelectorAll: () => [],
  };
  controller.open(0);
  assert.equal(state.settings.showNodeTimingPanel, true);
  controller.bind(shell);
  input.handlers.input();
  assert.equal(saved.length, 0);
  assert.equal(controller.draftValue(state, state.graph.nodes[0]), "invalid");
  controller.bind(shell);
  assert.equal(input.focused, true);
  assert.deepEqual(input.range, [2, 4, "forward"]);
  input.value = "D F A";
  input.handlers.input();
  assert.equal(saved.length, 1);
  assert.equal(state.graph.nodes[0].customChordRawInput, "D F A");
  controller.close();
  assert.equal(state.settings.showNodeTimingPanel, false);
  assert.equal(controller.draftValue(state, state.graph.nodes[0]), "D F A");
});
