import type { AppState } from "./app-state";
import { playMetronomeClick, playMetronomeDrums } from "./metronome-audio";
import { effectiveBeatsPerChordForNode } from "./settings-logic";

type MetronomeClockOptions = {
  getState: () => AppState;
  isPlaying: () => boolean;
  primaryCursor: () => number | null | undefined;
  audioContext: () => AudioContext | null;
  sendTimedNotes: (notes: number[], channel: number, duration: number, velocity: number, label: string) => void;
  setTimeout: (callback: () => void, delay: number) => number;
  clearTimeout: (id: number) => void;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createMetronomeClock(options: MetronomeClockOptions) {
  let timerId: number | null = null;
  let eighth = 0;

  function step(): void {
    if (!options.isPlaying()) return;
    const state = options.getState();
    const { bpm, swing, timeSignature, metronomeEnabled, metronomeBeat, metronomeSound } = state.settings;
    const eighthsPerBar = timeSignature === "3/4" || timeSignature === "6/8" ? 6 : 8;
    const position = eighth % eighthsPerBar;
    const playBeat = metronomeBeat === "eighth" || eighth % 2 === 0;
    if (metronomeEnabled && (metronomeSound !== "click" || playBeat)) {
      const midiAccented = position === 0 || (timeSignature === "6/8" && position === 3);
      if (metronomeSound === "click") {
        options.sendTimedNotes([midiAccented ? 37 : 42], state.settings.drumsMidiChannel, 50, midiAccented ? 112 : 82, "Metronome");
      } else {
        const midiKick = position === 0 || (timeSignature === "4/4" && position === 4) || metronomeSound === "four-on-floor" && position % 2 === 0;
        const midiSnare = timeSignature === "6/8" ? position === 3 : timeSignature === "3/4" ? position === 4 : position === 2 || position === 6;
        const midiNote = midiKick ? 36 : midiSnare ? 38 : playBeat ? 42 : 42;
        options.sendTimedNotes([midiNote], state.settings.drumsMidiChannel, 50, midiKick ? 112 : midiSnare ? 96 : 70, "Drums");
      }
      const context = options.audioContext();
      if (context && metronomeSound === "click") {
        playMetronomeClick(context, position === 0 || (timeSignature === "6/8" && position === 3));
      } else if (context && metronomeSound !== "click") {
        playMetronomeDrums(context, metronomeSound, timeSignature, position, playBeat);
      }
    }
    const cursor = options.primaryCursor();
    const subBeatChords = cursor !== undefined && effectiveBeatsPerChordForNode(state, cursor) < 1;
    const swingRatio = subBeatChords ? 0 : clamp(swing / 100, 0, 0.75);
    const multiplier = Math.floor(eighth / 2) % 2 === 0
      ? 1 + swingRatio * 0.5
      : 1 - swingRatio * 0.5;
    eighth += 1;
    timerId = options.setTimeout(step, (60000 / clamp(bpm, 40, 240)) * multiplier / 2);
  }

  return {
    start(): void {
      eighth = 0;
      step();
    },
    stop(): void {
      if (timerId !== null) {
        options.clearTimeout(timerId);
        timerId = null;
      }
    },
  };
}
