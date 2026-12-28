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
const { buildWorkspaceMarkup } = await import(await moduleUrl("workspace-rendering"));

test("workspace rendering preserves empty-state controls, DOM IDs and panel slots", () => {
  const state = {
    catalog: { families: [{ name: "Group", styleId: "original", chords: [{ full_name: "C" }] }] },
    activeStyleId: "original", selectedFamilyIndex: 0, selectedChordIndex: 0,
    graph: { nodes: {}, headId: -1, selectedNodeId: -1 }, chordPickerMode: "change",
    savedLoopDraft: "<Loop>", status: "<ready>", expandedNodeId: null,
    settings: { midiPorts: [], midiEnabled: false, centralTone: "C", bpm: 96, timeSignature: "4/4", beatsPerChord: 4 },
  };
  const view = {
    auditionNotes: [], midiBackendActive: false, platformStatuses: [], storageMarkup: "",
    loopModeEdit: true, tonePopoverOpen: true, graphKeyboardOpen: false, progressionOpen: true,
    chordNotesOpen: false, performPlaying: false, performTracks: {}, canUndo: false, canRedo: false,
    panels: { debug: "", settings: "<section>settings panel</section>", appMenu: "", perform: "", nodeTiming: "", savedLoops: "" },
  };
  const markup = buildWorkspaceMarkup(state, view);
  assert.match(markup, /id="progression-content"/);
  assert.match(markup, /id="chord-notes-content"/);
  assert.match(markup, /id="group-description"/);
  assert.match(markup, /data-action="start-loop"/);
  assert.match(markup, /&lt;Loop&gt;/);
  assert.match(markup, /data-tone-setting="bpm-slider"/);
  assert.match(markup, /<section>settings panel<\/section>/);
});

test("Your Loop controls keep play in the same position in every view", () => {
  const state = {
    catalog: { families: [{ name: "Group", styleId: "original", chords: [{ full_name: "C" }] }] },
    activeStyleId: "original", selectedFamilyIndex: 0, selectedChordIndex: 0,
    graph: { nodes: {}, headId: -1, selectedNodeId: -1 }, chordPickerMode: "change",
    savedLoopDraft: "loop", status: "", expandedNodeId: null, graphFullView: true, graphLoopOnly: false,
    settings: { midiPorts: [], midiEnabled: false, centralTone: "C", bpm: 96, timeSignature: "4/4", beatsPerChord: 4 },
  };
  const view = {
    auditionNotes: [], midiBackendActive: false, platformStatuses: [], storageMarkup: "",
    loopModeEdit: true, tonePopoverOpen: false, graphKeyboardOpen: false, progressionOpen: true,
    chordNotesOpen: false, performPlaying: false, performTracks: {}, canUndo: false, canRedo: false,
    voicingOpen: false,
    panels: { debug: "", settings: "", appMenu: "", perform: "", nodeTiming: "", savedLoops: "" },
  };

  const fullViewMarkup = buildWorkspaceMarkup(state, view);
  assert.match(fullViewMarkup, /<footer class="transport"[^>]*>[\s\S]*data-focus-key="play"/);
  assert.match(fullViewMarkup, /data-focus-key="graph-play"/);
  assert.equal([...fullViewMarkup.matchAll(/data-action="perform"/g)].length, 2);

  state.graphLoopOnly = true;
  const fullestViewMarkup = buildWorkspaceMarkup(state, view);
  assert.match(fullestViewMarkup, /data-focus-key="graph-play"/);
  assert.match(fullestViewMarkup, /<footer class="transport"[^>]*>[\s\S]*data-focus-key="play"/);
  assert.equal([...fullestViewMarkup.matchAll(/data-action="perform"/g)].length, 2);

  state.graphFullView = false;
  state.graphLoopOnly = false;
  const editorMarkup = buildWorkspaceMarkup(state, view);
  assert.match(editorMarkup, /data-focus-key="play"/);
  assert.match(editorMarkup, /data-focus-key="graph-play"/);
  assert.equal([...editorMarkup.matchAll(/data-action="perform"/g)].length, 2);
});

test("workspace marks the selected chord's loop and step and explains simultaneous loops", () => {
  const first = { id: 0, type: "chord-selection", chordName: "C", nextId: 1 };
  const selected = { id: 1, type: "chord-selection", chordName: "G", nextId: 0 };
  const parallel = { id: 2, type: "chord-selection", chordName: "Am", nextId: 2 };
  const state = {
    catalog: { families: [{ name: "Group", styleId: "original", chords: [{ full_name: "C" }] }] },
    activeStyleId: "original", selectedFamilyIndex: 0, selectedChordIndex: 0,
    graph: { nodes: { 0: first, 1: selected, 2: parallel }, headId: 0, headIds: [0, 2], selectedNodeId: 1 },
    chordPickerMode: "change", savedLoopDraft: "loop", status: "", expandedNodeId: null,
    settings: { midiPorts: [], midiEnabled: false, centralTone: "C", bpm: 96, timeSignature: "4/4", beatsPerChord: 4 },
  };
  const markup = buildWorkspaceMarkup(state, {
    auditionNotes: [], midiBackendActive: false, platformStatuses: [], storageMarkup: "",
    loopModeEdit: true, tonePopoverOpen: false, graphKeyboardOpen: false, progressionOpen: true,
    chordNotesOpen: false, performPlaying: false, performTracks: {}, canUndo: false, canRedo: false,
    voicingOpen: false,
    panels: { debug: "", settings: "", appMenu: "", perform: "", nodeTiming: "", savedLoops: "" },
  });
  assert.match(markup, /Loop 1 · step 2 selected · G/);
  assert.match(markup, /Loop 1 · plays simultaneously with other loops/);
  assert.match(markup, /Loop 2 · plays simultaneously with other loops/);
  assert.match(markup, /Parallel loops play simultaneously/);
  assert.match(markup, /aria-label="Loop 1, step 2, G, selected"[^>]*aria-current="step"/);
  assert.match(markup, /aria-label="Loop 2 chord steps"/);
});
