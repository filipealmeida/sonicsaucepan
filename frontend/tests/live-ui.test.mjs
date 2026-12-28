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
const { patchOpenModal, patchToneSlider } = await import(await moduleUrl("live-ui"));
const root = (elements) => ({ querySelector: (selector) => elements[selector] ?? null });

test("tempo slider patch updates values and undo availability without rebuilding", () => {
  const bpm = { value: "" };
  const label = { textContent: "" };
  const undo = { disabled: false };
  const redo = { disabled: false };
  patchToneSlider(root({
    '[data-tone-setting="bpm"]': bpm, "[data-key-tempo-bpm]": label,
    "[data-action='undo']": undo, "[data-action='redo']": redo,
  }), { settings: { bpm: 120, centralTone: "C", timeSignature: "4/4", swing: 0, humanizeAmount: 0, accentStrength: 100, layerWidth: 50 } }, true, true, false);
  assert.equal(bpm.value, "120");
  assert.equal(label.textContent, "120 BPM");
  assert.equal(undo.disabled, false);
  assert.equal(redo.disabled, true);
});

test("open modal patches escaped MIDI options and preserves the focused chord draft", () => {
  const midiPort = { innerHTML: "", value: "", disabled: false };
  const input = { value: "editing", disabled: false };
  const preview = { textContent: "" };
  const node = { id: 0, chordName: "C", customChordEnabled: true, customChordRawInput: "C E G" };
  const state = {
    status: "ready", savedLoopDraft: "",
    graph: { nodes: { 0: node }, selectedNodeId: 0 }, nodeTimingModalNodeId: 0,
    settings: { showPanel: true, showNodeTimingPanel: true, centralTone: "C", midiEnabled: true, midiPorts: [{ id: 'a"b', name: "<port>" }], midiPortId: 'a"b' },
  };
  const oldDocument = globalThis.document;
  globalThis.document = { activeElement: input };
  try {
    const pending = patchOpenModal(root({
      "select[data-setting='midi-port']": midiPort,
      "input[data-node-timing-input='custom-chord']": input,
      "[data-node-timing-custom-preview]": preview,
    }), state, () => "D F A", false, 0);
    assert.equal(pending, false);
    assert.match(midiPort.innerHTML, /value="a&quot;b">&lt;port&gt;/);
    assert.equal(midiPort.value, 'a"b');
    assert.equal(input.value, "editing");
    assert.equal(preview.textContent, "D F A");
  } finally {
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
  }
});
