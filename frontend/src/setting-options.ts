import type { BassPresetOption, EffectOption, TimeSignatureOption, WaveformOption } from "./app-state";

export const WAVEFORMS: WaveformOption[] = ["sine", "triangle", "sawtooth", "square"];
export const TIME_SIGNATURES: TimeSignatureOption[] = ["4/4", "3/4", "6/8"];
export const EFFECT_OPTIONS: EffectOption[] = ["none", "delay", "chorus"];
export const BASS_PRESET_OPTIONS: BassPresetOption[] = ["off", "root", "root-octave", "root-fifth", "oom-pah", "stride"];
export const BASS_PRESET_LABELS: Record<BassPresetOption, string> = {
  off: "Off",
  root: "Root",
  "root-octave": "Root + Octave",
  "root-fifth": "Root + Fifth",
  "oom-pah": "Oom-pah",
  stride: "Stride",
};
