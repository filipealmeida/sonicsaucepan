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
const { createChordNotesPanel } = await import(await moduleUrl("chord-notes-panel"));

test("diagram panel switches view and preserves its selection across renders", () => {
  const node = { id: 0, type: "chord-selection", chordName: "C", nextId: 0, customChordEnabled: true, customChordRawInput: "C E G" };
  const state = {
    graph: { nodes: { 0: node }, headId: 0, selectedNodeId: 0 },
    catalog: { families: [] }, settings: { centralTone: "C" },
  };
  const controller = createChordNotesPanel({ root: {}, getState: () => state, diagramNode: () => node, isPlaying: () => false, isEditing: () => true });
  assert.match(controller.build(state), /data-piano-view="octave"[^>]*aria-pressed="true"/);
  let click;
  let focused = false;
  const button = { dataset: { diagramView: "guitar" }, addEventListener: (_event, handler) => { click = handler; } };
  const panel = {
    innerHTML: "",
    querySelectorAll: (selector) => selector === "[data-diagram-view]" ? [button] : [],
    querySelector: (selector) => selector === '[data-focus-key="diagram-guitar"]' ? { focus: () => { focused = true; } } : null,
  };
  controller.bind(panel);
  click();
  assert.match(panel.innerHTML, /data-diagram-view="guitar"[^>]*aria-pressed="true"/);
  assert.match(controller.build(state), /data-guitar-next/);
  assert.equal(focused, true);
  node.customChordRawInput = "invalid";
  assert.match(controller.build(state), /Notes are unavailable/);
});

test("compact piano shows the actual inverted playback pitches", () => {
  const node = { id: 0, chordName: "C", nextId: 0, customChordEnabled: true, customChordRawInput: "60 64 67 72" };
  const state = {
    graph: { nodes: { 0: node }, headId: 0, selectedNodeId: 0 },
    catalog: { families: [] }, settings: { centralTone: "C", chordVoicing: { mode: "note", pointer: 55, octaves: 0 } },
  };
  const controller = createChordNotesPanel({ root: {}, getState: () => state, diagramNode: () => node, isPlaying: () => false, isEditing: () => false });
  let click;
  const panel = {
    innerHTML: "",
    querySelectorAll: (selector) => selector === "[data-piano-view]" ? [{ dataset: { pianoView: "compact" }, addEventListener: (_event, handler) => { click = handler; } }] : [],
    querySelector: () => null,
  };
  controller.bind(panel);
  click();
  assert.match(panel.innerHTML, /Piano voicing: G3, C4, E4/);
  assert.match(panel.innerHTML, /G3 – C4 – E4/);
  assert.match(panel.innerHTML, /Current playback voicing/);
});

test("voice-leading refreshes when the preceding chord changes", () => {
  const first = { id: 0, chordName: "C", nextId: 1, customChordEnabled: true, customChordRawInput: "60 64 67" };
  const second = { id: 1, chordName: "D", nextId: 0, customChordEnabled: true, customChordRawInput: "62 65 69" };
  const state = {
    graph: { nodes: { 0: first, 1: second }, headId: 0, selectedNodeId: 1 },
    catalog: { families: [] }, settings: { centralTone: "C" },
  };
  let click;
  const panel = {
    dataset: {}, innerHTML: "",
    querySelectorAll: (selector) => selector === "[data-piano-view]" ? [{ dataset: { pianoView: "voice-leading" }, addEventListener: (_event, handler) => { click = handler; } }] : [],
    querySelector: () => null,
    contains: () => false,
  };
  const controller = createChordNotesPanel({
    root: { querySelector: (selector) => selector === "[data-chord-notes-body]" ? panel : null },
    getState: () => state, diagramNode: () => second, isPlaying: () => false, isEditing: () => true,
  });
  controller.bind(panel);
  click();
  const oldDocument = globalThis.document;
  const oldElement = globalThis.HTMLElement;
  globalThis.document = { activeElement: null };
  globalThis.HTMLElement = class {};
  try {
    controller.update();
    const before = panel.innerHTML;
    first.customChordRawInput = "72 76 79";
    controller.update();
    assert.notEqual(panel.innerHTML, before);
    assert.match(panel.innerHTML, /Piano voicing: D5, F5, A5/);
  } finally {
    globalThis.document = oldDocument;
    globalThis.HTMLElement = oldElement;
  }
});
