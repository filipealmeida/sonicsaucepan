import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("../src/persistence.ts", import.meta.url), "utf8");
const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const persistence = await import(`data:text/javascript;base64,${Buffer.from(compile(source)).toString("base64")}`);
const { sanitizeSettings, sanitizeGraph, sanitizeInteraction, sanitizePanels, sanitizeSavedLoops, readStored, writeStored } = persistence;
const mainSource = await readFile(new URL("../src/main.ts", import.meta.url), "utf8");
const mainAst = ts.createSourceFile("main.ts", mainSource, ts.ScriptTarget.ES2022, true);
const functions = new Map(mainAst.statements
  .filter(ts.isFunctionDeclaration)
  .map((node) => [node.name.text, node.getText(mainAst)]));
const defaults = new Function(`${compile(functions.get("defaultSettings"))}; return defaultSettings();`)();
const catalog = { families: [
  { name: "Original", styleId: "original", chords: [{ id: "original-c", full_name: "C" }] },
  { name: "Jazz", styleId: "jazz", chords: [{ id: "jazz-c", full_name: "Cmaj7" }] },
] };
const styles = ["original", "jazz"];
const graph = {
  headId: 0, headIds: [0, 2], selectedNodeId: 1, nextNodeId: 3,
  nodes: {
    0: { id: 0, type: "chord-selection", chordName: "C", chordId: "original-c", nextId: 1 },
    1: { id: 1, type: "chord-selection", chordName: "Cmaj7", chordId: "jazz-c", nextId: 0, muted: true, beatsPerChordOverride: 0.5, waveformOverride: "sine", effectsOverride: "chorus", bassPresetOverride: "stride", customChordEnabled: true, customChordInputKind: "midi", customChordRawInput: "60 64 67", customChordTransposeWithCentralTone: true },
    2: { id: 2, type: "chord-selection", chordName: "C", nextId: 2 },
  },
};
const collect = () => {
  const messages = [];
  return { messages, report: (message) => messages.push(message) };
};

test("valid graph identities, custom fields, parallel heads and settings survive sanitization", () => {
  const { report, messages } = collect();
  const savedGraph = sanitizeGraph(graph, catalog, report);
  for (const [id, node] of Object.entries(graph.nodes)) {
    for (const [key, value] of Object.entries(node)) assert.deepEqual(savedGraph.nodes[id][key], value);
  }
  assert.deepEqual(savedGraph.headIds, [0, 2]);
  assert.equal(savedGraph.selectedNodeId, 1);
  const settings = { ...defaults, centralTone: "Bb", bpm: 180, humanizeAmount: 0, accentStrength: 150, waveform: "sine", effects: "chorus", bassPreset: "stride", midiChannel: 16, progressionMidiChannel: 4 };
  assert.deepEqual(sanitizeSettings(settings, defaults, report), settings);
  assert.deepEqual(messages, []);
});

test("corrupted JSON and unavailable storage access report read recovery", () => {
  const { report, messages } = collect();
  assert.equal(readStored(() => ({ getItem: () => "{" }), "graph", report), undefined);
  assert.match(messages[0], /Could not read/);
  assert.equal(readStored(() => { throw new Error("privacy mode"); }, "graph", report), undefined);
  assert.match(messages[1], /privacy mode/);
  assert.equal(readStored(() => ({ getItem: () => null }), "graph", report), undefined);
  assert.equal(messages.length, 2, "absent storage is not corruption");
});

test("missing and invalid settings restore defaults while retaining healthy fields", () => {
  const { report, messages } = collect();
  assert.deepEqual(sanitizeSettings(undefined, defaults, report), defaults);
  const result = sanitizeSettings({ bpm: 123, humanizeAmount: 12, waveform: "noise", midiEnabled: "false", midiChannel: 2.5, swing: Infinity, centralTone: [] }, defaults, report);
  assert.equal(result.bpm, 123);
  assert.equal(result.humanizeAmount, 12);
  assert.equal(result.accentStrength, defaults.accentStrength);
  assert.equal(result.layerWidth, defaults.layerWidth);
  assert.equal(result.waveform, defaults.waveform);
  assert.equal(result.midiEnabled, false);
  assert.equal(result.midiChannel, 1);
  assert.equal(result.swing, 0);
  assert.ok(messages.length >= 6);
});

test("unknown style and chord IDs stay explicit without reinterpreting their sound", () => {
  const { report, messages } = collect();
  const restored = sanitizeInteraction({ activeStyleId: "uninstalled" }, graph, catalog, styles, report);
  assert.equal(restored.activeStyleId, "uninstalled");
  const savedGraph = sanitizeGraph({ ...graph, nodes: { 0: { ...graph.nodes[0], chordId: "uninstalled-chord", nextId: 0 } } }, catalog, report);
  assert.equal(savedGraph.nodes[0].chordId, "uninstalled-chord");
  assert.equal(savedGraph.nodes[0].chordName, "C");
  assert.match(messages.join(" "), /unavailable/);
  assert.equal(sanitizeInteraction({ activeStyleId: [] }, graph, catalog, styles, report).activeStyleId, "original");
});

test("malformed graph nodes are skipped and links repaired without losing healthy nodes", () => {
  const { report, messages } = collect();
  const input = {
    ...graph, headIds: [0, "2", null, 2, 2, 99], headId: {}, selectedNodeId: 99, nextNodeId: 1.5,
    nodes: { ...graph.nodes, 1: { nextId: 2 }, "-1": graph.nodes[0], "1.5": graph.nodes[0], "03": graph.nodes[0], 4: null, 5: [] },
  };
  const restored = sanitizeGraph(input, catalog, report);
  assert.deepEqual(Object.keys(restored.nodes), ["0", "2"]);
  assert.equal(restored.nodes[0].nextId, 2, "skip the broken node, preserving the next healthy link");
  assert.equal(restored.nodes[2].nextId, 2);
  assert.deepEqual(restored.headIds, [0, 2]);
  assert.equal(restored.selectedNodeId, 0);
  assert.equal(restored.nextNodeId, 3);
  assert.ok(messages.some((message) => message.includes("Skipped malformed")));
  for (const invalid of [null, [], { nodes: [] }, { nodes: { 0: null } }]) {
    assert.equal(sanitizeGraph(invalid, catalog, report), null);
  }
  assert.deepEqual(sanitizeGraph({ headId: -1, headIds: [], selectedNodeId: -1, nextNodeId: 8, nodes: {} }, catalog, report),
    { headId: -1, headIds: [], selectedNodeId: -1, nextNodeId: 8, nodes: {} });
});

test("node overrides and interaction positions reject invalid values, retaining valid siblings", () => {
  const { report } = collect();
  const restored = sanitizeGraph({ ...graph, nodes: { ...graph.nodes, 1: { ...graph.nodes[1], waveformOverride: "noise", beatsPerChordOverride: 99, effectsOverride: [], bassPresetOverride: {}, customChordEnabled: "true" } } }, catalog, report);
  assert.equal(restored.nodes[1].waveformOverride, null);
  assert.equal(restored.nodes[1].effectsOverride, null);
  assert.equal(restored.nodes[1].beatsPerChordOverride, null);
  assert.equal(restored.nodes[1].customChordEnabled, false);
  assert.equal(restored.nodes[1].customChordRawInput, "60 64 67");
  const interaction = sanitizeInteraction({
    selectedFamilyIndex: 99, selectedChordIndex: 3.5, sceneZoom: 99, scenePan: { x: Infinity, y: -14 },
    nodeOffsets: { 0: { x: 15, y: 20 }, 1: null, 99: { x: 1, y: 2 } }, savedLoopsPage: -1,
  }, graph, catalog, styles, report);
  assert.equal(interaction.selectedFamilyIndex, 0);
  assert.equal(interaction.selectedChordIndex, 0);
  assert.equal(interaction.sceneZoom, 1);
  assert.deepEqual(interaction.scenePan, { x: 0, y: -14 });
  assert.deepEqual(interaction.nodeOffsets, { 0: { x: 15, y: 20 }, 1: { x: 0, y: 0 } });
  assert.equal(interaction.savedLoopsPage, 0);
  assert.deepEqual(sanitizePanels({ progressionOpen: false, chordNotesOpen: "yes" }, report), { progressionOpen: false, chordNotesOpen: false });
});

test("one malformed saved loop or missing settings does not discard healthy loops", () => {
  const { report, messages } = collect();
  const valid = { id: "valid", name: "Keep me", graph, settings: { ...defaults, bpm: 120 }, activeStyleId: "jazz", selectedFamilyIndex: 1, selectedChordIndex: 0, sceneZoom: 1.5, scenePan: { x: 1, y: -2 }, nodeOffsets: { 1: { x: 3, y: 4 } }, chordFanVisible: true, updatedAt: "2026-12-26T00:00:00.000Z" };
  const missing = { id: "missing", name: "Missing settings", graph };
  const result = sanitizeSavedLoops([valid, null, { id: "bad", name: "Broken", graph: [] }, missing], defaults, catalog, styles, report);
  assert.deepEqual(result.map((loop) => loop.id), ["valid", "missing"]);
  assert.equal(result[0].settings.bpm, 120);
  assert.equal(result[0].activeStyleId, "jazz");
  assert.equal(result[0].selectedFamilyIndex, 1);
  assert.deepEqual(result[0].nodeOffsets, valid.nodeOffsets);
  assert.equal(result[0].sceneZoom, 1.5);
  assert.equal(result[0].updatedAt, valid.updatedAt);
  for (const key of Object.keys(valid.settings).filter((key) => key in result[1].settings)) {
    assert.deepEqual(result[1].settings[key], defaults[key], key);
  }
  assert.equal("alwaysPlayChords" in result[0].settings, false, "saved loops must not reset unrelated workspace preferences");
  assert.equal("midiPorts" in result[0].settings, false);
  assert.ok(messages.some((message) => message.includes("Settings")));
  assert.deepEqual(sanitizeSavedLoops({}, defaults, catalog, styles, report), []);
});

function mainHarness(local, session = { getItem: () => null, setItem: () => {} }) {
  const notice = { textContent: "", hidden: true };
  const context = vm.createContext({
    ...persistence, localStorage: local, sessionStorage: session, console: { warn() {} },
    document: { querySelectorAll: () => [notice] }, CATALOG_TEMPLATE: catalog,
    STORAGE_KEY: "graph", SETTINGS_STORAGE_KEY: "settings", INTERACTION_STORAGE_KEY: "view", SAVED_LOOPS_STORAGE_KEY: "loops",
    PANEL_STORAGE_KEY: "panels", progressionOpen: false, chordNotesOpen: true,
    sceneZoom: 1, scenePan: { x: 0, y: 0 }, nodeOffsets: {},
  });
  const names = ["storageNoticeText", "refreshStorageNotice", "storageReporter", "readLocal", "writeLocal", "sanitizeLoopGraph", "loadSavedGraph", "saveGraph", "saveSavedLoops", "saveSettings", "saveInteractionState", "saveChordPanelPreferences", "saveCurrentLoopState", "loadSavedLoopState"];
  vm.runInContext(compile(`const storageNotices = new Map();\n${names.map((name) => functions.get(name)).join("\n")}`), context);
  return { context, notice };
}

test("all local write paths surface quota errors, graph alone retains a session backup", () => {
  const calls = [];
  const { context, notice } = mainHarness(
    { setItem() { throw new Error("QuotaExceededError"); } },
    { setItem(key, value) { calls.push([key, JSON.parse(value)]); } },
  );
  context.graph = graph;
  context.settings = defaults;
  context.store = { getState: () => ({ settings: defaults, graph, activeStyleId: "original" }) };
  vm.runInContext("saveSettings(settings); saveInteractionState(); saveChordPanelPreferences(); saveGraph(graph);", context);
  assert.equal(vm.runInContext("saveSavedLoops([])", context), false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "graph");
  assert.deepEqual(calls[0][1], graph);
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /Settings:.*QuotaExceededError/);
  assert.match(notice.textContent, /View:.*QuotaExceededError/);
  assert.match(notice.textContent, /Panels:.*QuotaExceededError/);
  assert.match(notice.textContent, /this tab only/);
  assert.match(notice.textContent, /Saved loops:.*Could not save/);
});

test("workspace read failure falls back to validated session graph with visible recovery", () => {
  const { context, notice } = mainHarness({ getItem: () => "{" }, { getItem: () => JSON.stringify(graph) });
  const restored = vm.runInContext("loadSavedGraph()", context);
  assert.deepEqual(Array.from(restored.headIds), [0, 2]);
  assert.equal(restored.nodes[1].chordId, "jazz-c");
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /Could not read/);
  assert.match(notice.textContent, /session storage/);
});

test("failed loop save returns false without updating saved records or dirty signature", () => {
  const { context, notice } = mainHarness({ setItem() { throw new Error("privacy mode"); } });
  let updates = 0;
  Object.assign(context, {
    store: { getState: () => ({ savedLoops: [], savedLoopSelectedId: null }), setState: () => { updates++; } },
    currentSavedLoopDraftValue: () => "My loop", findSavedLoopByName: () => null,
    buildSavedLoopRecord: () => ({ id: "new", name: "My loop", graph }),
    SAVED_LOOPS_PAGE_SIZE: 8, window: { confirm: () => true },
  });
  vm.runInContext('let activeSavedLoopId = null; let activeSavedLoopSignature = "dirty";', context);
  assert.equal(vm.runInContext("saveCurrentLoopState()", context), false);
  assert.equal(updates, 0);
  assert.equal(vm.runInContext("activeSavedLoopSignature", context), "dirty");
  assert.match(notice.textContent, /privacy mode/);
  let stopped = false;
  context.store.getState = () => ({ savedLoops: [{ id: "other", name: "Other loop" }], savedLoopSelectedId: null });
  context.shouldPromptToSaveCurrent = () => true;
  context.stopPerformLoop = () => { stopped = true; };
  vm.runInContext("loadSavedLoopState('other')", context);
  assert.equal(stopped, false, "failed requested save must abort before replacing the playing workspace");
  assert.equal(updates, 0);
});

test("successful retry clears write warning, and both-storage failures remain observable", () => {
  let fails = true;
  const { context, notice } = mainHarness({ setItem() { if (fails) throw new Error("quota"); } }, { setItem() { throw new Error("blocked session"); } });
  assert.equal(vm.runInContext("writeLocal('settings', {})", context), false);
  fails = false;
  assert.equal(vm.runInContext("writeLocal('settings', {})", context), true);
  assert.equal(notice.hidden, true);
  fails = true;
  context.graph = graph;
  vm.runInContext("saveGraph(graph)", context);
  assert.match(notice.textContent, /quota/);
  assert.match(notice.textContent, /blocked session/);
});
