import type { AppSettings } from "./app-state";
import { BASS_PRESET_LABELS } from "./setting-options";

export function soundSummaries(settings: AppSettings): Record<string, string> {
  const rack = settings.effectRack;
  const soundLabels = {
    click: "Click", backbeat: "Drums: Backbeat", "four-on-floor": "Drums: Four on the floor",
    "half-time": "Drums: Half-time", funk: "Drums: Funk", latin: "Drums: Latin-inspired",
  };
  const bass = BASS_PRESET_LABELS[settings.bassPreset];
  return {
    chord: `Global: ${settings.waveform[0].toUpperCase() + settings.waveform.slice(1)} · ${settings.chordPlaybackStyle === "arpeggio" ? "Ascending arpeggio" : "Block chords"}`,
    bass: `Global bass: ${settings.bassEnabled ? "On" : "Off"} · Pattern: ${bass}`,
    bassState: !settings.bassEnabled
      ? "Bass is silent for all chords, including overrides. The global pattern is retained."
      : settings.bassPreset === "off"
        ? "The global pattern is silent; chords with bass overrides can still play."
        : "Chords can override the global bass pattern.",
    rhythm: `${settings.metronomeEnabled ? "On" : "Off"} · ${soundLabels[settings.metronomeSound]} · ${settings.metronomeBeat === "eighth" ? "Eighth" : "Quarter"} notes`,
    rhythmState: settings.metronomeEnabled
      ? "The metronome plays with the loop."
      : "The metronome is silent; its sound and beat settings are retained.",
    effects: `Chorus ${rack?.chorusEnabled || (!rack && settings.effects === "chorus") ? "on" : "off"} · Delay ${rack?.delayEnabled || (!rack && settings.effects === "delay") ? "on" : "off"}`,
    chorus: `Width: ${rack?.chorusDepth ?? 7} cents`,
    delay: `Time: ${rack?.delayTime ?? 220} ms · Feedback: ${rack?.delayFeedback ?? 32}% · Mix: ${rack?.delayMix ?? 24}%`,
  };
}
