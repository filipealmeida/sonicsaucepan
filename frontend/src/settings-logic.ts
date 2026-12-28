import type { AppState, BassPresetOption, EffectOption, GraphNode, LoopGraph, MetronomeSoundOption, TimeSignatureOption, WaveformOption } from "./app-state";
import { BASS_PRESET_OPTIONS, EFFECT_OPTIONS, TIME_SIGNATURES, WAVEFORMS } from "./setting-options";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeWaveform(value: unknown): WaveformOption {
  return WAVEFORMS.includes(value as WaveformOption) ? (value as WaveformOption) : "triangle";
}

export function normalizeTimeSignature(value: unknown): TimeSignatureOption {
  return TIME_SIGNATURES.includes(value as TimeSignatureOption) ? (value as TimeSignatureOption) : "4/4";
}

export function normalizeEffects(value: unknown): EffectOption {
  return EFFECT_OPTIONS.includes(value as EffectOption) ? (value as EffectOption) : "none";
}

export function normalizeMetronomeSound(value: unknown): MetronomeSoundOption {
  return value === "backbeat" || value === "four-on-floor" || value === "half-time" || value === "funk" || value === "latin"
    ? value
    : "click";
}

export function normalizeBassPreset(value: unknown): BassPresetOption {
  return BASS_PRESET_OPTIONS.includes(value as BassPresetOption) ? (value as BassPresetOption) : "root";
}

export function normalizeBpm(value: unknown): number {
  return clamp(Number(value) || 96, 40, 240);
}

export function normalizeSwing(value: unknown): number {
  return clamp(Number(value) || 0, 0, 75);
}

export function normalizeHumanizeAmount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 100) : 34;
}

export function normalizeAccentStrength(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 150) : 100;
}

export function normalizeLayerWidth(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 100) : 58;
}

export const BEATS_PER_CHORD_OPTIONS = [0.125, 0.25, 0.5, 1, 2, 3, 4, 8] as const;

export function bpcLabel(v: number): string {
  return v < 1 ? `${v === 0.125 ? "1/8" : v === 0.25 ? "1/4" : "1/2"} beat` : `${v} beat${v === 1 ? "" : "s"}`;
}

export function normalizeBeatsPerChord(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 4;
  return [...BEATS_PER_CHORD_OPTIONS].reduce((best, opt) =>
    Math.abs(opt - n) < Math.abs(best - n) ? opt : best
  );
}

export function normalizeNodeBeatsOverride(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  return normalizeBeatsPerChord(value);
}

export function effectiveBeatsPerChordForNode(state: AppState, nodeId: number | null, graph: LoopGraph = state.graph): number {
  if (nodeId === null) {
    return normalizeBeatsPerChord(state.settings.beatsPerChord);
  }
  const node = graph.nodes[nodeId];
  if (!node) {
    return normalizeBeatsPerChord(state.settings.beatsPerChord);
  }
  return normalizeBeatsPerChord(node.beatsPerChordOverride ?? state.settings.beatsPerChord);
}

export function effectiveWaveformForNode(state: AppState, node: GraphNode): WaveformOption {
  return node.waveformOverride ?? state.settings.waveform;
}

export function effectiveEffectsForNode(state: AppState, node: GraphNode): EffectOption {
  return node.effectsOverride ?? state.settings.effects;
}

export function effectiveBassPresetForNode(state: AppState, node: GraphNode): BassPresetOption {
  return state.settings.bassEnabled ? (node.bassPresetOverride ?? state.settings.bassPreset) : "off";
}
