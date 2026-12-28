import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const catalog = await readFile(new URL("../src/chord-catalog.ts", import.meta.url), "utf8");
const source = await readFile(new URL("../src/chord-playback.ts", import.meta.url), "utf8");
const javascript = compile(source).replace('"./chord-catalog"', JSON.stringify(dataUrl(compile(catalog))));
const { parseNodeCustomChord, chordToMidi, chordTonesFromIntervals, computeBassNotes, computeBassNotesFromRootMidi, voiceChord } = await import(dataUrl(javascript));

test("custom notes transpose with the key while invalid input is rejected", () => {
  const node = { customChordEnabled: true, customChordRawInput: "C E G", customChordTransposeWithCentralTone: true };
  assert.deepEqual(parseNodeCustomChord(node, "D"), { kind: "tones", midiNotes: [62, 66, 69], tonesText: "D F# A" });
  assert.deepEqual(parseNodeCustomChord({ ...node, customChordTransposeWithCentralTone: false }, "D").midiNotes, [60, 64, 67]);
  assert.deepEqual(parseNodeCustomChord({ ...node, customChordRawInput: "126, 127" }, "D").midiNotes, [127, 127]);
  assert.equal(parseNodeCustomChord({ ...node, customChordRawInput: "C 60" }, "C"), null);
  assert.equal(parseNodeCustomChord({ ...node, customChordRawInput: "128" }, "C"), null);
});

test("catalog voicings and bass rhythms preserve existing playback behavior", () => {
  const chord = { full_name: "Cmaj7", root: "C", intervals: [1, 5, 8, 12] };
  assert.deepEqual(chordToMidi(chord), [60, 64, 67, 71]);
  assert.deepEqual(chordTonesFromIntervals(chord, "C"), ["C", "E", "G", "B"]);
  assert.deepEqual(computeBassNotesFromRootMidi(60, "oom-pah", 0, 4), [36]);
  assert.deepEqual(computeBassNotesFromRootMidi(60, "oom-pah", 2, 4), [43]);
  assert.deepEqual(computeBassNotesFromRootMidi(60, "stride", 1, 4), [48]);
});

test("note pointers create ascending inversions and deduplicate custom octave doublings", () => {
  const notes = [60, 64, 67, 72];
  const voicing = (pointer) => ({ mode: "note", pointer, octaves: 0 });
  assert.deepEqual(voiceChord(notes, voicing(60)), [60, 64, 67]);
  assert.deepEqual(voiceChord(notes, voicing(55)), [55, 60, 64]);
  assert.deepEqual(voiceChord(notes, voicing(50)), [52, 55, 60]);
  assert.deepEqual(voiceChord([127, 0, 4], voicing(116)), [120, 124, 127]);
  assert.deepEqual(voiceChord(notes, { mode: "octave", pointer: 60, octaves: -1 }), [48, 52, 55, 60]);
  assert.deepEqual(voiceChord([0, 127], { mode: "octave", pointer: 60, octaves: 1 }), [0, 127]);
  assert.deepEqual(voiceChord([120, 132], { mode: "octave", pointer: 60, octaves: 0 }), [120, 127]);
});

test("bass pointer positions the root without changing its rhythmic pattern", () => {
  const voicing = { mode: "note", pointer: 31, octaves: 0 };
  assert.deepEqual(computeBassNotesFromRootMidi(60, "root-octave", 0, 4, voicing), [36, 48]);
  assert.deepEqual(computeBassNotesFromRootMidi(60, "oom-pah", 2, 4, voicing), [43]);
  assert.deepEqual(computeBassNotes({ full_name: "C", root: "C", tones: ["G", "C", "E"] }, "root", 0, 4, voicing), [36]);
  assert.deepEqual(computeBassNotesFromRootMidi(60, "stride", 1, 4, { mode: "note", pointer: 104, octaves: 0 }), [120]);
});
