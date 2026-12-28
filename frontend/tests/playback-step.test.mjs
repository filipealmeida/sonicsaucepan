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
const { currentPerformStepBeats, performStep } = await import(await moduleUrl("playback-step"));
const track = () => ({ headId: 0, pulseColorIndex: 0, cursorNodeId: null, stepCount: 0, beatWithinChord: 0, currentChordSteps: 1, transition: null });
const node = (id, nextId) => ({ id, nextId, type: "chord-selection", chordName: "C" });
const state = {
  graph: { nodes: { 0: node(0, 1), 1: node(1, 0) }, headId: 0 },
  catalog: { families: [{ chords: [{ full_name: "C", root: "C", intervals: [1, 5, 8] }] }] },
  settings: { bpm: 120, swing: 0, beatsPerChord: 2, accentStrength: 100, humanizeAmount: 0, layerWidth: 58, bassEnabled: true, bassPreset: "oom-pah" },
};

test("track steps advance at chord boundaries and schedule the bass pattern", () => {
  const t = track(), chords = [], bass = [];
  const options = {
    updatePlayingSteps() {}, syncSelectionToNode: (...args) => chords.push(args),
    playBassNotes: (notes) => bass.push(notes), reducedMotion: false, now: () => 100,
  };
  performStep(t, state, options);
  assert.equal(t.cursorNodeId, 0);
  assert.deepEqual(bass[0], [36]);
  assert.equal(chords[0][2].sustainMs, 920);
  t.stepCount++;
  performStep(t, state, options);
  assert.deepEqual(bass[1], [43]);
  assert.equal(chords.length, 1);
  t.stepCount++;
  performStep(t, state, options);
  assert.equal(t.cursorNodeId, 1);
  assert.deepEqual(t.transition, { fromId: 0, toId: 1, startMs: 100 });
  assert.equal(chords.length, 2);
});

test("arpeggio mode is forwarded for loop chords without changing the block default", () => {
  const t = track(), chordOptions = [];
  const arpeggiated = { ...state, settings: { ...state.settings, chordPlaybackStyle: "arpeggio" } };
  performStep(t, arpeggiated, {
    updatePlayingSteps() {}, syncSelectionToNode: (_id, _status, options) => chordOptions.push(options),
    playBassNotes() {}, reducedMotion: true, now: () => 0,
  });
  assert.equal(chordOptions[0].arpeggiate, true);

  const blockTrack = track();
  performStep(blockTrack, state, {
    updatePlayingSteps() {}, syncSelectionToNode: (_id, _status, options) => chordOptions.push(options),
    playBassNotes() {}, reducedMotion: true, now: () => 0,
  });
  assert.equal(chordOptions[1].arpeggiate, false);
});

test("step spacing uses node durations in beats, independent of the track's local swing phase", () => {
  const t = track();
  const swing = { ...state, settings: { ...state.settings, swing: 50 } };
  assert.equal(currentPerformStepBeats(t, swing), 1);
  t.stepCount = 1;
  assert.equal(currentPerformStepBeats(t, swing), 1);
  const subBeat = { ...swing, settings: { ...swing.settings, beatsPerChord: 0.25 } };
  assert.equal(currentPerformStepBeats(t, subBeat), 0.25);
});

test("bass voicing applies on both chord boundaries and later pattern beats", () => {
  const t = track(), bass = [];
  const voiced = { ...state, settings: { ...state.settings, bassVoicing: { mode: "note", pointer: 43, octaves: 0 } } };
  const options = { updatePlayingSteps() {}, syncSelectionToNode() {}, playBassNotes: (notes) => bass.push(notes), reducedMotion: true, now: () => 0 };
  performStep(t, voiced, options);
  t.beatWithinChord = 1;
  performStep(t, voiced, options);
  assert.deepEqual(bass, [[48], [55]]);
});
