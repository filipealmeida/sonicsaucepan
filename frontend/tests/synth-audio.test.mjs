import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/synth-audio.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { computeAccent, renderBassAudio, renderChordAudio, createChordOutput } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

const midiFrequency = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

function context() {
  const oscillators = [];
  const delays = [];
  const parameter = () => ({
    events: [],
    setValueAtTime(value, time) { this.events.push([value, time]); },
    linearRampToValueAtTime(value, time) { this.events.push([value, time]); },
    exponentialRampToValueAtTime(value, time) { this.events.push([value, time]); },
    setTargetAtTime(value, time, smoothing) { this.events.push([value, time, smoothing]); },
  });
  const node = () => ({ connections: [], connect(target) { this.connections.push(target); } });
  return {
    currentTime: 2, destination: {}, oscillators, delays, gains: [], filters: [],
    createGain() { const gain = { ...node(), gain: parameter() }; this.gains.push(gain); return gain; },
    createDelay: () => { const delay = { ...node(), delayTime: parameter() }; delays.push(delay); return delay; },
    createBiquadFilter() { const filter = { ...node(), frequency: parameter(), Q: parameter(), gain: parameter() }; this.filters.push(filter); return filter; },
    createOscillator: () => {
      const oscillator = { ...node(), frequency: parameter(), detune: parameter(), start(time) { this.started = time; }, stop(time) { this.stopped = time; } };
      oscillators.push(oscillator);
      return oscillator;
    },
  };
}

test("chord synthesis schedules layered voices and delay without humanization", () => {
  const audio = context();
  renderChordAudio(audio, [69, 72], "sawtooth", "delay", { sustainMs: 500, humanize: false });
  assert.equal(audio.oscillators.length, 8);
  assert.equal(audio.oscillators[0].frequency.events[0][0], 440);
  assert.equal(audio.oscillators[0].type, "sawtooth");
  assert.equal(audio.oscillators[3].type, "triangle");
  assert.equal(audio.oscillators[0].started, 2);
  assert.equal(audio.oscillators[0].stopped, 2.56);
  assert.equal(audio.delays[0].delayTime.events[0][0], 0.22);
});

test("arpeggio synthesis sorts voiced notes and spaces them across the chord duration", () => {
  const audio = context();
  renderChordAudio(audio, [72, 60, 67], "sine", "none", { sustainMs: 900, humanize: false, arpeggiate: true });
  assert.equal(audio.oscillators.length, 12);
  assert.deepEqual([
    audio.oscillators[0].frequency.events[0][0],
    audio.oscillators[4].frequency.events[0][0],
    audio.oscillators[8].frequency.events[0][0],
  ], [midiFrequency(60), midiFrequency(67), midiFrequency(72)]);
  assert.equal(audio.oscillators[0].started, 2);
  assert.equal(audio.oscillators[4].started, 2.3);
  assert.equal(audio.oscillators[8].started, 2.6);
  assert.equal(audio.oscillators[0].stopped, 2.33);
});

test("stacked chorus and delay use configured values together", () => {
  const audio = context();
  const rack = { chorusEnabled: true, chorusDepth: 20, delayEnabled: true, delayTime: 480, delayFeedback: 50, delayMix: 40 };
  renderChordAudio(audio, [69], "sine", "none", { humanize: false, layerWidth: 100, effectRack: rack });
  assert.equal(audio.delays[0].delayTime.events[0][0], 0.48);
  assert.equal(audio.oscillators[1].detune.events[0][0], 27);
  assert.ok(audio.gains.some((gain) => gain.gain.events[0]?.[0] === 0.5));
  assert.ok(audio.gains.some((gain) => gain.gain.events[0]?.[0] === 0.4));
});

test("performance filters run in series and switch independently", () => {
  const audio = context();
  const output = createChordOutput(audio);
  assert.deepEqual(audio.filters.map((filter) => filter.type), ["lowpass", "highpass", "bandpass", "notch", "lowshelf", "peaking", "highshelf"]);
  assert.equal(audio.gains[1].connections[0], audio.gains[4]);
  assert.equal(audio.gains[5].connections[0], audio.gains[8]);
  assert.equal(audio.gains[9].connections[0], audio.gains[12]);
  assert.equal(audio.gains[13].connections[0], audio.filters[4]);
  assert.equal(audio.filters[4].connections[0], audio.filters[5]);
  assert.equal(audio.filters[5].connections[0], audio.filters[6]);
  assert.equal(audio.filters[6].connections[0], audio.destination);
  output.setFilter("lowpass", true, 400, 6);
  assert.deepEqual(audio.filters[0].frequency.events.at(-1), [400, 2, 0.02]);
  assert.deepEqual(audio.filters[0].Q.events.at(-1), [6, 2, 0.02]);
  assert.deepEqual(audio.gains[2].gain.events.at(-1), [0, 2, 0.02]);
  assert.deepEqual(audio.gains[3].gain.events.at(-1), [1, 2, 0.02]);
  output.setFilter("highpass", true, 1500, 3);
  assert.deepEqual(audio.filters[1].frequency.events.at(-1), [1500, 2, 0.02]);
  assert.deepEqual(audio.filters[1].Q.events.at(-1), [3, 2, 0.02]);
  assert.deepEqual(audio.gains[6].gain.events.at(-1), [0, 2, 0.02]);
  assert.deepEqual(audio.gains[7].gain.events.at(-1), [1, 2, 0.02]);
  output.setFilter("bandpass", true, 2000, 1);
  output.setFilter("notch", true, 800, 1);
  assert.deepEqual(audio.filters[2].frequency.events.at(-1), [2000, 2, 0.02]);
  assert.deepEqual(audio.filters[3].frequency.events.at(-1), [800, 2, 0.02]);
  assert.deepEqual(audio.gains[11].gain.events.at(-1), [1, 2, 0.02]);
  assert.deepEqual(audio.gains[15].gain.events.at(-1), [1, 2, 0.02]);
  output.setFilter("lowpass", true, 400, 99);
  assert.deepEqual(audio.filters[0].Q.events.at(-1), [12, 2, 0.02]);
  output.setFilter("lowpass", false, 400, 6);
  assert.deepEqual(audio.gains[2].gain.events.at(-1), [1, 2, 0.02]);
  assert.deepEqual(audio.gains[3].gain.events.at(-1), [0, 2, 0.02]);
  assert.deepEqual(audio.gains[7].gain.events.at(-1), [1, 2, 0.02]);
});

test("equalizer updates all three chord bands live and clamps gain", () => {
  const audio = context();
  const output = createChordOutput(audio);
  output.setEqualizer({ low: -4, mid: 3, high: 20 });
  assert.deepEqual(audio.filters.slice(4).map((filter) => filter.frequency.events[0][0]), [200, 1000, 4000]);
  assert.deepEqual(audio.filters.slice(4).map((filter) => filter.gain.events.at(-1)), [[-4, 2, 0.02], [3, 2, 0.02], [12, 2, 0.02]]);
});

test("bass synthesis schedules sub and body voices; accents retain their beat behavior", () => {
  const audio = context();
  renderBassAudio(audio, [45], 1000, { humanize: false });
  assert.deepEqual(audio.oscillators.map((oscillator) => oscillator.type), ["sine", "triangle"]);
  assert.equal(audio.oscillators[0].frequency.events[0][0], 110);
  assert.equal(audio.oscillators[1].detune.events[0][0], 5);
  assert.equal(computeAccent(0, 4, 100), 1);
  assert.equal(computeAccent(2, 4, 100), 0.86);
  assert.equal(computeAccent(1, 4, 0), 1);
});

test("loop chords and bass use the same future onset despite time spent rendering other parts", () => {
  const audio = context();
  const options = { startTime: 2.05, humanize: false };
  renderChordAudio(audio, [60], "sine", "none", options);
  audio.currentTime = 2.015;
  renderBassAudio(audio, [36], 500, options);
  audio.currentTime = 2.03;
  renderChordAudio(audio, [67], "sine", "none", options);
  assert.deepEqual([audio.oscillators[0].started, audio.oscillators[4].started, audio.oscillators[6].started], [2.05, 2.05, 2.05]);
});
