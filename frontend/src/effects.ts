import type { EffectOption, EffectRack } from "./app-state";

export function effectRackFromLegacy(effect: EffectOption): EffectRack {
  return {
    chorusEnabled: effect === "chorus",
    chorusDepth: 7,
    delayEnabled: effect === "delay",
    delayTime: 220,
    delayFeedback: 32,
    delayMix: 24,
  };
}
