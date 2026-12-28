import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/metronome-audio.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { playMetronomeClick, playMetronomeDrums } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

function audioContext() {
  const events = [];
  const param = (name) => ({
    setValueAtTime: (value, time) => events.push([name, value, time]),
    exponentialRampToValueAtTime: () => {},
  });
  const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {} });
  return {
    events, currentTime: 3, sampleRate: 100, destination: {},
    createOscillator: () => ({ ...node(), frequency: param("oscillator") }),
    createGain: () => ({ ...node(), gain: param("gain") }),
    createBiquadFilter: () => ({ ...node(), frequency: param("filter") }),
    createBufferSource: node,
    createBuffer: (_, length, sampleRate) => ({ sampleRate, getChannelData: () => new Float32Array(length) }),
  };
}

test("metronome click schedules the accented and unaccented frequencies", () => {
  const context = audioContext();
  playMetronomeClick(context, true);
  playMetronomeClick(context, false);
  assert.deepEqual(context.events.filter(([kind]) => kind === "oscillator"), [
    ["oscillator", 1320, 3], ["oscillator", 880, 3],
  ]);
});

test("half-time drum pattern places kick and snare at their bar positions", () => {
  const context = audioContext();
  playMetronomeDrums(context, "half-time", "6/8", 0, false);
  playMetronomeDrums(context, "half-time", "6/8", 3, false);
  assert.deepEqual(context.events.filter(([kind]) => kind === "oscillator" || kind === "filter"), [
    ["oscillator", 150, 3], ["filter", 1000, 3],
  ]);
});

test("clicks and every instrument in a drum hit use the supplied shared onset", () => {
  const context = audioContext();
  playMetronomeClick(context, true, 3.05);
  context.currentTime = 3.01;
  playMetronomeDrums(context, "funk", "4/4", 2, true, 3.05);
  assert.ok(context.events.length > 4);
  assert.ok(context.events.every(([, , time]) => time === 3.05));
});
