import type { AppState, BassPresetOption, CustomChordInputKind, GraphNode, VoicingSettings } from "./app-state";
import { findChordInCatalog, frontendCatalogMidi, normalizeCentralTone, noteToSemitone, semitoneToNote, tonesToMidi, transposeNoteName, type ChordEntry } from "./chord-catalog";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const DEFAULT_CHORD_VOICING: VoicingSettings = { mode: "octave", octaves: 0, pointer: 60 };
export const DEFAULT_BASS_VOICING: VoicingSettings = { mode: "octave", octaves: 0, pointer: 36 };

export function midiNoteName(midi: number): string {
  return `${semitoneToNote(midi, false)}${Math.floor(midi / 12) - 1}`;
}

function transposeOctaves(notes: number[], octaves: number): number[] {
  if (!notes.length) return [];
  const minShift = Math.ceil(-Math.min(...notes) / 12);
  const maxShift = Math.floor((127 - Math.max(...notes)) / 12);
  const shift = clamp(octaves, minShift, maxShift) * 12;
  return notes.map((note) => note + shift);
}

export function voiceChord(notes: number[], voicing: VoicingSettings = DEFAULT_CHORD_VOICING): number[] {
  const validNotes = notes.map((note) => clamp(note, 0, 127));
  if (voicing.mode === "octave") return transposeOctaves(validNotes, voicing.octaves);
  return [...new Set(validNotes.map((note) => note % 12))]
    .map((pitch) => voicing.pointer + ((pitch - voicing.pointer % 12 + 12) % 12))
    .sort((a, b) => a - b);
}

function nodeUsesCustomChord(node: GraphNode): boolean {
  return node.customChordEnabled === true && (node.customChordRawInput ?? "").trim().length > 0;
}

type ParsedNodeCustomChord = {
  kind: CustomChordInputKind;
  midiNotes: number[];
  tonesText: string;
};

type NodeCustomPlaybackData = {
  midiNotes: number[];
  tonesText: string;
  label: string;
};

function centralToneTransposeDelta(centralTone: string): number {
  const targetSemitone = noteToSemitone(normalizeCentralTone(centralTone));
  if (targetSemitone === null) {
    return 0;
  }
  return ((targetSemitone - noteToSemitone("C")!) % 12 + 12) % 12;
}

function parseCustomToneToken(token: string): string | null {
  const match = token.trim().match(/^([A-Ga-g])([#b]?)$/);
  if (!match) {
    return null;
  }
  const [, letter, accidental] = match;
  return `${letter.toUpperCase()}${accidental}`;
}

export function parseNodeCustomChord(node: GraphNode, centralTone: string): ParsedNodeCustomChord | null {
  if (!nodeUsesCustomChord(node)) {
    return null;
  }

  const raw = (node.customChordRawInput ?? "").trim();
  if (!raw) {
    return null;
  }

  const parts = raw.split(/[\s,;|]+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    return null;
  }

  const allNumeric = parts.every((part) => /^-?\d+$/.test(part));
  const kind: CustomChordInputKind = allNumeric ? "midi" : "tones";
  const transposeDelta = node.customChordTransposeWithCentralTone === true
    ? centralToneTransposeDelta(centralTone)
    : 0;

  if (kind === "midi") {
    const midiNotes: number[] = [];
    for (const part of parts) {
      const n = Number(part);
      if (!Number.isInteger(n) || n < 0 || n > 127) {
        return null;
      }
      const transposed = clamp(n + transposeDelta, 0, 127);
      midiNotes.push(transposed);
    }
    if (midiNotes.length === 0) {
      return null;
    }
    return {
      kind,
      midiNotes,
      tonesText: midiNotes.join(" "),
    };
  }

  const preferFlats = normalizeCentralTone(centralTone).includes("b");
  const tones: string[] = [];
  for (const part of parts) {
    const token = parseCustomToneToken(part);
    if (!token) {
      return null;
    }
    const transposed = transposeDelta !== 0 ? transposeNoteName(token, transposeDelta, preferFlats) : token;
    tones.push(transposed);
  }
  const midiNotes = tonesToMidi(tones);
  if (midiNotes.length === 0) {
    return null;
  }
  return {
    kind,
    midiNotes,
    tonesText: tones.join(" "),
  };
}

export function defaultCustomChordInputFromNode(state: AppState, node: GraphNode): string {
  const match = findChordInCatalog(state.catalog, node.chordName, node.chordId);
  if (!match) {
    return node.chordName;
  }
  const chord = state.catalog.families[match.familyIndex]?.chords[match.chordIndex];
  if (!chord) {
    return node.chordName;
  }
  const tones = chordTonesFromIntervals(chord, state.settings.centralTone);
  if (tones.length > 0) {
    return tones.join(" ");
  }
  return chord.full_name;
}

export function resolveNodeCustomPlaybackData(state: AppState, node: GraphNode): NodeCustomPlaybackData | null {
  const parsed = parseNodeCustomChord(node, state.settings.centralTone);
  if (!parsed) {
    return null;
  }
  return {
    midiNotes: parsed.midiNotes,
    tonesText: parsed.tonesText,
    label: `Custom ${parsed.kind === "midi" ? "MIDI" : "tones"}`,
  };
}

export function normalizeRootToken(rootText: string): string {
  const trimmed = rootText.trim();
  if (!trimmed) {
    return "C";
  }
  const letter = trimmed[0]?.toUpperCase() ?? "C";
  const accidental = trimmed[1] === "#" || trimmed[1] === "b" ? trimmed[1] : "";
  return `${letter}${accidental}`;
}

export function chordTonesFromIntervals(chord: ChordEntry, centralTone: string): string[] {
  if (Array.isArray(chord.tones) && chord.tones.length > 0) {
    return chord.tones;
  }
  const rootTokenRaw = typeof chord.root === "string" && chord.root.trim().length > 0
    ? chord.root
    : (chord.full_name.match(/^([A-Ga-g][#b]?)/)?.[1] ?? centralTone);
  const rootToken = normalizeRootToken(rootTokenRaw);
  const rootSemitone = noteToSemitone(rootToken);
  if (rootSemitone === null) {
    return [];
  }

  const preferFlats = rootToken.includes("b");
  const rawIntervals = Array.isArray(chord.intervals) ? chord.intervals : [];
  const semitoneSteps = rawIntervals
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 1)
    .map((value) => Math.floor(value) - 1);

  if (semitoneSteps.length === 0) {
    return [];
  }

  const unique = [...new Set(semitoneSteps)];
  return unique.map((step) => semitoneToNote(rootSemitone + step, preferFlats));
}

export function chordToMidi(chord: ChordEntry): number[] {
  const catalogMidi = frontendCatalogMidi(chord);
  if (catalogMidi !== null) return catalogMidi;

  const rootToken = chord.root ?? chord.full_name;
  const rootMatch = rootToken.trim().match(/^([A-Ga-g])([#b]?)/);
  if (!rootMatch) {
    return [60, 64, 67];
  }

  const normalizedRoot = normalizeRootToken(`${rootMatch[1]}${rootMatch[2] ?? ""}`);
  const rootLetter = normalizedRoot[0] ?? "C";
  const accidental = normalizedRoot[1] ?? "";
  const rootSemitoneByNote: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };

  const baseSemitone = rootSemitoneByNote[rootLetter] ?? 0;
  const accidentalDelta = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  const normalizedSemitone = ((baseSemitone + accidentalDelta) % 12 + 12) % 12;
  const qualityText = chord.full_name.toLowerCase();

  let intervals = [0, 4, 7];
  if (qualityText.includes("dim")) {
    intervals = [0, 3, 6];
  } else if (qualityText.includes("aug") || qualityText.includes("+")) {
    intervals = [0, 4, 8];
  } else if (qualityText.includes("m") && !qualityText.includes("maj")) {
    intervals = [0, 3, 7];
  }

  if (qualityText.includes("sus2")) {
    intervals[1] = 2;
  } else if (qualityText.includes("sus4")) {
    intervals[1] = 5;
  }

  if (qualityText.includes("maj7")) {
    intervals.push(11);
  } else if (qualityText.includes("7")) {
    intervals.push(10);
  }

  if (qualityText.includes("add9") || qualityText.includes("9")) {
    intervals.push(14);
  }

  const intervalHints = chord.intervals ?? [];
  if (intervalHints.some((hint) => `${hint}`.includes("11"))) {
    intervals.push(17);
  }
  if (intervalHints.some((hint) => `${hint}`.includes("13"))) {
    intervals.push(21);
  }

  const rootMidi = 60 + normalizedSemitone;
  const deduped = [...new Set(intervals)].sort((a, b) => a - b);
  return deduped.map((interval) => rootMidi + interval);
}

function toBassRegister(midi: number): number {
  // Target range E1–B2 (MIDI 28–47)
  let n = midi;
  while (n > 47) n -= 12;
  while (n < 28) n += 12;
  return n;
}

export function computeBassNotes(chord: ChordEntry, preset: BassPresetOption, beatWithinChord: number, stepsPerChord: number, voicing?: VoicingSettings): number[] {
  if (preset === "off") return [];
  const chordMidi = chordToMidi(chord);
  if (chordMidi.length === 0) return [];
  const rootToken = chord.root?.trim() || chord.full_name.trim().match(/^([A-Ga-g][#b]?)/)?.[1];
  const rootPitch = rootToken ? noteToSemitone(normalizeRootToken(rootToken)) : null;
  const rootMidi = voicing?.mode === "note" && rootPitch !== null ? 60 + rootPitch : chordMidi[0];
  return computeBassNotesFromRootMidi(rootMidi, preset, beatWithinChord, stepsPerChord, voicing);
}

export function computeBassNotesFromRootMidi(rootMidiInput: number, preset: BassPresetOption, beatWithinChord: number, stepsPerChord: number, voicing: VoicingSettings = DEFAULT_BASS_VOICING): number[] {
  if (preset === "off") return [];
  const originalRoot = toBassRegister(rootMidiInput);
  const root = voicing.mode === "note"
    ? voicing.pointer + ((originalRoot % 12 - voicing.pointer % 12 + 12) % 12)
    : transposeOctaves([originalRoot, originalRoot + 12], voicing.octaves)[0];
  const fifth = root + 7;
  const midBeat = Math.max(1, Math.floor(stepsPerChord / 2));
  switch (preset) {
    case "root": return beatWithinChord === 0 ? [root] : [];
    case "root-octave": return beatWithinChord === 0 ? [root, root + 12] : [];
    case "root-fifth": return beatWithinChord === 0 ? [root, fifth] : [];
    case "oom-pah":
      if (beatWithinChord === 0) return [root];
      if (stepsPerChord >= 2 && beatWithinChord === midBeat) return [fifth];
      return [];
    case "stride":
      return beatWithinChord % 2 === 0 ? [root] : [root + 12];
    default: return [];
  }
}


export function effectiveNodeChordLabel(state: AppState, node: GraphNode): string {
  const customPlayback = resolveNodeCustomPlaybackData(state, node);
  return customPlayback?.tonesText ?? node.chordName;
}
