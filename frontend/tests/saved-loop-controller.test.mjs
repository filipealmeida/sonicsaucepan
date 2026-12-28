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
const { createSavedLoopController } = await import(await moduleUrl("saved-loop-controller"));

function decisionHarness({ choice = "cancel", saveLoops = () => true, confirm = () => true, draft = "Current", selected = null } = {}) {
  const catalog = { families: [{ name: "Major", styleId: "original", chords: [{ id: "c", full_name: "C" }] }] };
  const makeGraph = (chordName) => ({
    nodes: { 0: { id: 0, type: "chord-selection", chordName, chordId: "c", nextId: 0 } },
    headId: 0, headIds: [0], selectedNodeId: 0, nextNodeId: 1,
  });
  const graph = makeGraph("C");
  let state = {
    catalog, activeStyleId: "original", selectedFamilyIndex: 0, selectedChordIndex: 0, chordFanVisible: false,
    graph, settings: { centralTone: "C", bpm: 120, midiPorts: [] },
    savedLoops: [{ id: "target", name: "Target", graph: makeGraph("D"), settings: { centralTone: "C" } }],
    savedLoopSelectedId: selected, savedLoopDraft: draft, savedLoopsPage: 0,
  };
  const input = { value: draft };
  const offsets = {};
  const writes = [];
  const requests = [];
  let stops = 0;
  const controller = createSavedLoopController({
    root: { querySelector: () => input },
    store: {
      getState: () => state,
      setState: (patch) => { state = { ...state, ...patch }; },
    },
    catalogTemplate: catalog,
    scene: {
      nodeOffsets: offsets,
      current: () => ({ sceneZoom: 1, scenePan: { x: 0, y: 0 }, nodeOffsets: offsets }),
      setViewport: () => {}, trim: () => {},
    },
    persistence: {
      saveLoops: (loops) => { writes.push(loops); return saveLoops(loops); },
      saveGraph: () => {}, saveSettings: () => {}, sanitizeGraph: (savedGraph) => savedGraph,
    },
    stopPlayback: () => { stops++; }, resetHistory: () => {},
    setTrigger: () => {}, updateSettings: () => {}, confirm,
    appendDebugLog: () => {},
    chooseUnsavedChanges: async (...args) => { requests.push(args); return choice; },
  });
  state.graph = makeGraph("C edited");
  const dirtyGraph = state.graph;
  return {
    controller, graph: dirtyGraph, writes, requests, input,
    get state() { return state; },
    get stops() { return stops; },
  };
}

test("saved-loop workflow preserves snapshots, confirms overwrite, restores and clears", async () => {
  const catalog = { families: [{ name: "Major", styleId: "original", chords: [{ id: "c", full_name: "C" }] }] };
  let state = {
    catalog, activeStyleId: "original", selectedFamilyIndex: 0, selectedChordIndex: 0, chordFanVisible: false,
    graph: { nodes: { 0: { id: 0, type: "chord-selection", chordName: "C", chordId: "c", nextId: 0 } }, headId: 0, headIds: [0], selectedNodeId: 0, nextNodeId: 1 },
    settings: { centralTone: "C", bpm: 120, midiPorts: [{ id: "port", name: "Current port" }] },
    savedLoops: [], savedLoopSelectedId: null, savedLoopDraft: "First", savedLoopsPage: 0,
  };
  const store = { getState: () => state, setState: (patch) => { state = { ...state, ...patch }; } };
  const input = { value: "First" };
  const offsets = { 0: { x: 4, y: 5 } };
  let viewport = { sceneZoom: 1.4, scenePan: { x: 10, y: 20 } };
  let answer = false;
  let choice = "discard";
  let stops = 0;
  let resets = 0;
  const writes = [];
  const controller = createSavedLoopController({
    root: { querySelector: () => input }, store, catalogTemplate: catalog,
    scene: {
      nodeOffsets: offsets, current: () => ({ ...viewport, nodeOffsets: offsets }),
      setViewport: (sceneZoom, scenePan) => { viewport = { sceneZoom, scenePan }; }, trim: () => {},
    },
    persistence: { saveLoops: (loops) => { writes.push(loops); return true; }, saveGraph: () => {}, saveSettings: () => {}, sanitizeGraph: (graph) => graph },
    stopPlayback: () => { stops++; }, resetHistory: () => { resets++; },
    setTrigger: () => {}, updateSettings: () => {}, confirm: () => answer, appendDebugLog: () => {},
    chooseUnsavedChanges: async () => choice,
  });

  assert.equal(controller.save(), true);
  const first = state.savedLoopSelectedId;
  assert.equal(state.savedLoops[0].name, "First");
  state.savedLoops = [...state.savedLoops, { ...state.savedLoops[0], id: "other", name: "Other" }];
  input.value = " other ";
  assert.equal(controller.save(), false);
  assert.equal(writes.length, 1);
  assert.equal(controller.restoreNameFocus, true);
  state.graph = { ...state.graph, nodes: { 0: { ...state.graph.nodes[0], chordName: "D" } } };
  offsets[0] = { x: 99, y: 99 };
  viewport = { sceneZoom: 0.5, scenePan: { x: 0, y: 0 } };
  await controller.load(first);
  assert.equal(state.graph.nodes[0].chordName, "C");
  assert.deepEqual(offsets[0], { x: 4, y: 5 });
  assert.deepEqual(viewport, { sceneZoom: 1.4, scenePan: { x: 10, y: 20 } });
  assert.equal(state.settings.midiPorts[0].id, "port");
  assert.equal(stops, 1);
  answer = true;
  await controller.clearWorkspace();
  assert.deepEqual(state.graph.nodes, {});
  assert.equal(state.savedLoops.length, 2);
  assert.equal(stops, 2);
  assert.equal(resets, 2);
});

test("rejected saved graph does not stop playback, save, or replace the workspace", () => {
  const graph = { nodes: { 0: { id: 0, chordName: "C", nextId: 0 } }, headId: 0, headIds: [0], selectedNodeId: 0, nextNodeId: 1 };
  const state = { graph, settings: {}, savedLoops: [{ id: "bad", name: "Bad", graph: null }], savedLoopSelectedId: null };
  let effects = 0;
  const controller = createSavedLoopController({
    root: {}, store: { getState: () => state, setState: () => effects++ }, catalogTemplate: { families: [] },
    scene: { nodeOffsets: {}, current: () => ({ sceneZoom: 1, scenePan: { x: 0, y: 0 }, nodeOffsets: {} }), setViewport: () => effects++, trim: () => effects++ },
    persistence: { saveLoops: () => { effects++; return true; }, saveGraph: () => effects++, saveSettings: () => effects++, sanitizeGraph: () => null },
    stopPlayback: () => effects++, resetHistory: () => effects++, setTrigger: () => effects++,
    updateSettings: () => effects++, confirm: () => { effects++; return true; }, appendDebugLog: () => effects++,
    chooseUnsavedChanges: async () => "save",
  });
  controller.load("bad");
  assert.equal(effects, 0);
  assert.equal(state.graph, graph);
});

test("loading another loop supports Save, Discard, and Cancel without losing edits", async (t) => {
  await t.test("Save persists the current loop before loading the target", async () => {
    const h = decisionHarness({ choice: "save" });
    await h.controller.load("target");
    assert.equal(h.writes.length, 1);
    assert.equal(h.state.savedLoops.some((loop) => loop.name === "Current"), true);
    assert.equal(h.state.graph.nodes[0].chordName, "D");
    assert.equal(h.stops, 1);
  });
  await t.test("Discard loads the target without saving the current edits", async () => {
    const h = decisionHarness({ choice: "discard" });
    await h.controller.load("target");
    assert.equal(h.writes.length, 0);
    assert.equal(h.state.graph.nodes[0].chordName, "D");
    assert.equal(h.stops, 1);
  });
  await t.test("Cancel leaves the graph and playback untouched", async () => {
    const h = decisionHarness({ choice: "cancel" });
    await h.controller.load("target");
    assert.equal(h.state.graph, h.graph);
    assert.equal(h.stops, 0);
    assert.equal(h.writes.length, 0);
  });
});

test("clearing the workspace supports Save, Discard, and Cancel", async (t) => {
  await t.test("Save saves edits and clears only the workspace", async () => {
    const h = decisionHarness({ choice: "save" });
    await h.controller.clearWorkspace();
    assert.equal(h.writes.length, 1);
    assert.deepEqual(h.state.graph.nodes, {});
    assert.equal(h.state.savedLoops.some((loop) => loop.name === "Current"), true);
    assert.equal(h.stops, 1);
  });
  await t.test("Discard clears workspace without deleting saved loops", async () => {
    const h = decisionHarness({ choice: "discard" });
    await h.controller.clearWorkspace();
    assert.deepEqual(h.state.graph.nodes, {});
    assert.deepEqual(h.state.savedLoops.map((loop) => loop.id), ["target"]);
    assert.equal(h.writes.length, 0);
    assert.equal(h.stops, 1);
  });
  await t.test("Cancel leaves the graph and playback untouched", async () => {
    const h = decisionHarness({ choice: "cancel" });
    await h.controller.clearWorkspace();
    assert.equal(h.state.graph, h.graph);
    assert.equal(h.stops, 0);
    assert.equal(h.writes.length, 0);
  });
});

test("failed save and cancelled overwrite abort load and clear, reporting that the workspace was kept", async (t) => {
  await t.test("failed persistence aborts load", async () => {
    const h = decisionHarness({ choice: "save", saveLoops: () => false });
    await h.controller.load("target");
    assert.equal(h.state.graph, h.graph);
    assert.equal(h.stops, 0);
    assert.match(h.state.status, /Could not save/);
  });
  await t.test("overwrite cancellation aborts load", async () => {
    const h = decisionHarness({ choice: "save", confirm: () => false, selected: "target" });
    h.state.graph.nodes[0].chordName = "E";
    await h.controller.load("target");
    assert.equal(h.state.graph.nodes[0].chordName, "E");
    assert.equal(h.stops, 0);
    assert.match(h.state.status, /not overwritten/);
  });
  await t.test("failed persistence aborts clear", async () => {
    const h = decisionHarness({ choice: "save", saveLoops: () => false });
    await h.controller.clearWorkspace();
    assert.equal(h.state.graph, h.graph);
    assert.equal(h.stops, 0);
    assert.match(h.state.status, /Could not save/);
  });
  await t.test("overwrite cancellation aborts clear", async () => {
    const h = decisionHarness({ choice: "save", confirm: () => false, selected: "target" });
    await h.controller.clearWorkspace();
    assert.equal(h.state.graph, h.graph);
    assert.equal(h.stops, 0);
    assert.match(h.state.status, /not overwritten/);
  });
});

test("update targets the loaded loop, copy creates a distinct loop, and duplicate names never overwrite", () => {
    const confirmations = [];
    const h = decisionHarness({ selected: "target", draft: "Different", confirm: (message) => { confirmations.push(message); return true; } });
    assert.equal(h.controller.hasUnsavedChanges(h.state), true);
    assert.equal(h.controller.save(), true);
    assert.match(confirmations[0], /"Target"/);
    assert.equal(h.state.savedLoops.length, 1);
    assert.equal(h.state.savedLoops[0].name, "Target");
    assert.equal(h.state.savedLoops[0].graph.nodes[0].chordName, "C edited");
    assert.equal(h.controller.hasUnsavedChanges(h.state), false);
    h.input.value = " target ";
    assert.equal(h.controller.save("copy"), false);
    assert.equal(h.writes.length, 1);
    assert.match(h.state.status, /already exists/);
    h.input.value = "Copy";
    assert.equal(h.controller.save("copy"), true);
    assert.equal(h.state.savedLoops.length, 2);
    assert.deepEqual(h.state.savedLoops.map((loop) => loop.name), ["Copy", "Target"]);
    assert.notEqual(h.state.savedLoops[0].id, h.state.savedLoops[1].id);
});

test("saving before loading the current saved loop loads the newly saved contents", async () => {
  const h = decisionHarness({ choice: "save", selected: "target" });
  await h.controller.load("target");
  assert.equal(h.state.graph.nodes[0].chordName, "C edited");
  assert.equal(h.state.savedLoops[0].graph.nodes[0].chordName, "C edited");
});
