/*
 * Sonic Saucepan shared contract DTOs (API v1).
 * Keep this file in sync with Rust DTOs in crates/ss_core/src/service.rs and music.rs.
 */

export const API_VERSION = "1.0.0" as const;

export interface ApiEnvelope<T> {
  api_version: string;
  payload: T;
}

export interface CatalogValidationRequest {
  /** JSON-encoded RustChordCatalog, not the frontend chord strategy catalog. */
  json: string;
}

export interface CatalogValidationResponse {
  family_count: number;
}

export interface ResolveChordRequest {
  /** JSON-encoded RustChordDefinition; WASM resolve_chord_json takes the same JSON. */
  chord_json: string;
  /** Root for relative chords, or the tonic for a Roman numeral. */
  central_tone: string;
  /** Octave containing the resolved root (C4 is MIDI 60). */
  base_octave: number;
}

/**
 * Rust/WASM v1 input, distinct from frontend catalog entries despite the same field names.
 * The integer `intervals` are one-based degrees of the root's major scale:
 * 1, 3, 5, 7, 8, 9 correspond to 0, 4, 7, 11, 12, 14 semitones.
 * They do not encode chromatic alterations or infer chord quality from the name.
 */
export interface RustChordDefinition {
  /** Display label only; it does not determine the chord's quality. */
  full_name: string;
  /** Roman major-scale degree relative to central_tone, used when root is absent. */
  numeral?: string | null;
  /** Nonempty one-based major-scale degrees; order is preserved for voicings. */
  intervals?: number[] | null;
  /** Fixed pitch class; takes precedence over numeral and central_tone. */
  root?: string | null;
  /** Explicit MIDI notes take precedence over root, numeral and intervals. */
  midi_notes?: number[] | null;
}

/** JSON input to WASM validate_chord_catalog[_enveloped]. */
export interface RustChordCatalog {
  families: Array<{ name: string; chords?: RustChordDefinition[] }>;
}

export interface ResolveChordResponse {
  resolved: ResolvedChord;
}

export interface GraphAddAfterInlineNameRequest {
  after_id: number;
  chord_name: string;
}

export interface GraphAddAfterInlineNameResponse {
  new_id: number;
}

export interface GraphRemoveRequest {
  node_id: number;
}

export interface GraphRemoveResponse {
  removed_node_id: number;
}

export interface OrderedCycleRequest {
  max_steps: number;
}

export interface OrderedCycleResponse {
  node_ids: number[];
}

export interface GraphSnapshotResponse {
  graph_json: string;
}

export type ChordSource = "Relative" | "Fixed" | "ExplicitMidi";

export type PitchClass =
  | "C"
  | "CS"
  | "D"
  | "DS"
  | "E"
  | "F"
  | "FS"
  | "G"
  | "GS"
  | "A"
  | "AS"
  | "B";

export interface ResolvedChord {
  full_name: string;
  source: ChordSource;
  midi_notes: number[];
  pitch_classes: PitchClass[];
}
