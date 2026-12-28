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
const { createPlaybackController } = await import(await moduleUrl("playback-controller"));

test("playback schedules each track, synchronizes graph heads and cancels timers", () => {
  const state = {
    graph: { nodes: { 0: { id: 0 }, 1: { id: 1 } }, headId: 0, headIds: [0] },
    settings: { bpm: 120, swing: 0, beatsPerChord: 4, metronomeEnabled: true },
  };
  const timers = new Map();
  const cleared = [];
  const steps = [];
  const statuses = [];
  let nextId = 0;
  let starts = 0;
  let stops = 0;
  const controller = createPlaybackController({
    getState: () => state, isEditing: () => true, prepareAudio: () => true,
    onStart: () => {}, onStop: () => {}, updatePlayingSteps: () => {},
    performStep: (track) => { track.cursorNodeId ??= track.headId; steps.push([track.headId, track.stepCount]); },
    metronome: { start: () => { starts += 1; }, stop: () => { stops += 1; } },
    setStatus: (status) => statuses.push(status),
    setTimeout: (callback, delay) => { const id = ++nextId; timers.set(id, { callback, delay }); return id; },
    clearTimeout: (id) => { cleared.push(id); timers.delete(id); },
  });
  controller.toggle();
  assert.equal(controller.playing, true);
  assert.equal(starts, 1);
  assert.equal(timers.get(1).delay, 500);
  timers.get(1).callback();
  assert.deepEqual(steps, [[0, 0], [0, 1]]);
  state.graph.headId = 1;
  state.graph.headIds = [1];
  controller.syncTracks();
  assert.deepEqual(Object.keys(controller.tracks), ["1"]);
  assert.ok(cleared.includes(2));
  assert.deepEqual(steps.at(-1), [1, 0]);
  controller.toggle();
  assert.equal(controller.playing, false);
  assert.ok(cleared.includes(3));
  assert.equal(stops, 2);
  assert.deepEqual(statuses, ["Playing loop", "Loop paused"]);
});

test("playback does not start when audio preparation fails", () => {
  const statuses = [];
  const controller = createPlaybackController({
    getState: () => ({ graph: { headId: 0, nodes: { 0: { id: 0 } } }, settings: { metronomeEnabled: false } }),
    isEditing: () => true, prepareAudio: () => false, onStart: () => assert.fail(),
    onStop: () => {}, updatePlayingSteps: () => {}, performStep: () => assert.fail(),
    metronome: { start: () => assert.fail(), stop: () => {} }, setStatus: (status) => statuses.push(status),
    setTimeout: () => assert.fail(), clearTimeout: () => assert.fail(),
  });

  controller.toggle();
  assert.equal(controller.playing, false);
  assert.deepEqual(statuses, []);
});

test("playback reads tempo, swing and chord duration when scheduling subsequent steps", () => {
  const state = {
    graph: { nodes: { 0: { id: 0 } }, headId: 0 },
    settings: { bpm: 120, swing: 0, beatsPerChord: 4, metronomeEnabled: false },
  };
  let callback;
  const delays = [];
  const controller = createPlaybackController({
    getState: () => state, isEditing: () => true, prepareAudio: () => true,
    onStart: () => {}, onStop: () => {}, updatePlayingSteps: () => {},
    performStep: (track) => { track.cursorNodeId = 0; },
    metronome: { start: () => {}, stop: () => {} }, setStatus: () => {},
    setTimeout: (next, delay) => { callback = next; delays.push(delay); return delays.length; },
    clearTimeout: () => {},
  });
  controller.toggle();
  state.settings.bpm = 60;
  state.settings.swing = 50;
  callback();
  state.graph.nodes[0].beatsPerChordOverride = 0.5;
  callback();
  assert.deepEqual(delays, [500, 750, 500]);
  assert.equal(controller.playing, true);
  controller.stop();
});
