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
const { bindDiagramPlayback, pianoDiagram, pianoVoicingDiagram, guitarDiagram } = await import(dataUrl(renderer));

test("piano rendering marks the root and escapes note labels", () => {
  const markup = pianoDiagram([0, 4], ["<C>", "E"], 0);
  assert.match(markup, /aria-label="Piano octave: &lt;C&gt;, E; root &lt;C&gt;"/);
  assert.match(markup, /piano-white active root/);
  assert.match(markup, /<small>root<\/small><span>&lt;C&gt;<\/span>/);
  assert.match(markup, /data-play-midi="60" aria-label="Play &lt;C&gt;4"/);
  assert.match(markup, /data-play-midi="61" aria-label="Play C#4"/);
});

test("voicing and guitar rendering retain accessible descriptions and fret markers", () => {
  assert.match(pianoVoicingDiagram([60, 64, 67], [0, 4, 7], ["C", "E", "G"], 0), /Piano voicing: C4, E4, G4/);
  const guitar = guitarDiagram([null, 3, 2, 0, 1, 0], [0, 4, 7], ["C", "E", "G"]);
  assert.match(guitar, /Guitar shape, strings 6 to 1: muted, fret 3, fret 2, open, fret 1, open/);
  assert.match(guitar, /class="guitar-nut"|guitar-fret guitar-nut/);
  assert.match(guitar, /data-play-midi="48" aria-label="Play C3 on string 5, fret 3"/);
  assert.match(guitar, /data-play-midi="40" aria-label="Play E2 on string 6, open"/);
});

test("guitar fret hit areas play the pitch at each visible position, including shifted and muted strings", () => {
  const controls = (shape) => [...guitarDiagram(shape, [0, 4, 7], ["C", "E", "G"]).matchAll(
    /data-play-midi="(\d+)" aria-label="Play ([^"]+)"[^>]*><rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g,
  )].map(([, midi, label, x, y, width, height]) => ({ midi: Number(midi), label, x: Number(x), y: Number(y), width: Number(width), height: Number(height) }));
  const firstPosition = controls([null, 3, 2, 0, 1, 0]);
  assert.equal(firstPosition.length, 36);
  assert.deepEqual(firstPosition.slice(0, 6), [
    { midi: 40, label: "E2 on string 6, open", x: 21.5, y: 10, width: 27, height: 34 },
    ...[1, 2, 3, 4, 5].map((fret, index) => ({
      midi: 40 + fret, label: `${["F2", "F#2", "G2", "G#2", "A2"][index]} on string 6, fret ${fret}`,
      x: 21.5, y: 44 + index * 32, width: 27, height: 32,
    })),
  ]);
  assert.equal(firstPosition.find((control) => control.label === "C3 on string 5, fret 3")?.midi, 48);
  const shifted = controls([8, 10, 10, 9, 8, 8]);
  assert.equal(shifted[0].midi, 40);
  assert.equal(shifted[1].label, "C3 on string 6, fret 8");
  assert.equal(shifted[1].midi, 48);
  assert.equal(shifted[5].label, "E3 on string 6, fret 12");
});

test("diagram controls play their MIDI pitch on click and guitar keys", () => {
  const handlers = {};
  const control = {
    dataset: { playMidi: "60" },
    closest: () => null,
    getAttribute: () => "button",
    addEventListener: (event, handler) => { handlers[event] = handler; },
  };
  const mutedStringHandlers = {};
  const mutedString = {
    dataset: { playMidi: "40" },
    closest: () => null,
    getAttribute: () => "button",
    addEventListener: (event, handler) => { mutedStringHandlers[event] = handler; },
  };
  const played = [];
  bindDiagramPlayback({ querySelectorAll: () => [control, mutedString] }, (midi) => played.push(midi));
  handlers.click();
  mutedStringHandlers.click();
  let prevented = false;
  handlers.keydown({ key: " ", preventDefault: () => { prevented = true; } });
  assert.deepEqual(played, [60, 40, 60]);
  assert.equal(prevented, true);
});
