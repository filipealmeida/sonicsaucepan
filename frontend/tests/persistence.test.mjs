import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleCache = new Map();
async function moduleUrl(name) {
  if (moduleCache.has(name)) return moduleCache.get(name);
  const moduleSource = await readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
  let code = compile(moduleSource);
  for (const match of [...code.matchAll(/from "(\.\/[^"]+)"/g)]) {
    code = code.replace(`"${match[1]}"`, JSON.stringify(await moduleUrl(match[1].slice(2))));
  }
  const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  moduleCache.set(name, url);
  return url;
}
const { sanitizeSettings, sanitizeGraph, sanitizeInteraction, sanitizePanels, sanitizeSavedLoops, readStored, writeStored } =
  await import(await moduleUrl("persistence"));
const { addAfterSelected } = await import(await moduleUrl("loop-graph"));
const { createSavedLoopController } = await import(await moduleUrl("saved-loop-controller"));
const { createAppPersistence } = await import(await moduleUrl("app-persistence"));
const defaults = {
  showPanel: false, showAppMenuPanel: false, showPerformPanel: false, showSavedLoopsPanel: false, showNodeTimingPanel: false,
  debugFooterEnabled: false, debugFooterCollapsed: false, alwaysPlayChords: true, showContextHelp: false, centralTone: "C", bpm: 96,
  timeSignature: "4/4", beatsPerChord: 4, swing: 0, humanizeAmount: 34, accentStrength: 100, layerWidth: 58,
  waveform: "triangle", effects: "none", chordPlaybackStyle: "block", bassPreset: "root", bassEnabled: true, metronomeEnabled: false,
  chordVoicing: { mode: "octave", octaves: 0, pointer: 60 },
  bassVoicing: { mode: "octave", octaves: 0, pointer: 36 },
  metronomeBeat: "quarter", metronomeSound: "click", midiEnabled: false, midiPortId: "", midiChannel: 1,
  progressionMidiChannel: 1, performMidiChannel: 3, drumsMidiChannel: 10, bassMidiChannel: 2, midiPorts: [],
};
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
  const settings = { ...defaults, centralTone: "Bb", bpm: 180, humanizeAmount: 0, accentStrength: 150, waveform: "sine", effects: "chorus", bassPreset: "stride", midiChannel: 16, progressionMidiChannel: 4, performMidiChannel: 12 };
  assert.deepEqual(sanitizeSettings(settings, defaults, report), {
    ...settings,
    effectRack: { chorusEnabled: true, chorusDepth: 7, delayEnabled: false, delayTime: 220, delayFeedback: 32, delayMix: 24 },
    equalizer: { low: 0, mid: 0, high: 0 },
  });
  assert.deepEqual(messages, []);
});

test("equalizer settings migrate, validate and survive saved loops", () => {
  const { report, messages } = collect();
  assert.deepEqual(sanitizeSettings({}, defaults, report).equalizer, { low: 0, mid: 0, high: 0 });
  const eq = { low: -5, mid: 3, high: 9 };
  const loop = sanitizeSavedLoops([{ id: "eq", name: "EQ", graph, settings: { ...defaults, equalizer: eq } }], defaults, catalog, styles, report)[0];
  assert.deepEqual(loop.settings.equalizer, eq);
  assert.deepEqual(sanitizeSettings({ equalizer: { ...eq, high: 100 } }, defaults, report).equalizer, { ...eq, high: 0 });
  assert.match(messages.join(" "), /high/);
});

test("chord playback style defaults safely and saved loops preserve it", () => {
  const { report } = collect();
  assert.equal(sanitizeSettings({ chordPlaybackStyle: "unknown" }, defaults, report).chordPlaybackStyle, "block");
  const loops = sanitizeSavedLoops([
    { id: "arpeggio", name: "Arpeggio", graph, settings: { ...defaults, chordPlaybackStyle: "arpeggio" } },
    { id: "legacy", name: "Legacy", graph, settings: { ...defaults, chordPlaybackStyle: undefined } },
  ], defaults, catalog, styles, report);
  assert.equal(loops[0].settings.chordPlaybackStyle, "arpeggio");
  assert.equal(loops[1].settings.chordPlaybackStyle, "block");
});

test("effect racks migrate legacy settings and validate saved parameters independently", () => {
  const { report, messages } = collect();
  const migrated = sanitizeSettings({ effects: "delay" }, defaults, report);
  assert.equal(migrated.effectRack.delayEnabled, true);
  assert.equal(migrated.effectRack.chorusEnabled, false);
  const rack = { ...migrated.effectRack, chorusEnabled: true, delayTime: 480, delayFeedback: 200 };
  const restored = sanitizeSettings({ effects: "delay", effectRack: rack }, defaults, report);
  assert.deepEqual(restored.effectRack, { ...rack, delayFeedback: 32 });
  assert.match(messages.join(" "), /delayFeedback/);
  assert.deepEqual(sanitizeSettings(restored, defaults, report).effectRack, restored.effectRack);
});

test("voicing settings survive loop sanitization and invalid fields recover independently", () => {
  const { report, messages } = collect();
  const chordVoicing = { mode: "note", octaves: -1, pointer: 55 };
  const bassVoicing = { mode: "note", octaves: 2, pointer: 31 };
  const loop = sanitizeSavedLoops([{ id: "voiced", name: "Voiced", graph, settings: { ...defaults, chordVoicing, bassVoicing } }], defaults, catalog, styles, report)[0];
  assert.deepEqual(loop.settings.chordVoicing, chordVoicing);
  assert.deepEqual(loop.settings.bassVoicing, bassVoicing);
  const recovered = sanitizeSettings({ chordVoicing: { ...chordVoicing, pointer: 117 }, bassVoicing: { ...bassVoicing, mode: "bad" } }, defaults, report);
  assert.deepEqual(recovered.chordVoicing, { ...chordVoicing, pointer: 60 });
  assert.deepEqual(recovered.bassVoicing, { ...bassVoicing, mode: "octave" });
  assert.match(messages.join(" "), /pointer/);
});

test("saved loops restore both legacy and stacked effect settings", () => {
  const { report } = collect();
  const rack = { chorusEnabled: true, chorusDepth: 14, delayEnabled: true, delayTime: 450, delayFeedback: 40, delayMix: 30 };
  const loops = sanitizeSavedLoops([
    { id: "old", name: "Old", graph, settings: { ...defaults, effects: "chorus" } },
    { id: "new", name: "New", graph, settings: { ...defaults, effectRack: rack } },
  ], defaults, catalog, styles, report);
  assert.equal(loops[0].settings.effectRack.chorusEnabled, true);
  assert.equal(loops[0].settings.effectRack.delayEnabled, false);
  assert.deepEqual(loops[1].settings.effectRack, rack);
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
  const result = sanitizeSettings({ bpm: 123, humanizeAmount: 12, waveform: "noise", midiEnabled: "false", midiChannel: 2.5, performMidiChannel: 17, swing: Infinity, centralTone: [] }, defaults, report);
  assert.equal(result.bpm, 123);
  assert.equal(result.humanizeAmount, 12);
  assert.equal(result.accentStrength, defaults.accentStrength);
  assert.equal(result.layerWidth, defaults.layerWidth);
  assert.equal(result.waveform, defaults.waveform);
  assert.equal(result.midiEnabled, false);
  assert.equal(result.midiChannel, 1);
  assert.equal(result.performMidiChannel, 3);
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
  assert.equal(restored.nodes[0].nextId, 0, "do not overlap the intact cycle when bypassing a broken node");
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
  assert.equal("showContextHelp" in result[0].settings, false);
  assert.equal("midiPorts" in result[0].settings, false);
  assert.ok(messages.some((message) => message.includes("Settings")));
  assert.deepEqual(sanitizeSavedLoops({}, defaults, catalog, styles, report), []);
});

function mainHarness(local, session = { getItem: () => null, setItem: () => {} }) {
  const notice = { textContent: "", hidden: true };
  const notices = new Map();
  const labels = { graph: "Workspace", settings: "Settings", view: "View", loops: "Saved loops", panels: "Panels", "graph:session": "Workspace (tab backup)" };
  const refresh = () => {
    notice.textContent = [...notices.values()].join(" ");
    notice.hidden = notices.size === 0;
  };
  const app = createAppPersistence({
    keys: { workspace: "graph", settings: "settings", interaction: "view", savedLoops: "loops", panels: "panels" },
    localStorage: () => local, sessionStorage: () => session,
    report: (key, operation) => (message) => {
      notices.set(`${key}:${operation}`, `${labels[key] ?? key}: ${message}`);
      refresh();
    },
    clearWriteNotice: (key) => { notices.delete(`${key}:write`); refresh(); },
    defaults: () => defaults, catalog, styles, normalizeSavedLoops: (loops) => loops,
  });
  return { app, notice };
}

test("incomplete saved-loop reads block writes instead of replacing existing data", () => {
  for (const raw of ["{broken", JSON.stringify([{ id: "valid", name: "Keep", graph, settings: defaults }, null])]) {
    let stored = raw;
    const { app, notice } = mainHarness({
      getItem: () => stored,
      setItem: (_key, value) => { stored = value; },
    });
    const loops = app.loadSavedLoops();
    assert.equal(app.saveSavedLoops(loops), false);
    assert.equal(stored, raw);
    assert.match(notice.textContent, /existing saved data could not be fully read/);
  }
});

test("all local write paths surface quota errors, graph alone retains a session backup", () => {
  const calls = [];
  const { app, notice } = mainHarness(
    { setItem() { throw new Error("QuotaExceededError"); } },
    { setItem(key, value) { calls.push([key, JSON.parse(value)]); } },
  );
  app.saveSettings(defaults);
  app.saveInteractionState({ activeStyleId: "original" });
  app.savePanels({ progressionOpen: false, chordNotesOpen: true });
  app.saveGraph(graph);
  assert.equal(app.saveSavedLoops([]), false);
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

test("Reset All removes every app-owned local and tab-backup key without clearing unrelated storage", () => {
  const localValues = new Map([
    ["graph", "workspace"], ["settings", "preferences"], ["view", "interaction"],
    ["loops", "saved loops"], ["panels", "panel preferences"], ["other-app", "keep"],
  ]);
  const sessionValues = new Map([["graph", "tab backup"], ["other-tab", "keep"]]);
  const local = {
    getItem: (key) => localValues.get(key) ?? null,
    setItem: (key, value) => localValues.set(key, value),
    removeItem: (key) => localValues.delete(key),
  };
  const session = {
    getItem: (key) => sessionValues.get(key) ?? null,
    setItem: (key, value) => sessionValues.set(key, value),
    removeItem: (key) => sessionValues.delete(key),
  };
  const { app } = mainHarness(local, session);
  assert.equal(app.resetAll(), true);
  assert.deepEqual([...localValues], [["other-app", "keep"]]);
  assert.deepEqual([...sessionValues], [["other-tab", "keep"]]);
});

test("Reset All reports storage errors and does not report success for a partial clear", () => {
  const local = {
    getItem: () => null,
    setItem: () => {},
    removeItem(key) {
      if (key === "settings") throw new Error("storage blocked");
    },
  };
  const session = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const { app, notice } = mainHarness(local, session);
  assert.equal(app.resetAll(), false);
  assert.match(notice.textContent, /Settings: Could not clear saved data \(storage blocked\)/);
});

test("workspace read failure falls back to validated session graph with visible recovery", () => {
  const { app, notice } = mainHarness({ getItem: () => "{" }, { getItem: () => JSON.stringify(graph) });
  const restored = app.loadSavedGraph();
  assert.deepEqual(Array.from(restored.headIds), [0, 2]);
  assert.equal(restored.nodes[1].chordId, "jazz-c");
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /Could not read/);
  assert.match(notice.textContent, /session storage/);
});

test("rejected workspace falls back to session, and missing saved-loop selection is reported", () => {
  const invalid = { ...graph, nodes: { ...graph.nodes, 2: { ...graph.nodes[2], nextId: 0 } } };
  const local = { getItem: (key) => JSON.stringify(key === "graph" ? invalid : { savedLoopSelectedId: "missing" }) };
  const session = { getItem: () => JSON.stringify(graph) };
  const { app, notice } = mainHarness(local, session);
  const restored = app.loadSavedGraph();
  assertGraphInvariants(restored);
  assert.equal(app.loadInteractionState(restored, []).savedLoopSelectedId, null);
  assert.match(notice.textContent, /session storage/);
  assert.match(notice.textContent, /Selected saved loop was unavailable/);
});

test("failed loop save returns false without updating saved records or dirty signature", async () => {
  const { app, notice } = mainHarness({ setItem() { throw new Error("privacy mode"); } });
  let updates = 0;
  let lastPatch;
  let stopped = false;
  let saveAttempts = 0;
  let zoom = 1;
  const nodeOffsets = {};
  const state = {
    graph, settings: defaults, savedLoops: [], savedLoopSelectedId: null, savedLoopDraft: "My loop",
    activeStyleId: "original", selectedFamilyIndex: 0, selectedChordIndex: 0, chordFanVisible: false,
  };
  const controller = createSavedLoopController({
    root: { querySelector: () => ({ value: "My loop" }) },
    store: { getState: () => state, setState: (patch) => { updates++; lastPatch = patch; } }, catalogTemplate: catalog,
    scene: { nodeOffsets, current: () => ({ sceneZoom: zoom, scenePan: { x: 0, y: 0 }, nodeOffsets }), setViewport: () => {}, trim: () => {} },
    persistence: {
      saveLoops: () => { saveAttempts++; return app.saveSavedLoops([]); },
      saveGraph: () => {}, saveSettings: () => {}, sanitizeGraph: (graph) => graph,
    },
    stopPlayback: () => { stopped = true; }, resetHistory: () => {},
    setTrigger: () => {}, updateSettings: () => {}, confirm: () => true, appendDebugLog: () => {},
    chooseUnsavedChanges: async () => "save",
  });
  zoom = 2;
  assert.equal(controller.save(), false);
  assert.equal(updates, 1);
  assert.match(lastPatch.status, /Could not save/);
  assert.match(notice.textContent, /privacy mode/);
  state.savedLoops = [{ id: "other", name: "Other loop", graph }];
  await controller.load("other");
  assert.equal(saveAttempts, 2);
  assert.equal(stopped, false, "failed requested save must abort before replacing the playing workspace");
  assert.equal(updates, 2);
});

function assertGraphInvariants(result) {
  const ids = Object.keys(result.nodes).map(Number);
  assert.ok(Number.isSafeInteger(result.nextNodeId) && result.nextNodeId >= 0 && result.nextNodeId < Number.MAX_SAFE_INTEGER);
  assert.equal(result.nodes[result.nextNodeId], undefined);
  if (!ids.length) {
    assert.deepEqual([result.headId, result.headIds, result.selectedNodeId], [-1, [], -1]);
    return;
  }
  assert.equal(result.headId, result.headIds[0]);
  assert.ok(result.nodes[result.selectedNodeId]);
  const visited = new Set();
  for (const head of result.headIds) {
    let id = head;
    do {
      assert.ok(result.nodes[id], `node ${id} exists`);
      assert.equal(result.nodes[id].id, id);
      assert.equal(visited.has(id), false, `node ${id} belongs to only one cycle`);
      visited.add(id);
      id = result.nodes[id].nextId;
    } while (id !== head);
  }
  assert.equal(visited.size, ids.length);
}

test("broken links bypass recoverable successors or close the affected chain", () => {
  const input = {
    headId: 0, selectedNodeId: 1, nextNodeId: 4,
    nodes: {
      0: { chordName: "C", nextId: 1 },
      1: { chordName: "D", nextId: 2 },
      2: { nextId: 3 },
      3: { chordName: "G", nextId: 0 },
    },
  };
  const { report, messages } = collect();
  const restored = sanitizeGraph(input, catalog, report);
  assert.equal(restored.nodes[1].nextId, 3);
  assertGraphInvariants(restored);
  assert.match(messages.join(" "), /Skipped malformed.*Repaired broken link/);

  input.nodes[2] = null;
  const closed = sanitizeGraph(input, catalog, report);
  assert.equal(closed.nodes[1].nextId, 3);
  assert.equal(closed.nodes[3].nextId, 0);
  assertGraphInvariants(closed);
});

test("heads and selection recover deterministically without losing disconnected cycles", () => {
  const { report, messages } = collect();
  const input = {
    ...graph, headId: 99, headIds: [1, 0, 1, null], selectedNodeId: -7,
    nodes: { ...graph.nodes, 5: { chordName: "F", nextId: 6 }, 6: { chordName: "G", nextId: 5 } },
  };
  const restored = sanitizeGraph(input, catalog, report);
  assert.deepEqual(restored.headIds, [1, 2, 5]);
  assert.equal(restored.headId, 1);
  assert.equal(restored.selectedNodeId, 1);
  assert.equal(restored.nextNodeId, 3);
  assertGraphInvariants(restored);
  assert.match(messages.join(" "), /Duplicate graph head/);
  assert.match(messages.join(" "), /Invalid graph head/);
  assert.match(messages.join(" "), /Missing graph head/);
  assert.match(messages.join(" "), /Invalid selected node/);
  const legacy = sanitizeGraph({ ...graph, headIds: undefined }, catalog, () => {});
  assert.deepEqual(legacy.headIds, [0, 2]);
  assertGraphInvariants(legacy);
  assertGraphInvariants(sanitizeGraph({ nodes: {}, headId: 3, headIds: [3], selectedNodeId: 3 }, catalog, report));
});

test("ambiguous overlapping links are rejected rather than rewriting intact progressions", () => {
  const { report, messages } = collect();
  const input = { ...graph, nodes: { ...graph.nodes, 2: { ...graph.nodes[2], nextId: 0 } } };
  assert.equal(sanitizeGraph(input, catalog, report), null);
  assert.match(messages.join(" "), /ambiguous overlapping links/);
  const loops = sanitizeSavedLoops([{ id: "bad", name: "Bad", graph: input }, { id: "good", name: "Good", graph }], defaults, catalog, styles, report);
  assert.deepEqual(loops.map((loop) => loop.id), ["good"]);
  assert.match(messages.join(" "), /Could not restore saved loop "Bad"/);
});

test("invalid and exhausted allocation IDs are repaired and insertion wraps without collisions", () => {
  const limit = Number.MAX_SAFE_INTEGER - 1;
  for (const nextNodeId of [-1, 1.5, 0, Number.MAX_SAFE_INTEGER, "4"]) {
    const { report, messages } = collect();
    const restored = sanitizeGraph({ ...graph, nextNodeId }, catalog, report);
    assert.equal(restored.nextNodeId, 3);
    assert.match(messages.join(" "), /Invalid nextNodeId/);
    assertGraphInvariants(restored);
  }
  const high = sanitizeGraph({
    headId: limit, headIds: [limit], selectedNodeId: limit, nextNodeId: Number.MAX_SAFE_INTEGER,
    nodes: { [limit]: { id: limit, chordName: "C", nextId: limit }, 0: { chordName: "D", nextId: 0 } },
  }, catalog, () => {});
  assert.equal(high.nextNodeId, 1);
  assertGraphInvariants(high);
  const inserted = addAfterSelected(high, "G");
  assert.equal(inserted.selectedNodeId, 1);
  assert.equal(inserted.nextNodeId, 2);
  assertGraphInvariants(inserted);
  const nearLimit = sanitizeGraph({
    headId: 0, headIds: [0], selectedNodeId: 0, nextNodeId: limit,
    nodes: { 0: { chordName: "C", nextId: 0 } },
  }, catalog, () => {});
  const wrapped = addAfterSelected(nearLimit, "G");
  assert.equal(wrapped.nextNodeId, 1);
  assertGraphInvariants(wrapped);
  const sparse = sanitizeGraph({ ...graph, nextNodeId: 0, nodes: { 2: graph.nodes[2] }, headId: 2, headIds: [2], selectedNodeId: 2 }, catalog, () => {});
  assert.equal(sparse.nextNodeId, 0, "preserve a valid unused allocation cursor");
  assertGraphInvariants(sparse);
});

test("workspace and saved-loop recovery report repairs and round trip without further repairs", () => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const broken = { ...graph, headIds: [0, 0], selectedNodeId: 90 };
  data.set("graph", JSON.stringify(broken));
  data.set("loops", JSON.stringify([{ id: "loop", name: "Loop", graph: broken, settings: defaults }]));
  const { app, notice } = mainHarness(storage, storage);
  const workspace = app.loadSavedGraph();
  const loops = app.loadSavedLoops();
  assertGraphInvariants(workspace);
  assertGraphInvariants(loops[0].graph);
  assert.match(notice.textContent, /Workspace:/);
  assert.match(notice.textContent, /Saved loops:/);
  app.saveGraph(workspace);
  assert.equal(app.saveSavedLoops(loops), true);
  const reloaded = mainHarness(storage, storage);
  assert.deepEqual(reloaded.app.loadSavedGraph(), workspace);
  assert.deepEqual(reloaded.app.loadSavedLoops(), loops);
  assert.equal(reloaded.notice.hidden, true, reloaded.notice.textContent);
});

test("successful retry clears write warning, and both-storage failures remain observable", () => {
  let fails = true;
  const { app, notice } = mainHarness({ setItem() { if (fails) throw new Error("quota"); } }, { setItem() { throw new Error("blocked session"); } });
  assert.equal(app.saveSavedLoops([]), false);
  fails = false;
  assert.equal(app.saveSavedLoops([]), true);
  assert.equal(notice.hidden, true);
  fails = true;
  app.saveGraph(graph);
  assert.match(notice.textContent, /quota/);
  assert.match(notice.textContent, /blocked session/);
});
