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

test("metronome schedules swung clicks, disables swing for sub-beat chords and cancels its timer", () => {
  const state = {
    graph: { nodes: { 0: { id: 0 } } },
    settings: { bpm: 120, swing: 50, timeSignature: "6/8", metronomeEnabled: true, metronomeBeat: "eighth", metronomeSound: "click", drumsMidiChannel: 10, beatsPerChord: 4 },
  };
  const events = [];
  let callback;
  let delay;
  let cleared;
  const clock = createMetronomeClock({
    getState: () => state, isPlaying: () => true, primaryCursor: () => 0, audioContext: () => null,
    sendTimedNotes: (...args) => events.push(args),
    setTimeout: (next, ms) => { callback = next; delay = ms; return 42; },
    clearTimeout: (id) => { cleared = id; },
  });

  clock.start();
  assert.deepEqual(events[0], [[37], 10, 50, 112, "Metronome"]);
  assert.equal(delay, 312.5);
  callback();
  callback();
  callback();
  assert.deepEqual(events[3], [[37], 10, 50, 112, "Metronome"]);
  assert.equal(delay, 187.5);
  state.graph.nodes[0].beatsPerChordOverride = 0.5;
  callback();
  assert.equal(delay, 250);
  clock.stop();
  assert.equal(cleared, 42);
});

test("metronome reads tempo, spacing and signature while running", () => {
  const state = {
    graph: { nodes: { 0: { id: 0 } } },
    settings: { bpm: 120, swing: 0, timeSignature: "4/4", metronomeEnabled: false, metronomeBeat: "quarter", metronomeSound: "click", drumsMidiChannel: 10, beatsPerChord: 4 },
  };
  const events = [];
  let callback;
  let delay;
  const clock = createMetronomeClock({
    getState: () => state, isPlaying: () => true, primaryCursor: () => 0, audioContext: () => null,
    sendTimedNotes: (...args) => events.push(args),
    setTimeout: (next, ms) => { callback = next; delay = ms; return 1; }, clearTimeout: () => {},
  });
  clock.start();
  assert.equal(delay, 250);
  state.settings.bpm = 60;
  state.settings.metronomeEnabled = true;
  state.settings.metronomeBeat = "eighth";
  state.settings.timeSignature = "6/8";
  callback();
  assert.equal(delay, 500);
  assert.equal(events.length, 1);
  callback();
  callback();
  assert.deepEqual(events[2], [[37], 10, 50, 112, "Metronome"]);
  clock.stop();
});
