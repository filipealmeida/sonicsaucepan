import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const ports = await readFile(new URL("../src/midi-ports.ts", import.meta.url), "utf8");
const source = await readFile(new URL("../src/midi-controller.ts", import.meta.url), "utf8");
const javascript = compile(source).replace('"./midi-ports"', JSON.stringify(dataUrl(compile(ports))));
const { createMidiController } = await import(dataUrl(javascript));

function harness(overrides = {}) {
  const sent = [], timers = [], errors = [], updates = [], logs = [], states = [];
  const settings = { midiEnabled: true, midiPortId: "a", midiPorts: [{ id: "a", name: "Keyboard" }] };
  const output = { id: "a", name: " Keyboard ", send: (data) => sent.push(data) };
  const access = { outputs: new Map([["a", output]]), onstatechange: null };
  const options = {
    native: {}, navigator: { requestMIDIAccess: async () => access }, prefersNative: () => false,
    getSettings: () => settings, updatePorts: (ports) => updates.push(ports),
    log: (message) => logs.push(message), reportError: (error) => errors.push(error),
    reportAvailable() {}, connectionChanged: (status, message) => states.push({ status, message }),
    setTimeout: (callback, delay) => { timers.push({ callback, delay }); return 1; },
    ...overrides,
  };
  return { midi: createMidiController(options), access, sent, timers, errors, updates, logs, settings, states };
}

test("web MIDI refresh and timed notes preserve channels, velocity and note-off timing", async () => {
  const h = harness();
  assert.equal(await h.midi.refresh(), true);
  assert.deepEqual(h.updates[0], [{ id: "a", name: "Keyboard" }]);
  assert.equal(h.midi.backend, "web");
  assert.equal(h.states.at(-1).status, "connected");
  assert.equal(typeof h.access.onstatechange, "function");
  h.midi.sendTimedNotes([60, 64], 2, 500, 140, "Chord");
  assert.deepEqual(h.sent, [[0x91, 60, 127], [0x91, 64, 127]]);
  assert.equal(h.timers[0].delay, 420);
  h.timers[0].callback();
  assert.deepEqual(h.sent.slice(2), [[0x81, 60, 0], [0x81, 64, 0]]);
  assert.deepEqual(h.errors, []);
});

test("arpeggiated MIDI notes start in ascending sequence and get separate note-offs", async () => {
  const h = harness();
  await h.midi.refresh();
  h.midi.sendArpeggiatedNotes([60, 64, 67], 1, 900, 96, "C");
  assert.deepEqual(h.sent, [[0x90, 60, 96]]);
  assert.equal(h.timers[0].delay, 270);
  assert.deepEqual(h.timers.slice(1, 3).map((timer) => timer.delay), [300, 600]);
  h.timers[1].callback();
  assert.deepEqual(h.sent.slice(-1), [[0x90, 64, 96]]);
  h.timers[2].callback();
  assert.deepEqual(h.sent.slice(-1), [[0x90, 67, 96]]);
});

test("web MIDI retries unsupported options and distinguishes denied access", async () => {
  let calls = 0;
  const denied = harness({ navigator: { requestMIDIAccess: async () => { calls += 1; throw new Error("denied"); } } });
  assert.equal(await denied.midi.refresh(), false);
  assert.equal(calls, 1);
  assert.equal(denied.states.at(-1).status, "permission-denied");
  assert.match(denied.states.at(-1).message, /Allow MIDI/);

  const h = harness();
  const fallback = harness({ navigator: { requestMIDIAccess: async (options) => {
    if (options) throw new TypeError("options unsupported");
    return h.access;
  } } });
  assert.equal(await fallback.midi.refresh(), true);
});

test("Web MIDI announces permission pending until the user-approved access promise resolves", async () => {
  let grantAccess;
  const h = harness({
    navigator: {
      requestMIDIAccess: () => new Promise((resolve) => { grantAccess = resolve; }),
    },
  });
  const refresh = h.midi.refresh();
  await Promise.resolve();
  assert.equal(h.states.at(-1).status, "permission-pending");
  grantAccess(h.access);
  assert.equal(await refresh, true);
  assert.equal(h.states.at(-1).status, "connected");
});

test("Web MIDI unavailable, empty outputs, and disconnect/reconnect states are explicit", async () => {
  const unavailable = harness({ navigator: {} });
  assert.equal(await unavailable.midi.refresh(), false);
  assert.equal(unavailable.states.at(-1).status, "unavailable");

  const empty = harness({ navigator: { requestMIDIAccess: async () => ({ outputs: new Map(), onstatechange: null }) } });
  assert.equal(await empty.midi.refresh(), false);
  assert.equal(empty.states.at(-1).status, "no-outputs");

  const h = harness();
  await h.midi.refresh();
  h.access.outputs.clear();
  h.access.onstatechange();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.states.at(-1).status, "disconnected");
  h.access.outputs.set("a", { id: "a", name: "Keyboard", send() {} });
  h.access.onstatechange();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.states.at(-1).status, "connected");
});

test("native MIDI discovery and sending use the native bridge", async () => {
  const sent = [];
  let listener;
  const h = harness({
    prefersNative: () => true,
    native: {
      isSupported: async () => ({ supported: true }),
      listOutputs: async () => ({ ports: [{ id: "a", name: "" }] }),
      addListener: async (_event, callback) => { listener = callback; return { remove: async () => {} }; },
      send: async (payload) => { sent.push(payload); },
    },
  });
  assert.equal(await h.midi.refresh(), true);
  assert.deepEqual(h.updates[0], [{ id: "a", name: "MIDI a" }]);
  assert.equal(typeof listener, "function");
  h.midi.sendTimedNotes([60], 1, 200);
  await Promise.resolve();
  assert.deepEqual(sent, [{ portId: "a", data: [0x90, 60, 96] }]);
});

test("Web MIDI uses the transport timestamp for block notes and every arpeggio note", async ({ mock }) => {
  mock.method(performance, "now", () => 1000);
  const h = harness();
  const sent = [];
  h.access.outputs.get("a").send = (data, timestamp) => sent.push({ data, timestamp });
  await h.midi.refresh();
  const start = 1050;
  h.midi.sendTimedNotes([36], 2, 500, 96, "Bass", start);
  h.midi.sendArpeggiatedNotes([60, 64, 67], 1, 900, 96, "Chord", start);
  assert.deepEqual(sent.map((e) => e.timestamp), [start, start, start + 300, start + 600]);
  assert.equal(h.timers[0].delay, 470);
});

test("native MIDI delays transport note-ons as well as note-offs", async ({ mock }) => {
  mock.method(performance, "now", () => 1000);
  const sent = [];
  const h = harness({
    prefersNative: () => true,
    native: {
      isSupported: async () => ({ supported: true }),
      listOutputs: async () => ({ ports: [{ id: "a", name: "Keyboard" }] }),
      addListener: async () => ({ remove: async () => {} }),
      send: async (message) => { sent.push(message); },
    },
  });
  await h.midi.refresh();
  h.midi.sendTimedNotes([36], 3, 500, 96, "Bass", 1050);
  assert.equal(sent.length, 0);
  assert.deepEqual(h.timers.map((timer) => timer.delay), [50, 470]);
  h.timers[0].callback();
  assert.deepEqual(sent, [{ portId: "a", data: [0x92, 36, 96] }]);
  h.timers[1].callback();
  assert.deepEqual(sent[1], { portId: "a", data: [0x82, 36, 0] });
});
