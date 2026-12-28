import type { MetronomeSoundOption, TimeSignatureOption } from "./app-state";

export function playMetronomeClick(context: AudioContext, accented: boolean, startTime = context.currentTime): void {
  const now = Math.max(context.currentTime, startTime);
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.setValueAtTime(accented ? 1320 : 880, now);
  gain.gain.setValueAtTime(accented ? 0.16 : 0.1, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.05);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

let drumNoiseBuffer: AudioBuffer | null = null;

function playDrumNoise(context: AudioContext, frequency: number, duration: number, volume: number, now: number): void {
  if (!drumNoiseBuffer || drumNoiseBuffer.sampleRate !== context.sampleRate) {
    drumNoiseBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.2), context.sampleRate);
    const data = drumNoiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  const noise = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  noise.buffer = drumNoiseBuffer;
  filter.type = "highpass";
  filter.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(context.destination);
  noise.start(now);
  noise.stop(now + duration);
  noise.onended = () => {
    noise.disconnect();
    filter.disconnect();
    gain.disconnect();
  };
}

function playDrumKick(context: AudioContext, now: number): void {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.setValueAtTime(150, now);
  oscillator.frequency.exponentialRampToValueAtTime(45, now + 0.12);
  gain.gain.setValueAtTime(0.32, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.18);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

function playDrumTone(context: AudioContext, frequency: number, endFrequency: number, duration: number, volume: number, now: number): void {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(frequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + duration);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

export function playMetronomeDrums(
  context: AudioContext,
  pattern: Exclude<MetronomeSoundOption, "click">,
  signature: TimeSignatureOption,
  position: number,
  playHat: boolean,
  startTime = context.currentTime,
): void {
  const now = Math.max(context.currentTime, startTime);
  if (pattern === "half-time") {
    if (position === 0) playDrumKick(context, now);
    if (position === (signature === "6/8" ? 3 : 4)) playDrumNoise(context, 1000, 0.14, 0.20, now);
    if (playHat) playDrumNoise(context, 7000, position === 0 ? 0.12 : 0.035, 0.055, now);
    return;
  }
  if (pattern === "funk") {
    const kickPositions = signature === "4/4" ? [0, 3, 4] : signature === "3/4" ? [0, 3] : [0, 4];
    const snarePositions = signature === "4/4" ? [2, 6] : [signature === "3/4" ? 4 : 3];
    if (kickPositions.includes(position)) playDrumKick(context, now);
    if (snarePositions.includes(position)) {
      playDrumNoise(context, 1000, 0.14, 0.17, now);
      playDrumNoise(context, 2200, 0.09, 0.12, now);
    }
    if (playHat) playDrumNoise(context, 7000, 0.035, 0.055, now);
    return;
  }
  if (pattern === "latin") {
    const rimPositions = signature === "4/4" ? [2, 5, 7] : [2, 5];
    if (position === 0) playDrumKick(context, now);
    if (position === (signature === "4/4" ? 4 : 3)) playDrumTone(context, 230, 115, 0.16, 0.20, now);
    if (rimPositions.includes(position)) playDrumTone(context, 1800, 1200, 0.035, 0.10, now);
    if (playHat) playDrumNoise(context, 7000, 0.035, 0.055, now);
    return;
  }
  const kick = pattern === "four-on-floor"
    ? position % 2 === 0
    : position === 0 || (signature === "4/4" && position === 4);
  const snare = signature === "6/8"
    ? position === 3
    : signature === "3/4" ? position === 4 : position === 2 || position === 6;
  if (kick) playDrumKick(context, now);
  if (snare) playDrumNoise(context, 1000, 0.14, 0.20, now);
  if (playHat) playDrumNoise(context, 7000, 0.035, 0.055, now);
}
