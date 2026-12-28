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
const { createMetronomeClock } = await import(await moduleUrl("metronome-clock"));
const { performStep } = await import(await moduleUrl("playback-step"));

function harness({ heads = [0, 1], settings = {}, workMs = 0, prepareAudio = true } = {}) {
  const state = {
    graph: { nodes: Object.fromEntries(heads.map((id) => [id, { id, nextId: id, chordName: "C" }])), headId: heads[0] ?? -1, headIds: heads },
    catalog: { families: [{ chords: [{ full_name: "C", root: "C", intervals: [1, 5, 8] }] }] },
    settings: {
      bpm: 120, swing: 0, beatsPerChord: 4, metronomeEnabled: true,
      metronomeBeat: "quarter", metronomeSound: "click", timeSignature: "4/4", drumsMidiChannel: 10,
      bassEnabled: true, bassPreset: "stride", humanizeAmount: 0, accentStrength: 100,
      ...settings,
    },
  };
  const timers = new Map(), events = [], statuses = [];
  let now = 0, nextId = 0;
  const metronome = createMetronomeClock({
    getState: () => state, isPlaying: () => controller.playing, audioContext: () => null,
    sendTimedNotes: (notes, _channel, _duration, _velocity, _label, time) => events.push({ kind: "rhythm", notes, time }),
  });
  const controller = createPlaybackController({
    getState: () => state, prepareAudio: () => prepareAudio,
    onStart: () => {}, onStop: () => {}, updatePlayingSteps: () => {},
    performStep: (track, startTime) => {
      events.push({ kind: "step", head: track.headId, step: track.stepCount, time: startTime });
      performStep(track, state, {
        updatePlayingSteps() {}, reducedMotion: true, now: () => now, startTime,
        syncSelectionToNode: (node, _status, options) => events.push({ kind: "chord", head: track.headId, node, time: options.startTime }),
        playBassNotes: (notes, _beatMs, options) => {
          if (notes.length) events.push({ kind: "bass", head: track.headId, notes, time: options.startTime });
        },
      });
      now += workMs;
    },
    metronome, audioTime: () => now / 1000,
    setStatus: (status) => statuses.push(status),
    setTimeout: (callback, delay) => { const id = ++nextId; timers.set(id, { callback, at: now + delay, delay }); return id; },
    clearTimeout: (id) => timers.delete(id),
  });
  const advance = (count, lateness = 0) => {
    for (let i = 0; i < count; i++) {
      assert.equal(timers.size, 1, "all parts must share one timer");
      const [id, timer] = timers.entries().next().value;
      timers.delete(id);
      now = Math.max(now, timer.at + lateness);
      timer.callback();
    }
  };
  return { state, controller, timers, events, statuses, advance };
}

test("loops, bass and rhythm share exact onsets without accumulating callback or rendering delay", () => {
  const h = harness({ workMs: 8 });
  h.controller.toggle();
  h.advance(8 * 64, 12);
  const expected = Array.from({ length: 65 }, (_, i) => 0.15 + i * 0.5);
  for (const head of [0, 1]) {
    assert.deepEqual(h.events.filter((e) => e.kind === "step" && e.head === head).map((e) => e.time), expected);
    assert.deepEqual(h.events.filter((e) => e.kind === "bass" && e.head === head).map((e) => e.time), expected);
  }
  assert.deepEqual(h.events.filter((e) => e.kind === "rhythm").map((e) => e.time), expected);
  h.controller.toggle();
  assert.equal(h.timers.size, 0);
  assert.equal(h.controller.playing, false);
  assert.deepEqual(h.statuses, ["Playing loop", "Loop paused"]);
});

test("live graph edits preserve existing phase and new loops wait for the next shared beat", () => {
  const h = harness({ heads: [0] });
  h.controller.start();
  h.advance(2);
  h.state.graph.nodes[2] = { id: 2, nextId: 0, chordName: "C" };
  h.state.graph.nodes[0].nextId = 2;
  h.state.graph.nodes[1] = { id: 1, nextId: 1, chordName: "C" };
  h.state.graph.headIds.push(1);
  h.controller.syncTracks();
  assert.equal(h.events.filter((e) => e.head === 1).length, 0);
  assert.equal(h.controller.tracks[0].cursorNodeId, 0);
  h.advance(6);
  assert.deepEqual(h.events.filter((e) => e.kind === "step").slice(-2), [
    { kind: "step", head: 0, step: 1, time: 0.65 },
    { kind: "step", head: 1, step: 0, time: 0.65 },
  ]);
  h.advance(24);
  assert.equal(h.controller.tracks[0].cursorNodeId, 2);
  h.state.graph.headIds = [0];
  delete h.state.graph.nodes[1];
  h.controller.syncTracks();
  const oldCount = h.events.filter((e) => e.head === 1).length;
  h.advance(8);
  assert.equal(h.events.filter((e) => e.head === 1).length, oldCount);
  h.state.graph.headIds = [];
  h.state.graph.headId = -1;
  h.state.graph.nodes = {};
  h.controller.syncTracks();
  assert.equal(h.controller.playing, false);
  assert.equal(h.timers.size, 0);
});

test("bass and rhythm toggles resume at the running beat and bar position", () => {
  const h = harness({ heads: [0], settings: { bassEnabled: false, metronomeEnabled: false } });
  h.controller.start();
  h.advance(10);
  h.state.settings.bassEnabled = true;
  h.state.settings.metronomeEnabled = true;
  h.advance(6);
  assert.deepEqual(h.events.filter((e) => e.kind === "bass"), [
    { kind: "bass", head: 0, notes: [36], time: 1.15 },
  ]);
  assert.deepEqual(h.events.filter((e) => e.kind === "rhythm"), [
    { kind: "rhythm", notes: [42], time: 1.15 },
  ]);
  h.state.settings.metronomeEnabled = false;
  h.state.settings.bassEnabled = false;
  h.advance(8);
  h.state.settings.metronomeEnabled = true;
  h.state.settings.bassEnabled = true;
  h.advance(8);
  assert.deepEqual(h.events.filter((e) => e.kind === "rhythm").at(-1), { kind: "rhythm", notes: [37], time: 2.15 });
  assert.equal(h.events.filter((e) => e.kind === "bass").at(-1).time, 2.15);
});

test("mixed sub-beat loops follow global swing and live tempo changes without phase drift", () => {
  const h = harness({ heads: [0, 1, 2], settings: { swing: 50, metronomeBeat: "eighth" } });
  h.state.graph.nodes[1].beatsPerChordOverride = 0.125;
  h.state.graph.nodes[2].beatsPerChordOverride = 0.5;
  h.controller.start();
  h.advance(16);
  assert.deepEqual(h.events.filter((e) => e.kind === "step" && e.head === 0).map((e) => e.time), [0.15, 0.775, 1.15]);
  const rhythm = h.events.filter((e) => e.kind === "rhythm").map((e) => e.time);
  assert.deepEqual(rhythm, [0.15, 0.4625, 0.775, 0.9625, 1.15]);
  for (const head of [1, 2]) {
    const times = h.events.filter((e) => e.kind === "step" && e.head === head).map((e) => e.time);
    assert.ok(rhythm.every((time) => times.includes(time)));
  }
  h.state.settings.bpm = 60;
  h.state.settings.swing = 0;
  h.advance(16);
  for (const time of [2.103125, 3.103125]) {
    const parts = h.events.filter((e) => Math.abs(e.time - time) < 1e-9);
    assert.equal(parts.filter((e) => e.kind === "step").length, 3);
    assert.equal(parts.filter((e) => e.kind === "rhythm").length, 1);
  }
});

test("a 100 ms interaction delay does not shift fast notes or the shared rhythm", () => {
  const h = harness({ heads: [0], settings: { bpm: 240, beatsPerChord: 0.125, metronomeBeat: "eighth" } });
  h.controller.start();
  h.advance(1, 100);
  h.advance(15);
  const steps = h.events.filter((e) => e.kind === "step");
  const rhythm = h.events.filter((e) => e.kind === "rhythm");
  assert.equal(steps.length, 17);
  assert.equal(rhythm.length, 5);
  const start = steps[0].time;
  steps.forEach((event, i) => assert.ok(Math.abs(event.time - (start + i * 0.03125)) < 1e-9));
  rhythm.forEach((event, i) => assert.ok(Math.abs(event.time - (start + i * 0.125)) < 1e-9));
});

test("a long scheduler stall rebases every part together without a catch-up burst", () => {
  const h = harness();
  h.controller.start();
  h.advance(1, 1000);
  assert.ok([...h.timers.values()][0].delay > 0);
  h.advance(7);
  const parts = h.events.filter((e) => e.kind === "step" && e.step === 1);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].time, parts[1].time);
  assert.equal(h.events.filter((e) => e.kind === "rhythm").at(-1).time, parts[0].time);
});

test("failed audio preparation, empty graphs and stopped graph edits never schedule playback", () => {
  for (const args of [{ prepareAudio: false }, { heads: [] }]) {
    const h = harness(args);
    h.controller.toggle();
    h.controller.syncTracks();
    assert.equal(h.controller.playing, false);
    assert.equal(h.events.length, 0);
    assert.equal(h.timers.size, 0);
    assert.deepEqual(h.statuses, []);
  }
  const h = harness();
  h.controller.start();
  h.advance(8);
  h.controller.start();
  assert.deepEqual(h.events.filter((e) => e.kind === "step").slice(-2).map((e) => e.step), [0, 0]);
  assert.equal(h.timers.size, 1);
  h.controller.stop();
  h.controller.syncTracks();
  assert.equal(h.timers.size, 0);
});
