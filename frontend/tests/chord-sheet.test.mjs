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
const { diagramNotes, buildChordSheet } = await import(await moduleUrl("chord-sheet"));

test("chord sheet renders escaped loop details and custom chord diagrams", () => {
  const node = { id: 0, type: "chord-selection", chordName: "C", nextId: 0, muted: true, customChordEnabled: true, customChordRawInput: "C E G" };
  const state = {
    graph: { nodes: { 0: node }, headId: 0, selectedNodeId: 0 },
    catalog: { families: [] }, savedLoopDraft: "<my_loop>",
    settings: { centralTone: "C", bpm: 120, timeSignature: "4/4", beatsPerChord: 4 },
  };
  assert.deepEqual(diagramNotes(state, node), { notes: [0, 4, 7], names: ["C", "E", "G"], root: null, midi: [60, 64, 67] });
  const markup = buildChordSheet(state);
  assert.match(markup, /id="chord-sheet-title">&lt;my loop&gt;/);
  assert.match(markup, /4 beats · muted/);
  assert.match(markup, /<h4>Piano<\/h4>/);
  assert.match(markup, /<h4>Guitar<\/h4>/);
  node.customChordRawInput = "bad";
  assert.match(buildChordSheet(state), /Notes are unavailable/);
  state.graph = { nodes: {}, headId: -1, selectedNodeId: -1 };
  assert.equal(buildChordSheet(state), null);
});
