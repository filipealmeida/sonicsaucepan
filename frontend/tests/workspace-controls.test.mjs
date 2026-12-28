import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/workspace-controls.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { createWorkspaceControls } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

function element(dataset = {}) {
  const listeners = new Map();
  return {
    dataset,
    addEventListener: (name, callback) => listeners.set(name, callback),
    fire: (name, event = {}) => listeners.get(name)?.(event),
  };
}

function harness(elements = {}) {
  const graph = { selectedNodeId: 7, nodes: { 7: { id: 7 } } };
  const state = { graph, settings: { midiEnabled: false, alwaysPlayChords: false }, catalog: {}, activeStyleId: "original", graphFullView: false, graphLoopOnly: false };
  const patches = [];
  const shell = {
    querySelector: (selector) => elements[selector] ?? null,
    querySelectorAll: (selector) => elements[selector] ?? [],
  };
  let editing = true;
  let priorSelection = -1;
  let toneOpen = false;
  const calls = { render: 0, savePanels: 0, chordsUpdate: 0, stopped: 0, toggles: [], modal: [], revealed: [], selected: [] };
  const canvas = {};
  const controls = createWorkspaceControls({
    root: { querySelector: (selector) => selector === ".webgl-stage" ? canvas : null }, store: {
      getState: () => state,
      setState: (patch) => { patches.push(patch); Object.assign(state, patch); },
    },
    togglePanel: (panel) => calls.toggles.push(panel),
    setPanelOpen: (panel, open) => calls.toggles.push([panel, open]),
    saveChordPanelPreferences: () => { calls.savePanels++; },
    updateChordNotes: () => { calls.chordsUpdate++; },
    render: () => { calls.render++; },
    setModalTriggerKey: (key) => calls.modal.push(key),
    tonePopoverOpen: () => toneOpen,
    setTonePopoverOpen: (open) => { toneOpen = open; },
    loopModeEdit: () => editing,
    setLoopModeEdit: (value) => { editing = value; },
    priorEditSelectionId: () => priorSelection,
    setPriorEditSelectionId: (id) => { priorSelection = id; },
    findPickerChord: () => ({ familyIndex: 1, chordIndex: 2 }),
    playback: { playing: false, stop: () => { calls.stopped++; }, toggle: () => {} },
    updateSettings: (patch, status) => patches.push({ ...patch, status }),
    normalizeCentralTone: (value) => String(value),
    centralTones: ["C", "D", "E"],
    normalizeBpm: (value) => Number(value),
    normalizeTimeSignature: (value) => value,
    normalizeBeatsPerChord: (value) => Number(value),
    normalizeSwing: (value) => Number(value),
    normalizeHumanizeAmount: (value) => Number(value),
    normalizeAccentStrength: (value) => Number(value),
    normalizeLayerWidth: (value) => Number(value),
    beginToneSliderGesture: () => {},
    refreshMidi: async () => true,
    openChordSheet: () => {},
    getSelectedChordFamily: () => ({ chords: [] }),
    styleAvailabilityMessage: () => "",
    graphEditor: { addInitialNode: () => {}, addNode: () => {}, removeNode: () => {} },
    playChordPreview: () => {},
    savedLoopController: { clearWorkspace: () => {}, open: () => {} },
    cancelAdd: () => {},
    restoreGraphHistory: () => {},
    nodeTiming: { open: () => {} },
    graphSelection: { selectFamily: () => {}, selectNode: (...args) => calls.selected.push(args) },
    selectChord: () => {},
    revealNode: (...args) => calls.revealed.push(args),
    centerGraph: () => {},
  });
  return { controls, shell, state, patches, calls, canvas, editing: () => editing, priorSelection: () => priorSelection };
}

test("panel toggles persist preferences and refresh the rendered controls", () => {
  const panel = element({ panelToggle: "progression" });
  const app = harness({ "[data-panel-toggle]": [panel] });
  app.controls.bind(app.shell);
  assert.equal(app.calls.chordsUpdate, 1);
  panel.fire("click");
  assert.deepEqual(app.calls.toggles, ["progression"]);
  assert.equal(app.calls.savePanels, 1);
  assert.equal(app.calls.render, 1);
});

test("the play/edit mode control remembers and restores the selected graph node", () => {
  const button = element();
  const app = harness({ "button[data-action='loop-mode']": button });
  app.controls.bind(app.shell);
  button.fire("click");
  assert.equal(app.editing(), false);
  assert.equal(app.priorSelection(), 7);
  assert.equal(app.calls.stopped, 1);
  assert.equal(app.patches.at(-1).status, "Play chords mode. Tap a chord to audition it.");

  button.fire("click");
  assert.equal(app.editing(), true);
  assert.equal(app.state.graph.selectedNodeId, 7);
  assert.equal(app.patches.at(-1).selectedFamilyIndex, 1);
  assert.equal(app.calls.render, 2);
});

test("opening the app menu keeps its focus-restoration trigger and status", () => {
  const button = element();
  const app = harness({ "button[data-action='app-menu']": button });
  app.controls.bind(app.shell);
  button.fire("click");
  assert.deepEqual(app.calls.modal, ["app-menu"]);
  assert.deepEqual(app.patches.at(-1), { showAppMenuPanel: true, status: "App menu opened" });
});

test("selecting a progression node requests only an out-of-view reveal", () => {
  const button = element({ nodeId: "9" });
  const app = harness({ "button[data-node-id]": [button] });
  app.controls.bind(app.shell);
  button.fire("click");
  assert.deepEqual(app.calls.selected, [[9, false, true]]);
  assert.deepEqual(app.calls.revealed, [[app.canvas, 9]]);
});
