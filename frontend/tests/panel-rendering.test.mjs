import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const cache = new Map();
async function moduleUrl(name) {
  if (cache.has(name)) return cache.get(name);
  const source = await readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
  let code = compile(source);
  for (const match of [...code.matchAll(/from "(\.\/[^"]+)"/g)]) {
    code = code.replace(`"${match[1]}"`, JSON.stringify(await moduleUrl(match[1].slice(2))));
  }
  const url = dataUrl(code);
  cache.set(name, url);
  return url;
}
const { buildAppMenuPanel, buildPerformPanel, buildSavedLoopsPanel, buildDebugFooter } = await import(await moduleUrl("panel-rendering"));
const state = {
  catalog: { families: [] }, activeStyleId: "missing", status: "<status>",
  graph: { nodes: {}, headId: -1 }, savedLoops: [], savedLoopDraft: '"draft"',
  savedLoopSelectedId: null, savedLoopsPage: 0, debugLogs: ["<log>"],
  settings: { showAppMenuPanel: true, showPerformPanel: true, showSavedLoopsPanel: true, debugFooterEnabled: true, debugFooterCollapsed: false, waveform: "triangle", chordPlaybackStyle: "block", bassPreset: "root", effects: "none" },
};

test("menu and sound panels preserve controls and hide duplicated status", () => {
  const menu = buildAppMenuPanel(state, [{ id: "original", name: "Original" }]);
  assert.match(menu, /aria-label="App menu"/);
  assert.match(menu, /Unavailable: missing/);
  assert.match(menu, /data-app-menu-setting="chord-style"/);
  assert.match(menu, /data-app-menu-action="reset-all" type="button">Reset All<\/button>/);
  assert.doesNotMatch(menu, /&lt;status&gt;/);
  assert.doesNotMatch(menu, /class="panel-feedback"/);
  const sound = buildPerformPanel(state, '<p data-storage-notice>warning</p>');
  assert.match(sound, /aria-label="Sound"/);
  assert.match(sound, /data-perform-setting="waveform"/);
  assert.match(sound, /data-perform-setting="chord-playback-style"/);
  assert.match(sound, /Global waveform/);
  assert.match(sound, /A chord effects override replaces the entire rack/);
  const effectsPosition = sound.indexOf('aria-label="Global chord effects rack"');
  assert.ok(effectsPosition >= 0);
  for (const control of ["waveform", "bass-preset", "metronome-sound", "metronome-beat"]) {
    const position = sound.indexOf(`data-perform-setting="${control}"`);
    assert.ok(position >= 0 && position < effectsPosition);
  }
  assert.match(sound, /data-storage-notice/);
  assert.doesNotMatch(sound, /&lt;status&gt;/);
  assert.doesNotMatch(sound, /class="panel-feedback"/);
});

test("saved-loop and debug panels retain empty-state and escaping contracts", () => {
  const loops = buildSavedLoopsPanel(state, "", true);
  assert.match(loops, /No saved loops yet/);
  assert.match(loops, /Unsaved changes/);
  assert.match(loops, /sound and effects, voicing, metronome and MIDI settings/);
  assert.doesNotMatch(loops, /Clear Workspace/);
  assert.match(loops, /value="&quot;draft&quot;"/);
  const failedSave = buildSavedLoopsPanel({
    ...state,
    status: 'Save cancelled. The saved loop "<loop>" was not overwritten.',
  }, "", true);
  assert.match(failedSave, /class="saved-loop-error" role="alert"/);
  assert.match(failedSave, /&quot;&lt;loop&gt;&quot;/);
  const debug = buildDebugFooter(state, ["<summary>"], '"input"');
  assert.match(debug, /&lt;summary&gt;/);
  assert.match(debug, /&lt;log&gt;/);
  assert.match(debug, /value="&quot;input&quot;"/);
});
