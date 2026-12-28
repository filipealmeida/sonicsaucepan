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
const { createMetronomeClock } = await import(await moduleUrl("metronome-clock"));

test("metronome follows supplied transport positions and timestamps, including compound accents", () => {
  const state = {
    graph: { nodes: { 0: { id: 0 } } },
    settings: { bpm: 120, swing: 50, timeSignature: "6/8", metronomeEnabled: true, metronomeBeat: "eighth", metronomeSound: "click", drumsMidiChannel: 10, beatsPerChord: 4 },
  };
  const events = [];
  const clock = createMetronomeClock({
    getState: () => state, isPlaying: () => true, audioContext: () => null,
    sendTimedNotes: (...args) => events.push(args),
  });

  clock.step(0, 3);
  assert.deepEqual(events[0], [[37], 10, 50, 112, "Metronome", 3]);
  clock.step(1, 3.3125);
  clock.step(2, 3.625);
  clock.step(3, 3.8125);
  assert.deepEqual(events[3], [[37], 10, 50, 112, "Metronome", 3.8125]);
  state.graph.nodes[0].beatsPerChordOverride = 0.5;
  clock.step(4, 4);
  assert.deepEqual(events[4], [[42], 10, 50, 82, "Metronome", 4]);
});

test("rhythm sound, spacing and signature change live without restarting the bar", () => {
  const state = {
    graph: { nodes: { 0: { id: 0 } } },
    settings: { bpm: 120, swing: 0, timeSignature: "4/4", metronomeEnabled: false, metronomeBeat: "quarter", metronomeSound: "click", drumsMidiChannel: 10, beatsPerChord: 4 },
  };
  const events = [];
  let playing = true;
  const clock = createMetronomeClock({
    getState: () => state, isPlaying: () => playing, audioContext: () => null,
    sendTimedNotes: (...args) => events.push(args),
  });
  clock.step(0, 0);
  assert.equal(events.length, 0);
  state.settings.metronomeEnabled = true;
  clock.step(1, 0.25);
  assert.equal(events.length, 0, "quarter clicks must not play at an offbeat");
  state.settings.metronomeBeat = "eighth";
  state.settings.timeSignature = "6/8";
  clock.step(2, 0.5);
  assert.equal(events.length, 1);
  clock.step(3, 0.75);
  assert.deepEqual(events[1], [[37], 10, 50, 112, "Metronome", 0.75]);
  state.settings.metronomeSound = "backbeat";
  clock.step(4, 1);
  assert.deepEqual(events[2], [[42], 10, 50, 70, "Drums", 1]);
  playing = false;
  clock.step(6, 1.5);
  assert.equal(events.length, 3);
});
