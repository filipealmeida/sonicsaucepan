import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/chord-diagrams.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { pitchClasses, chordDegree, compactPianoVoicing, pianoVoicingRange, voiceLedPianoVoicing, threeNoteSubset, triadShapes, fullChordShapes, guitarBarre, bassPosition, guitarDiagramStartFret } =
  await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

const tuning = [40, 45, 50, 55, 59, 64];
const soundingNotes = (shape) => shape.flatMap((fret, index) => fret === null ? [] : [tuning[index] + fret]);

test("guitar diagrams start at the nut when the shape fits in the first five frets", () => {
  assert.equal(guitarDiagramStartFret([3, 2, 0, 0, 0, 3]), 1);
  assert.equal(guitarDiagramStartFret([null, 3, 2, 0, null, null]), 1);
  assert.equal(guitarDiagramStartFret([null, 5, 2, 3, null, null]), 1);
  assert.equal(guitarDiagramStartFret([null, 6, 3, 4, null, null]), 3);
  assert.equal(guitarDiagramStartFret([0, null, null, null, null, null]), 1);
});

test("pitch classes reflect sounding MIDI notes without duplicate octaves", () => {
  assert.deepEqual(pitchClasses([60, 64, 67, 72]), [0, 4, 7]);
});

test("chord degrees describe intervals relative to the root", () => {
  assert.deepEqual([0, 4, 7].map((note) => chordDegree(note, 0, "C")), ["1", "3", "5"]);
  assert.deepEqual([0, 3, 7].map((note) => chordDegree(note, 0, "Cm")), ["1", "♭3", "5"]);
  assert.deepEqual([11, 2, 5, 9].map((note) => chordDegree(note, 11, "Bdim7")), ["1", "♭3", "♭5", "♭7"]);
  assert.equal(chordDegree(9, 7, "Gadd9"), "9");
  assert.equal(chordDegree(8, 0, "Caug"), "♯5");
});

test("compact piano voicings place notes together across octave boundaries", () => {
  assert.deepEqual(compactPianoVoicing([0, 4, 7], 0), [60, 64, 67]);
  assert.deepEqual(compactPianoVoicing([11, 3, 6], 11), [71, 75, 78]);
  assert.deepEqual(compactPianoVoicing([4, 7, 0], null), [64, 67, 72]);
});

test("piano voicing ranges show exactly 12 tones or expand to include wider voicings", () => {
  for (let low = 0; low <= 127; low += 1) {
    for (let high = low; high <= Math.min(127, low + 11); high += 1) {
      const { first, last } = pianoVoicingRange([low, high]);
      assert.equal(last - first + 1, 12);
      assert.ok(first >= 0 && last <= 127 && first <= low && last >= high);
    }
  }
  assert.deepEqual(pianoVoicingRange([48, 64, 76]), { first: 48, last: 76 });
  assert.deepEqual(pianoVoicingRange([61, 72]), { first: 61, last: 72 });
  assert.throws(() => pianoVoicingRange([]), /valid MIDI notes/);
});

test("voice leading minimizes matched movement from the preceding chord", () => {
  assert.deepEqual(voiceLedPianoVoicing([5, 9, 0], [60, 64, 67]), [60, 65, 69]);
  assert.deepEqual(voiceLedPianoVoicing([0, 4, 7], [60, 64, 67]), [60, 64, 67]);
  assert.deepEqual(voiceLedPianoVoicing([0, 4, 7], []), [60, 64, 67]);
  const extended = voiceLedPianoVoicing([0, 4, 7, 10], [60, 64, 67]);
  assert.deepEqual(pitchClasses(extended).sort((a, b) => a - b), [0, 4, 7, 10]);
  assert.ok(extended.every((note) => note >= 0 && note <= 127));
});

test("barres cover only stopped strings at or above the barre fret", () => {
  assert.deepEqual(guitarBarre([1, 3, 3, 2, 1, 1]), { fret: 1, from: 0, to: 5 });
  assert.deepEqual(guitarBarre([null, 2, 4, 4, 3, 2]), { fret: 2, from: 1, to: 5 });
  assert.equal(guitarBarre([1, 3, null, 2, 1, 1]), null);
  assert.equal(guitarBarre([1, 3, 0, 2, 1, 1]), null);
  assert.ok(fullChordShapes([5, 9, 0]).some((shape) => shape.join(",") === "1,3,3,2,1,1"));
});

test("extended and unusual chords yield an explicit three-note subset", () => {
  assert.deepEqual(threeNoteSubset([0, 4, 7, 10]), [0, 4, 7]);
  assert.deepEqual(threeNoteSubset([11, 2, 5, 9]), [11, 2, 5]);
  assert.deepEqual(threeNoteSubset([0, 2, 7, 10]), [0, 2, 7]);
  assert.deepEqual(threeNoteSubset([0, 7]), []);
});

test("inversion shapes use adjacent strings with ascending notes and the requested bass", () => {
  const triad = [0, 4, 7];
  for (let inversion = 0; inversion < 3; inversion += 1) {
    const shapes = triadShapes(triad, inversion);
    assert.ok(shapes.length > 0);
    for (const shape of shapes) {
      const midi = soundingNotes(shape);
      assert.equal(midi.length, 3);
      const strings = shape.flatMap((fret, index) => fret === null ? [] : [index]);
      assert.deepEqual(strings, [strings[0], strings[0] + 1, strings[0] + 2]);
      assert.deepEqual(midi.map((note) => note % 12), [...triad.slice(inversion), ...triad.slice(0, inversion)]);
      assert.ok(midi[0] < midi[1] && midi[1] < midi[2]);
      const bass = bassPosition(shape);
      assert.equal(tuning[6 - bass.string] + bass.fret, midi[0]);
    }
  }
  const rootShapes = triadShapes(triad, 0);
  assert.ok(rootShapes.some((shape) => shape.join(",") === ",3,2,0,,"));
  assert.ok(!rootShapes.some((shape) => shape.join(",") === "8,7,,0,,"));
  for (let root = 0; root < 12; root += 1) {
    for (const third of [3, 4]) {
      const chord = [root, (root + third) % 12, (root + 7) % 12];
      for (let inversion = 0; inversion < 3; inversion += 1) {
        for (const shape of triadShapes(chord, inversion)) {
          const strings = shape.flatMap((fret, index) => fret === null ? [] : [index]);
          assert.deepEqual(strings, [strings[0], strings[0] + 1, strings[0] + 2]);
          assert.deepEqual(soundingNotes(shape).map((note) => note % 12), [...chord.slice(inversion), ...chord.slice(0, inversion)]);
        }
      }
    }
  }
});

test("full guitar positions contain all chord tones and are distinct playable shapes", () => {
  const shapes = fullChordShapes([0, 4, 7, 10]);
  assert.ok(shapes.length > 1);
  const positions = new Set();
  for (const shape of shapes) {
    assert.deepEqual([...new Set(soundingNotes(shape).map((note) => note % 12))].sort((a, b) => a - b), [0, 4, 7, 10]);
    const frets = shape.filter((fret) => fret !== null && fret > 0);
    const barre = guitarBarre(shape);
    assert.ok(frets.length <= 4 || barre);
    assert.ok(Math.max(...frets) - Math.min(...frets) <= 3);
    const position = `${frets.length ? Math.min(...frets) : 0}:${barre ? "barre" : "regular"}`;
    assert.ok(!positions.has(position));
    positions.add(position);
  }
  assert.deepEqual(fullChordShapes([0, 1, 2, 3, 4, 5, 6]), []);
});
