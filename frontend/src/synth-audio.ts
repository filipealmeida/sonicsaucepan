import type { EffectOption, EffectRack, EqualizerSettings, WaveformOption } from "./app-state";

type EnvelopeParams = {
  attackSec: number;
  decaySec: number;
  sustainLevel: number;
  releaseSec: number;
};

const CHORD_ENVELOPE: EnvelopeParams = {
  attackSec: 0.016,
  decaySec: 0.09,
  sustainLevel: 0.72,
  releaseSec: 0.11,
};
const BASS_ENVELOPE: EnvelopeParams = {
  attackSec: 0.008,
  decaySec: 0.08,
  sustainLevel: 0.64,
  releaseSec: 0.095,
};
const HUMANIZE_ONSET_SEC = 0.004;
const HUMANIZE_DETUNE_CENTS = 3.5;
const CHORD_UNISON_DETUNE_CENTS = 7;

type SynthLayer = {
  waveform: OscillatorType;
  gain: number;
  detuneCents: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function randomCentered(amount: number): number {
  return (Math.random() * 2 - 1) * amount;
}

export function computeAccent(beatWithinChord: number, stepsPerChord: number, strengthPercent: number): number {
  let baseAccent = 1;
  if (beatWithinChord > 0) {
    const midpoint = Math.max(1, Math.floor(stepsPerChord / 2));
    baseAccent = stepsPerChord >= 4 && beatWithinChord === midpoint ? 0.86 : 0.76;
  }
  const strength = clamp(strengthPercent / 100, 0, 1.5);
  return 1 - (1 - baseAccent) * strength;
}

function scheduleAdsrEnvelope(
  gainParam: AudioParam,
  startTime: number,
  noteDurationSec: number,
  peak: number,
  envelope: EnvelopeParams,
): void {
  const duration = Math.max(0.04, noteDurationSec);
  const attackEnd = startTime + Math.min(envelope.attackSec, duration * 0.35);
  const decayEnd = Math.min(attackEnd + envelope.decaySec, startTime + duration * 0.72);
  const sustainValue = Math.max(0.0001, peak * clamp(envelope.sustainLevel, 0, 1));
  const releaseStart = Math.max(decayEnd, startTime + duration - envelope.releaseSec);
  const releaseEnd = startTime + duration;

  gainParam.setValueAtTime(0.0001, startTime);
  gainParam.linearRampToValueAtTime(Math.max(0.0002, peak), attackEnd);
  gainParam.linearRampToValueAtTime(sustainValue, decayEnd);
  gainParam.setValueAtTime(sustainValue, releaseStart);
  gainParam.exponentialRampToValueAtTime(0.0001, releaseEnd);
}

function chordLayersForWaveform(waveform: WaveformOption, chorusDepthCents: number, widthPercent: number): SynthLayer[] {
  const widthScale = clamp(widthPercent / 100, 0, 1.6);
  const base: SynthLayer = { waveform, gain: 0.56, detuneCents: 0 };
  return [
    base,
    { waveform, gain: 0.21, detuneCents: (CHORD_UNISON_DETUNE_CENTS + chorusDepthCents) * widthScale },
    { waveform, gain: 0.21, detuneCents: (-CHORD_UNISON_DETUNE_CENTS - chorusDepthCents) * widthScale },
    { waveform: "triangle", gain: 0.14, detuneCents: 0 },
  ];
}

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function renderBassAudio(
  context: AudioContext, midiNotes: number[], beatMs: number,
  options?: { velocity?: number; humanize?: boolean; accent?: number; humanizeAmount?: number; startTime?: number },
): void {
  const now = Math.max(context.currentTime, options?.startTime ?? context.currentTime);
  const sustainSec = Math.max(0.07, (beatMs * 0.78) / 1000);
  const velocity = clamp(options?.velocity ?? 1, 0.2, 1.2);
  const accent = clamp(options?.accent ?? 1, 0.6, 1.15);
  const humanize = options?.humanize !== false;
  const humanizeDepth = clamp(options?.humanizeAmount ?? 1, 0, 1);
  const master = context.createGain();
  master.connect(context.destination);
  master.gain.setValueAtTime(clamp(0.9 * velocity * accent, 0.2, 1.15), now);

  midiNotes.forEach((midi, i) => {
    const baseFreq = midiToFrequency(midi);
    const onsetJitter = humanize ? randomCentered(HUMANIZE_ONSET_SEC * 0.75 * humanizeDepth) : 0;
    const startAt = Math.max(now, now + i * 0.004 + onsetJitter);
    const detuneJitter = humanize ? randomCentered(HUMANIZE_DETUNE_CENTS * humanizeDepth) : 0;
    const peak = (0.28 / Math.max(1, midiNotes.length)) * velocity * accent;

    const subOsc = context.createOscillator();
    const subGain = context.createGain();
    subOsc.type = "sine";
    subOsc.frequency.setValueAtTime(baseFreq, startAt);
    subOsc.detune.setValueAtTime(detuneJitter * 0.3, startAt);
    scheduleAdsrEnvelope(subGain.gain, startAt, sustainSec, peak, BASS_ENVELOPE);
    subOsc.connect(subGain);
    subGain.connect(master);

    const bodyOsc = context.createOscillator();
    const bodyGain = context.createGain();
    bodyOsc.type = "triangle";
    bodyOsc.frequency.setValueAtTime(baseFreq, startAt);
    bodyOsc.detune.setValueAtTime(5 + detuneJitter, startAt);
    scheduleAdsrEnvelope(bodyGain.gain, startAt, sustainSec, peak * 0.72, BASS_ENVELOPE);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(master);

    subOsc.start(startAt);
    bodyOsc.start(startAt + 0.0015);
    subOsc.stop(startAt + sustainSec + 0.06);
    bodyOsc.stop(startAt + sustainSec + 0.06);
  });
}

export function renderChordAudio(
  context: AudioContext, midiNotes: number[], waveform: WaveformOption, effects: EffectOption,
  options?: { sustainMs?: number; velocity?: number; humanize?: boolean; humanizeAmount?: number; layerWidth?: number; effectRack?: EffectRack; output?: AudioNode; arpeggiate?: boolean; startTime?: number },
): void {
  if (midiNotes.length === 0) {
    return;
  }
  const orderedNotes = options?.arpeggiate ? [...midiNotes].sort((a, b) => a - b) : midiNotes;
  const frequencies = orderedNotes.map(midiToFrequency);
  const now = Math.max(context.currentTime, options?.startTime ?? context.currentTime);
  // sustain until just before the next chord; default to 1.1s for manual preview
  const sustainSec = options?.sustainMs !== undefined ? options.sustainMs / 1000 : 1.1;
  const velocity = clamp(options?.velocity ?? 1, 0.25, 1.25);
  const humanize = options?.humanize !== false;
  const humanizeDepth = clamp(options?.humanizeAmount ?? 1, 0, 1);
  const layerWidth = clamp(options?.layerWidth ?? 58, 0, 100);
  const master = context.createGain();
  const output = options?.output ?? context.destination;
  const dryOutput = context.createGain();
  dryOutput.gain.setValueAtTime(1, now);
  master.connect(dryOutput);
  dryOutput.connect(output);

  if (options?.effectRack?.delayEnabled ?? effects === "delay") {
    const delay = context.createDelay();
    const feedback = context.createGain();
    const wet = context.createGain();
    delay.delayTime.setValueAtTime((options?.effectRack?.delayTime ?? 220) / 1000, now);
    feedback.gain.setValueAtTime((options?.effectRack?.delayFeedback ?? 32) / 100, now);
    wet.gain.setValueAtTime((options?.effectRack?.delayMix ?? 24) / 100, now);
    master.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(output);
  }

  master.gain.setValueAtTime(clamp(0.86 * velocity, 0.2, 1.25), now);

  const detuneSpread = options?.effectRack
    ? (options.effectRack.chorusEnabled ? options.effectRack.chorusDepth : 0)
    : (effects === "chorus" ? 7 : 0);
  const layers = chordLayersForWaveform(waveform, detuneSpread, layerWidth);
  const arpeggioStepSec = sustainSec / frequencies.length;

  frequencies.forEach((frequency, index) => {
    const noteStart = options?.arpeggiate ? index * arpeggioStepSec : index * 0.004;
    const noteDuration = options?.arpeggiate ? arpeggioStepSec * 0.9 : sustainSec;
    const baseStart = now + noteStart + (humanize ? randomCentered(HUMANIZE_ONSET_SEC * humanizeDepth) : 0);
    const startAt = Math.max(now, baseStart);
    const voicePeak = (0.24 / Math.max(1, frequencies.length)) * velocity;
    layers.forEach((layer, layerIndex) => {
      const oscillator = context.createOscillator();
      const voiceGain = context.createGain();
      const detuneJitter = humanize ? randomCentered(HUMANIZE_DETUNE_CENTS * humanizeDepth) : 0;
      oscillator.type = layer.waveform;
      oscillator.frequency.setValueAtTime(frequency, startAt);
      oscillator.detune.setValueAtTime(layer.detuneCents + detuneJitter, startAt);
      scheduleAdsrEnvelope(voiceGain.gain, startAt, noteDuration, voicePeak * layer.gain, CHORD_ENVELOPE);
      oscillator.connect(voiceGain);
      voiceGain.connect(master);
      oscillator.start(startAt + layerIndex * 0.0012);
      oscillator.stop(startAt + noteDuration + 0.06 + layerIndex * 0.0012);
    });
  });
}

export const PERFORMANCE_FILTER_TYPES = ["lowpass", "highpass", "bandpass", "notch"] as const;
export type PerformanceFilter = typeof PERFORMANCE_FILTER_TYPES[number];

export function createChordOutput(context: AudioContext): {
  input: GainNode;
  setFilter: (type: PerformanceFilter, active: boolean, cutoff: number, resonance: number) => void;
  setEqualizer: (settings: EqualizerSettings) => void;
} {
  function createFilter(type: PerformanceFilter) {
    const input = context.createGain();
    const output = context.createGain();
    const dry = context.createGain();
    const wet = context.createGain();
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(1000, context.currentTime);
    wet.gain.setValueAtTime(0, context.currentTime);
    input.connect(dry);
    dry.connect(output);
    input.connect(filter);
    filter.connect(wet);
    wet.connect(output);
    return {
      input,
      output,
      set(active: boolean, cutoff: number, resonance: number) {
        const now = context.currentTime;
        filter.frequency.setTargetAtTime(clamp(cutoff, 100, 12000), now, 0.02);
        filter.Q.setTargetAtTime(clamp(resonance, 0, 12), now, 0.02);
        dry.gain.setTargetAtTime(active ? 0 : 1, now, 0.02);
        wet.gain.setTargetAtTime(active ? 1 : 0, now, 0.02);
      },
    };
  }
  const filters = {
    lowpass: createFilter("lowpass"),
    highpass: createFilter("highpass"),
    bandpass: createFilter("bandpass"),
    notch: createFilter("notch"),
  };
  for (let index = 0; index < PERFORMANCE_FILTER_TYPES.length - 1; index += 1) {
    filters[PERFORMANCE_FILTER_TYPES[index]].output.connect(filters[PERFORMANCE_FILTER_TYPES[index + 1]].input);
  }
  const low = context.createBiquadFilter();
  const mid = context.createBiquadFilter();
  const high = context.createBiquadFilter();
  low.type = "lowshelf";
  mid.type = "peaking";
  high.type = "highshelf";
  low.frequency.setValueAtTime(200, context.currentTime);
  mid.frequency.setValueAtTime(1000, context.currentTime);
  mid.Q.setValueAtTime(1, context.currentTime);
  high.frequency.setValueAtTime(4000, context.currentTime);
  filters.notch.output.connect(low);
  low.connect(mid);
  mid.connect(high);
  high.connect(context.destination);
  return {
    input: filters.lowpass.input,
    setFilter(type, active, cutoff, resonance) {
      filters[type].set(active, cutoff, resonance);
    },
    setEqualizer(settings) {
      for (const [filter, gain] of [[low, settings.low], [mid, settings.mid], [high, settings.high]] as const) {
        filter.gain.setTargetAtTime(clamp(gain, -12, 12), context.currentTime, 0.02);
      }
    },
  };
}
