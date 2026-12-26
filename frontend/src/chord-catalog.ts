export type ChordEntry = {
  id?: string;
  numeral?: string;
  full_name: string;
  /** One-based semitone offsets: 1 is the root, 5 a major third, 13 an octave. */
  intervals?: Array<number | string>;
  root?: string | null;
  tones?: string[];
};

export type ChordFamily = {
  name: string;
  description?: string;
  styleId?: string;
  chords: ChordEntry[];
};

export type ChordCatalog = {
  families: ChordFamily[];
};

export type ChordStyle = {
  id: string;
  name: string;
  description: string;
  families: ChordFamily[];
};

// Content identities freeze Original's actual definitions, including misleading labels.
export function originalChordId(chord: ChordEntry): string {
  return `original-v1:${JSON.stringify([
    chord.full_name, chord.numeral ?? null, chord.root ?? null,
    chord.intervals ?? [], chord.tones ?? [],
  ])}`;
}

export function catalogForStyles(styles: ChordStyle[]): ChordCatalog {
  return {
    families: styles.flatMap((style) => style.families.map((family) => ({
      ...family,
      styleId: style.id,
      chords: family.chords.map((chord) => style.id === "original"
        ? { ...chord, id: originalChordId(chord) }
        : chord),
    }))),
  };
}

// This is deliberately not Rust's one-based major-scale-degree convention.
export function frontendSemitoneSteps(intervals: Array<number | string>): number[] {
  return [...new Set(intervals
    .map(Number)
    .filter((value) => Number.isFinite(value) && value >= 1)
    .map((value) => Math.floor(value) - 1))].sort((a, b) => a - b);
}

export function tonesToMidi(tones: string[]): number[] {
  const result: number[] = [];
  const lastMidiPerSemitone: Record<number, number> = {};
  let prevMidi = -1;
  for (const tone of tones) {
    const match = tone.trim().match(/^([A-Ga-g])([#b]?)/);
    const semitone = match ? noteToSemitone(`${match[1].toUpperCase()}${match[2]}`) : null;
    if (semitone === null) continue;
    let midi: number;
    if (lastMidiPerSemitone[semitone] !== undefined) {
      midi = lastMidiPerSemitone[semitone] + 12;
    } else {
      midi = 60 + semitone;
      if (prevMidi >= 0 && midi <= prevMidi) midi += 12;
    }
    lastMidiPerSemitone[semitone] = midi;
    result.push(midi);
    prevMidi = midi;
  }
  return result;
}

/** Resolve the frontend's explicit tones or one-based semitone offsets for playback. */
export function frontendCatalogMidi(chord: ChordEntry): number[] | null {
  if (Array.isArray(chord.tones) && chord.tones.length > 0) {
    return tonesToMidi(chord.tones);
  }
  if (!Array.isArray(chord.intervals) || chord.intervals.length === 0) return null;
  const root = chord.root?.trim() || chord.full_name.trim();
  const match = root.match(/^([A-Ga-g])([#b]?)/);
  const semitone = match ? noteToSemitone(`${match[1].toUpperCase()}${match[2]}`) : null;
  if (semitone === null) return null;
  return frontendSemitoneSteps(chord.intervals).map((step) => 60 + semitone + step);
}

export function findChordInCatalog(
  catalog: ChordCatalog,
  chordName: string,
  chordId?: string,
): { familyIndex: number; chordIndex: number } | null {
  const target = chordName.trim().toLowerCase();
  if (!target && !chordId) return null;

  for (let familyIndex = 0; familyIndex < catalog.families.length; familyIndex += 1) {
    const family = catalog.families[familyIndex];
    for (let chordIndex = 0; chordIndex < family.chords.length; chordIndex += 1) {
      const chord = family.chords[chordIndex];
      if (chordId ? chord.id === chordId : (family.styleId === "original" || !chord.id) && chord.full_name.trim().toLowerCase() === target) {
        return { familyIndex, chordIndex };
      }
    }
  }
  return null;
}

export function identifyLegacyChords<T extends { nodes: Record<number, { chordName: string; chordId?: string }> }>(
  graph: T,
  catalog: ChordCatalog,
): T {
  return {
    ...graph,
    nodes: Object.fromEntries(Object.entries(graph.nodes).map(([id, node]) => {
      if (node.chordId) return [id, node];
      const match = findChordInCatalog(catalog, node.chordName);
      const chord = match && catalog.families[match.familyIndex].chords[match.chordIndex];
      return [id, chord?.id ? { ...node, chordId: chord.id } : node];
    })),
  };
}

export function styleSelection(
  catalog: ChordCatalog,
  styleId: string,
  familyIndex: number,
  chordIndex: number,
): { selectedFamilyIndex: number; selectedChordIndex: number } {
  const first = catalog.families.findIndex((family) => family.styleId === styleId);
  const selectedFamilyIndex = catalog.families[familyIndex]?.styleId === styleId ? familyIndex : first;
  const chords = catalog.families[selectedFamilyIndex]?.chords ?? [];
  return {
    selectedFamilyIndex,
    selectedChordIndex: Number.isInteger(chordIndex) && chordIndex >= 0 && chordIndex < chords.length ? chordIndex : 0,
  };
}

export function styleAvailabilityMessage(catalog: ChordCatalog, styleId: string): string {
  return catalog.families.some((family) => family.styleId === styleId)
    ? ""
    : `Chord style "${styleId}" is unavailable. Existing chords are preserved; choose another style to browse.`;
}

export function transposedNodeChordName(
  catalog: ChordCatalog,
  node: { chordName: string; chordId?: string },
): string {
  const match = findChordInCatalog(catalog, node.chordName, node.chordId);
  return match ? catalog.families[match.familyIndex].chords[match.chordIndex].full_name : node.chordName;
}

export const CENTRAL_TONES = [
  "A",
  "A#",
  "Bb",
  "B",
  "B#",
  "Cb",
  "C",
  "C#",
  "Db",
  "D",
  "D#",
  "Eb",
  "E",
  "E#",
  "Fb",
  "F",
  "F#",
  "Gb",
  "G",
  "G#",
  "Ab",
] as const;

export function normalizeCentralTone(value: unknown): string {
  const tone = `${value ?? ""}`.trim();
  return CENTRAL_TONES.includes(tone as (typeof CENTRAL_TONES)[number]) ? tone : "C";
}

export function noteToSemitone(note: string): number | null {
  const normalized = note.trim();
  const semitones: Record<string, number> = {
    C: 0,
    "B#": 0,
    "C#": 1,
    Db: 1,
    D: 2,
    "D#": 3,
    Eb: 3,
    E: 4,
    Fb: 4,
    F: 5,
    "E#": 5,
    "F#": 6,
    Gb: 6,
    G: 7,
    "G#": 8,
    Ab: 8,
    A: 9,
    "A#": 10,
    Bb: 10,
    B: 11,
    Cb: 11,
  };
  return semitones[normalized] ?? null;
}

export function semitoneToNote(semitone: number, preferFlats: boolean): string {
  const sharpNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const flatNames = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const index = ((semitone % 12) + 12) % 12;
  return preferFlats ? flatNames[index] : sharpNames[index];
}

export function transposeNoteName(note: string, deltaSemitones: number, preferFlats: boolean): string {
  const source = noteToSemitone(note);
  if (source === null) {
    return note;
  }
  return semitoneToNote(source + deltaSemitones, preferFlats);
}

function transposeChordName(fullName: string, deltaSemitones: number, preferFlats: boolean): string {
  const match = fullName.match(/^([A-G](?:#|b)?)(.*)$/);
  if (!match) {
    return fullName;
  }
  const [, rootToken, suffix] = match;
  const nextRoot = transposeNoteName(rootToken, deltaSemitones, preferFlats);
  return `${nextRoot}${suffix}`;
}

function transposeStyleRoot(root: string, tone: string, deltaSemitones: number, preferFlats: boolean): string {
  const letters = "CDEFGAB";
  const sourceIndex = letters.indexOf(root[0]);
  const toneIndex = letters.indexOf(tone[0]);
  const sourcePitch = noteToSemitone(root);
  if (sourceIndex < 0 || toneIndex < 0 || sourcePitch === null) {
    return transposeNoteName(root, deltaSemitones, preferFlats);
  }
  const letter = letters[(sourceIndex + toneIndex) % letters.length];
  const naturalPitch = noteToSemitone(letter)!;
  const accidental = ((sourcePitch + deltaSemitones - naturalPitch + 18) % 12) - 6;
  if (accidental < -1 || accidental > 1) {
    return transposeNoteName(root, deltaSemitones, preferFlats);
  }
  return `${letter}${accidental === 1 ? "#" : accidental === -1 ? "b" : ""}`;
}

export function transposeCatalogForCentralTone(catalog: ChordCatalog, centralTone: string): ChordCatalog {
  const tone = normalizeCentralTone(centralTone);
  const targetSemitone = noteToSemitone(tone);
  if (targetSemitone === null) {
    return catalog;
  }

  const deltaSemitones = ((targetSemitone - noteToSemitone("C")!) % 12 + 12) % 12;
  const preferFlats = tone.includes("b");

  return {
    families: catalog.families.map((family) => ({
      ...family,
      chords: family.chords.map((chord) => {
        if (!chord.numeral) {
          return { ...chord };
        }

        const styleSpelling = family.styleId !== "original" && !!chord.id;
        const chordPreferFlats = styleSpelling ? (preferFlats || chord.root?.includes("b") === true) : preferFlats;
        const nextRoot = typeof chord.root === "string"
          ? styleSpelling
            ? transposeStyleRoot(chord.root, tone, deltaSemitones, chordPreferFlats)
            : transposeNoteName(chord.root, deltaSemitones, preferFlats)
          : chord.root;
        const nextChord: ChordEntry = {
          ...chord,
          full_name: styleSpelling && typeof nextRoot === "string"
            ? chord.full_name.replace(/^[A-G][#b]?/, nextRoot)
            : transposeChordName(chord.full_name, deltaSemitones, preferFlats),
          root: nextRoot,
        };

        return nextChord;
      }),
    })),
  };
}
