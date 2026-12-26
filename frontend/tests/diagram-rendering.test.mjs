import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const names = ["chord-catalog", "chord-diagrams", "html", "diagram-rendering"];
const sources = await Promise.all(names.map((name) => readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8")));
let renderer = compile(sources[3]);
for (let index = 0; index < 3; index += 1) {
  renderer = renderer.replace(`"./${names[index]}"`, JSON.stringify(dataUrl(compile(sources[index]))));
}
const { pianoDiagram, pianoVoicingDiagram, guitarDiagram } = await import(dataUrl(renderer));

test("piano rendering marks the root and escapes note labels", () => {
  const markup = pianoDiagram([0, 4], ["<C>", "E"], 0);
  assert.match(markup, /aria-label="Piano octave: &lt;C&gt;, E; root &lt;C&gt;"/);
  assert.match(markup, /piano-white active root/);
  assert.match(markup, /<small>root<\/small><span>&lt;C&gt;<\/span>/);
});

test("voicing and guitar rendering retain accessible descriptions and fret markers", () => {
  assert.match(pianoVoicingDiagram([60, 64, 67], [0, 4, 7], ["C", "E", "G"], 0), /Suggested piano voicing: C4, E4, G4/);
  const guitar = guitarDiagram([null, 3, 2, 0, 1, 0], [0, 4, 7], ["C", "E", "G"]);
  assert.match(guitar, /Guitar shape, strings 6 to 1: muted, fret 3, fret 2, open, fret 1, open/);
  assert.match(guitar, /class="guitar-nut"|guitar-fret guitar-nut/);
});
