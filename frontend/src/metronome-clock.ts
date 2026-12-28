import type { AppState } from "./app-state";
import { playMetronomeClick, playMetronomeDrums } from "./metronome-audio";

type MetronomeClockOptions = {
  getState: () => AppState;
  isPlaying: () => boolean;
  audioContext: () => AudioContext | null;
  sendTimedNotes: (notes: number[], channel: number, duration: number, velocity: number, label: string, startTime: number) => void;
};

export function createMetronomeClock(options: MetronomeClockOptions) {
  function step(eighth: number, startTime: number): void {
    if (!options.isPlaying()) return;
    const state = options.getState();
    const { timeSignature, metronomeEnabled, metronomeBeat, metronomeSound } = state.settings;
    const eighthsPerBar = timeSignature === "3/4" || timeSignature === "6/8" ? 6 : 8;
    const position = eighth % eighthsPerBar;
    const playBeat = metronomeBeat === "eighth" || eighth % 2 === 0;
    if (metronomeEnabled && (metronomeSound !== "click" || playBeat)) {
      const midiAccented = position === 0 || (timeSignature === "6/8" && position === 3);
      if (metronomeSound === "click") {
        options.sendTimedNotes([midiAccented ? 37 : 42], state.settings.drumsMidiChannel, 50, midiAccented ? 112 : 82, "Metronome", startTime);
      } else {
        const midiKick = position === 0 || (timeSignature === "4/4" && position === 4) || metronomeSound === "four-on-floor" && position % 2 === 0;
        const midiSnare = timeSignature === "6/8" ? position === 3 : timeSignature === "3/4" ? position === 4 : position === 2 || position === 6;
        const midiNote = midiKick ? 36 : midiSnare ? 38 : playBeat ? 42 : 42;
        options.sendTimedNotes([midiNote], state.settings.drumsMidiChannel, 50, midiKick ? 112 : midiSnare ? 96 : 70, "Drums", startTime);
      }
      const context = options.audioContext();
      if (context && metronomeSound === "click") {
        playMetronomeClick(context, position === 0 || (timeSignature === "6/8" && position === 3), startTime);
      } else if (context && metronomeSound !== "click") {
        playMetronomeDrums(context, metronomeSound, timeSignature, position, playBeat, startTime);
      }
    }
  }

  return { step };
}
