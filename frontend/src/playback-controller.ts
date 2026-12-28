import type { AppState } from "./app-state";
import { graphHeadIds } from "./loop-graph";
import { currentPerformStepMs, type PerformTrackState } from "./playback-step";

type PlaybackControllerOptions = {
  getState: () => AppState;
  isEditing: () => boolean;
  prepareAudio: () => boolean;
  onStart: () => void;
  onStop: () => void;
  updatePlayingSteps: () => void;
  performStep: (track: PerformTrackState) => void;
  metronome: { start: () => void; stop: () => void };
  setStatus: (status: string) => void;
  setTimeout: (callback: () => void, delay: number) => number;
  clearTimeout: (id: number) => void;
};

export function createPlaybackController(options: PlaybackControllerOptions) {
  let playing = false;
  const tracks: Record<number, PerformTrackState> = {};

  function stop(): void {
    options.metronome.stop();
    Object.values(tracks).forEach((track) => {
      if (track.timerId !== null) {
        options.clearTimeout(track.timerId);
        track.timerId = null;
      }
    });
    Object.keys(tracks).forEach((key) => {
      delete tracks[Number(key)];
    });
    playing = false;
    options.onStop();
  }

  function schedule(track: PerformTrackState): void {
    if (!playing) return;
    const delayMs = currentPerformStepMs(track, options.getState());
    track.timerId = options.setTimeout(() => {
      if (!playing) return;
      track.stepCount += 1;
      options.performStep(track);
      schedule(track);
    }, delayMs);
  }

  function startTrack(headId: number, pulseColorIndex: number, cursorNodeId: number | null = null): void {
    const track: PerformTrackState = {
      headId,
      pulseColorIndex,
      cursorNodeId,
      stepCount: 0,
      beatWithinChord: 0,
      currentChordSteps: 1,
      timerId: null,
      transition: null,
    };
    tracks[headId] = track;
    options.performStep(track);
    schedule(track);
  }

  function start(resetCursor = true): void {
    const previousTracks = { ...tracks };
    stop();
    const headIds = graphHeadIds(options.getState().graph);
    if (headIds.length === 0 || !options.prepareAudio()) return;
    options.onStart();
    playing = true;
    headIds.forEach((headId, headIndex) => {
      startTrack(headId, headIndex, resetCursor ? null : (previousTracks[headId]?.cursorNodeId ?? null));
    });
    options.metronome.start();
  }

  function toggle(): void {
    if (!options.isEditing()) return;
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
    const headIds = graphHeadIds(options.getState().graph);
    Object.values(tracks).forEach((track) => {
      if (headIds.includes(track.headId)) return;
      if (track.timerId !== null) options.clearTimeout(track.timerId);
      delete tracks[track.headId];
    });
    headIds.forEach((headId, index) => {
      if (!tracks[headId]) startTrack(headId, index);
    });
    options.updatePlayingSteps();
  }

  return { get playing() { return playing; }, tracks, stop, start, toggle, syncTracks };
}
