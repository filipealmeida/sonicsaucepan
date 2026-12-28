import { expect, test } from "@playwright/test";

test("live edits and sound toggles keep loop, bass and rhythm audio on one clock", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sonic-saucepan-settings-v1", JSON.stringify({
      bpm: 120, beatsPerChord: 1, swing: 0, humanizeAmount: 0,
      waveform: "square", effects: "none", bassEnabled: true, bassPreset: "stride",
      metronomeEnabled: true, metronomeBeat: "quarter", metronomeSound: "click",
      alwaysPlayChords: false,
    }));
    localStorage.setItem("sonic-saucepan-session-graph-v1", JSON.stringify({
      headId: 0, headIds: [0, 1], selectedNodeId: 0, nextNodeId: 2,
      nodes: {
        0: { id: 0, nextId: 0, chordName: "C", customChordEnabled: true, customChordRawInput: "60" },
        1: { id: 1, nextId: 1, chordName: "C", customChordEnabled: true, customChordRawInput: "60" },
      },
    }));
    window.syncOnsets = [];
    const values = new WeakMap();
    const setValue = AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime = function (value, time) {
      values.set(this, value);
      return setValue.call(this, value, time);
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (time = 0) {
      const frequency = values.get(this.frequency) ?? this.frequency.value;
      const detune = values.get(this.detune) ?? this.detune.value;
      const kind = this.type === "square" && detune === 0 && frequency > 261 && frequency < 262 ? "chord"
        : this.type === "sine" && frequency < 200 ? "bass"
        : this.type === "sine" && frequency >= 880 ? "rhythm" : null;
      if (kind) window.syncOnsets.push({ kind, frequency, time, scheduledAt: this.context.currentTime });
      return start.call(this, time);
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Play loop", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.syncOnsets.filter((e) => e.kind === "rhythm").length)).toBeGreaterThanOrEqual(3);

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add chord to loop 2", exact: true }).click();
  await expect(page.locator(".step-chip")).toHaveCount(3);
  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name: "Add parallel loop", exact: true }).click();
  await page.locator("[data-chord-index]").first().click();
  await expect(page.locator(".progression-group")).toHaveCount(3);

  await page.locator("[data-focus-key='sound']").click();
  const sound = page.getByRole("dialog", { name: "Sound", exact: true });
  await sound.getByRole("button", { name: "Bass on", exact: true }).click();
  await sound.locator("[data-perform-action='toggle-metronome']").click();
  const before = await page.evaluate(() => window.syncOnsets.filter((e) => e.kind === "chord").length);
  await expect.poll(() => page.evaluate(() => window.syncOnsets.filter((e) => e.kind === "chord").length)).toBeGreaterThan(before + 3);
  await sound.getByRole("button", { name: "Bass off", exact: true }).click();
  await sound.locator("[data-perform-action='toggle-metronome']").click();
  await sound.getByLabel("Metronome Sound").selectOption("four-on-floor");
  await sound.getByRole("button", { name: "Close Sound" }).click();
  const bassBefore = await page.evaluate(() => window.syncOnsets.filter((e) => e.kind === "bass").length);
  await expect.poll(() => page.evaluate(() => window.syncOnsets.filter((e) => e.kind === "bass").length)).toBeGreaterThan(bassBefore + 6);
  await page.getByRole("button", { name: "Pause loop", exact: true }).click();

  const onsets = await page.evaluate(() => window.syncOnsets);
  const chords = onsets.filter((e) => e.kind === "chord");
  const beats = [...new Set(chords.map((e) => e.time))];
  expect(beats.length).toBeGreaterThanOrEqual(6);
  for (const event of onsets) {
    if (event.kind === "chord") continue;
    expect(Math.min(...beats.map((beat) => Math.abs(beat - event.time)))).toBeLessThan(0.001);
  }
  for (const beat of beats) {
    expect(chords.filter((e) => Math.abs(e.time - beat) < 0.001).length).toBeGreaterThanOrEqual(2);
  }
  for (const beat of beats.slice(1)) {
    const beatNumber = (beat - beats[0]) / 0.5;
    expect(Math.abs(beatNumber - Math.round(beatNumber))).toBeLessThan(0.002);
  }
});
