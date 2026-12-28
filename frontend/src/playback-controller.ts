import type { AppState } from "./app-state";
import { graphHeadIds } from "./loop-graph";
import { currentPerformStepBeats, type PerformTrackState } from "./playback-step";

type PlaybackControllerOptions = {
  getState: () => AppState;
  prepareAudio: () => boolean;
  onStart: () => void;
  onStop: () => void;
  updatePlayingSteps: () => void;
  performStep: (track: PerformTrackState, startTime: number) => void;
  metronome: { step: (eighth: number, startTime: number) => void };
  audioTime: () => number;
  setStatus: (status: string) => void;
  setTimeout: (callback: () => void, delay: number) => number;
  clearTimeout: (id: number) => void;
};

export function createPlaybackController(options: PlaybackControllerOptions) {
  const ticksPerBeat = 8;
  // UI work and timers share the main thread; leave enough time for ordinary
  // mobile interactions before the audio render thread needs the next event.
  const audioLeadMs = 150;
  let playing = false;
  let timerId: number | null = null;
  let tick = 0;
  let deadlineMs = 0;
  const tracks: Record<number, PerformTrackState> = {};
  const nextSteps = new Map<number, number>();

  function stop(): void {
    if (timerId !== null) options.clearTimeout(timerId);
    timerId = null;
    nextSteps.clear();
    Object.keys(tracks).forEach((key) => {
      delete tracks[Number(key)];
    });
    playing = false;
    options.onStop();
  }

  function step(): void {
    if (!playing) return;
    // Keep normal callback jitter out of the tempo; rebase all sections together
    // after a stall rather than replaying a burst of overdue notes.
    const now = options.audioTime() * 1000;
    if (now > deadlineMs + audioLeadMs) deadlineMs = now;
    const startTime = (deadlineMs + audioLeadMs) / 1000;
    Object.values(tracks).forEach((track) => {
      if (!playing || tracks[track.headId] !== track) return;
      if ((nextSteps.get(track.headId) ?? Infinity) > tick) return;
      options.performStep(track, startTime);
      if (!playing || tracks[track.headId] !== track) return;
      track.stepCount += 1;
      nextSteps.set(track.headId, tick + currentPerformStepBeats(track, options.getState()) * ticksPerBeat);
    });
    if (tick % 4 === 0) options.metronome.step(tick / 4, startTime);
    if (!playing) return;
    const { bpm, swing } = options.getState().settings;
    const beatMs = 60000 / Math.min(240, Math.max(40, bpm));
    const swingRatio = Math.min(0.75, Math.max(0, swing / 100));
    const multiplier = Math.floor(tick / ticksPerBeat) % 2 === 0
      ? 1 + swingRatio * 0.5
      : 1 - swingRatio * 0.5;
    deadlineMs += beatMs * multiplier / ticksPerBeat;
    tick += 1;
    timerId = options.setTimeout(step, Math.max(0, deadlineMs - options.audioTime() * 1000));
  }

  function startTrack(headId: number, pulseColorIndex: number, cursorNodeId: number | null = null): void {
    const track: PerformTrackState = {
      headId,
      pulseColorIndex,
      cursorNodeId,
      stepCount: 0,
      beatWithinChord: 0,
      currentChordSteps: 1,
      transition: null,
    };
    tracks[headId] = track;
    nextSteps.set(headId, Math.ceil(tick / ticksPerBeat) * ticksPerBeat);
  }

  function start(resetCursor = true): void {
    const previousTracks = { ...tracks };
    stop();
    const headIds = graphHeadIds(options.getState().graph);
    if (headIds.length === 0 || !options.prepareAudio()) return;
    options.onStart();
    playing = true;
    tick = 0;
    deadlineMs = options.audioTime() * 1000;
    headIds.forEach((headId, headIndex) => {
      startTrack(headId, headIndex, resetCursor ? null : (previousTracks[headId]?.cursorNodeId ?? null));
    });
    step();
  }

  function toggle(): void {
    const state = options.getState();
    if (playing) {
      stop();
      options.setStatus("Loop paused");
      return;
    }
    if (graphHeadIds(state.graph).length === 0) return;
    const metronomeWasEnabled = state.settings.metronomeEnabled;
    start();
    if (playing && (!metronomeWasEnabled || options.getState().settings.metronomeEnabled)) {
      options.setStatus("Playing loop");
    }
  }

  function syncTracks(): void {
    if (!playing) return;
    const headIds = graphHeadIds(options.getState().graph);
    Object.values(tracks).forEach((track) => {
      if (headIds.includes(track.headId)) return;
      nextSteps.delete(track.headId);
      delete tracks[track.headId];
    });
    headIds.forEach((headId, index) => {
      if (!tracks[headId]) startTrack(headId, index);
    });
    if (headIds.length === 0) {
      stop();
      return;
    }
    options.updatePlayingSteps();
  }

  return { get playing() { return playing; }, tracks, stop, start, toggle, syncTracks };
}
