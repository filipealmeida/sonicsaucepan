export type GuitarShape = Array<number | null>;
export type GuitarBarre = { fret: number; from: number; to: number };

const TUNING = [40, 45, 50, 55, 59, 64];
const MAX_FRET = 15;
const MAX_SPAN = 3;

export function guitarDiagramStartFret(shape: GuitarShape): number {
  const fretted = shape.filter((fret): fret is number => fret !== null && fret > 0);
  return fretted.length > 0 && Math.max(...fretted) > 5 ? Math.min(...fretted) : 1;
}

export function pitchClasses(midiNotes: number[]): number[] {
  return [...new Set(midiNotes.map((note) => ((note % 12) + 12) % 12))];
}

export function compactPianoVoicing(notes: number[], root: number | null): number[] {
  if (!notes.length) return [];
  const bass = root !== null && notes.includes(root) ? root : notes[0];
  return notes.map((note) => 60 + bass + ((note - bass + 12) % 12)).sort((a, b) => a - b);
}

export function pianoVoicingRange(midi: number[]): { first: number; last: number } {
  if (!midi.length || midi.some((note) => !Number.isInteger(note) || note < 0 || note > 127)) {
    throw new Error("Piano voicing must contain valid MIDI notes");
  }
  const lowest = Math.min(...midi);
  const highest = Math.max(...midi);
  const isWhite = [0, 2, 4, 5, 7, 9, 11].includes(lowest % 12);
  let first = isWhite ? lowest : lowest - 1;
  if (highest - first > 11) first = lowest;
  const last = Math.min(127, Math.max(first + 11, highest));
  first = Math.min(first, last - 11);
  return { first, last };
}

function nearestMidi(note: number, reference: number): number {
  let best = note;
  for (let midi = note; midi <= 127; midi += 12) {
    if (Math.abs(midi - reference) < Math.abs(best - reference)) best = midi;
  }
  return best;
}

export function voiceLedPianoVoicing(notes: number[], previousMidi: number[]): number[] {
  if (!notes.length) return [];
  const previous = [...new Map(previousMidi.map((midi) => [midi % 12, midi])).values()];
  if (!previous.length) return compactPianoVoicing(notes, null);
  const targetMatches = Math.min(notes.length, previous.length);
  const cache = new Map<string, { cost: number; midi: number[] } | null>();
  const solve = (index: number, used: number, matched: number): { cost: number; midi: number[] } | null => {
    if (index === notes.length) return matched === targetMatches ? { cost: 0, midi: [] } : null;
    const key = `${index}:${used}`;
    if (cache.has(key)) return cache.get(key) ?? null;
    let best: { cost: number; midi: number[] } | null = null;
    const consider = (midi: number, next: { cost: number; midi: number[] } | null, cost: number) => {
      if (next && (!best || cost + next.cost < best.cost)) best = { cost: cost + next.cost, midi: [midi, ...next.midi] };
    };
    if (notes.length - index > targetMatches - matched) {
      const candidates = previous.map((reference) => ({ midi: nearestMidi(notes[index], reference), reference }));
      const nearest = candidates.reduce((a, b) => Math.abs(a.midi - a.reference) <= Math.abs(b.midi - b.reference) ? a : b);
      consider(nearest.midi, solve(index + 1, used, matched), 0);
    }
    if (matched < targetMatches) previous.forEach((reference, previousIndex) => {
      if (used & (1 << previousIndex)) return;
      const midi = nearestMidi(notes[index], reference);
      consider(midi, solve(index + 1, used | (1 << previousIndex), matched + 1), Math.abs(midi - reference));
    });
    cache.set(key, best);
    return best;
  };
  return (solve(0, 0, 0)?.midi ?? []).sort((a, b) => a - b);
}

export function chordDegree(note: number, root: number, chordName: string): string {
  const interval = ((note - root) % 12 + 12) % 12;
  const degrees = ["1", "♭2", "2", "♭3", "3", "4", "♭5", "5", "♯5", "6", "♭7", "7"];
  if (interval === 2 && /(?:add)?9|11|13/i.test(chordName)) return "9";
  if (interval === 5 && /11/i.test(chordName)) return "11";
  if (interval === 9 && /dim7/i.test(chordName)) return "♭♭7";
  if (interval === 9 && /13/i.test(chordName)) return "13";
  return degrees[interval];
}

export function threeNoteSubset(notes: number[]): number[] {
  if (notes.length < 3) return [];
  const root = notes[0];
  const third = notes.find((note) => [3, 4].includes((note - root + 12) % 12));
  const fifth = notes.find((note) => [7, 6, 8].includes((note - root + 12) % 12));
  return third !== undefined && fifth !== undefined ? [root, third, fifth] : notes.slice(0, 3);
}

function withinSpan(shape: GuitarShape): boolean {
  const frets = shape.filter((fret): fret is number => fret !== null && fret > 0);
  return frets.length < 2 || Math.max(...frets) - Math.min(...frets) <= MAX_SPAN;
}

export function guitarBarre(shape: GuitarShape): GuitarBarre | null {
  const frets = shape.filter((fret): fret is number => fret !== null && fret > 0);
  if (!frets.length) return null;
  const fret = Math.min(...frets);
  const from = shape.indexOf(fret);
  const to = shape.lastIndexOf(fret);
  if (from === to || shape.slice(from, to + 1).some((value) => value === null || value < fret)) return null;
  const otherFingers = shape.filter((value, index) => value !== null && value > 0 && !(index >= from && index <= to && value === fret)).length;
  return otherFingers <= 3 ? { fret, from, to } : null;
}

export function triadShapes(notes: number[], inversion: number): GuitarShape[] {
  if (notes.length !== 3 || new Set(notes).size !== 3) return [];
  const ordered = [...notes.slice(inversion), ...notes.slice(0, inversion)];
  const shapes: GuitarShape[] = [];
  function visit(string: number, shape: GuitarShape, previousMidi: number): void {
    const count = shape.filter((fret) => fret !== null).length;
    if (count === 3) {
      shapes.push([...shape, ...Array<number | null>(6 - shape.length).fill(null)]);
      return;
    }
    if (string === 6 || 6 - string < 3 - count) return;
    if (count === 0) visit(string + 1, [...shape, null], previousMidi);
    for (let fret = 0; fret <= MAX_FRET; fret += 1) {
      const midi = TUNING[string] + fret;
      if (midi <= previousMidi || midi % 12 !== ordered[count]) continue;
      const next = [...shape, fret];
      if (withinSpan(next)) visit(string + 1, next, midi);
    }
  }
  visit(0, [], -1);
  return shapes.sort((a, b) => shapeCost(a) - shapeCost(b));
}

function shapeCost(shape: GuitarShape): number {
  const frets = shape.filter((fret): fret is number => fret !== null);
  const lowestString = shape.findIndex((fret) => fret !== null);
  return lowestString * 12 + Math.max(...frets) * 5 + frets.reduce((sum, fret) => sum + fret, 0);
}

export function fullChordShapes(notes: number[]): GuitarShape[] {
  if (notes.length === 0 || notes.length > 6) return [];
  const noteSet = new Set(notes);
  const positions = new Map<string, { shape: GuitarShape; cost: number }>();
  function visit(string: number, shape: GuitarShape, covered: Set<number>): void {
    if (string === 6) {
      if (covered.size !== noteSet.size) return;
      const firstString = shape.findIndex((fret) => fret !== null);
      if (firstString < 0) return;
      const firstFret = shape[firstString];
      if (firstFret === null) return;
      const bassMidi = TUNING[firstString] + firstFret;
      if (shape.some((fret, index) => fret !== null && TUNING[index] + fret < bassMidi)) return;
      const bass = bassMidi % 12;
      const muted = shape.filter((fret) => fret === null).length;
      const cost = (bass === notes[0] ? 0 : 500) + muted * 8 + shapeCost(shape);
      const frets = shape.filter((fret): fret is number => fret !== null && fret > 0);
      const position = frets.length ? Math.min(...frets) : 0;
      const barre = guitarBarre(shape);
      if (frets.length > 4 && !barre) return;
      const positionKey = `${position}:${barre ? "barre" : "regular"}`;
      const previous = positions.get(positionKey);
      if (!previous || cost < previous.cost) {
        positions.set(positionKey, { shape, cost });
      }
      return;
    }
    if (noteSet.size - covered.size > 6 - string) return;
    visit(string + 1, [...shape, null], covered);
    for (let fret = 0; fret <= 12; fret += 1) {
      const pitch = (TUNING[string] + fret) % 12;
      if (!noteSet.has(pitch)) continue;
      const next = [...shape, fret];
      if (!withinSpan(next)) continue;
      visit(string + 1, next, new Set([...covered, pitch]));
    }
  }
  visit(0, [], new Set());
  return [...positions.values()].sort((a, b) => a.cost - b.cost).map(({ shape }) => shape);
}

export function bassPosition(shape: GuitarShape): { string: number; fret: number } {
  const index = shape.findIndex((fret) => fret !== null);
  return { string: 6 - index, fret: shape[index] ?? 0 };
}
