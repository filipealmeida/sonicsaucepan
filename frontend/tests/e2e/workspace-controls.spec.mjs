import { expect, test } from "@playwright/test";
import { installPlaybackClock } from "./playback-clock.mjs";

const graph = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("sonic-saucepan-session-graph-v1")));
const keyButton = (page) => page.getByRole("button", { name: /Change key and tempo/ });
const popover = (page) => page.getByRole("dialog", { name: "Key and tempo" });

test("progression plus appends to the chosen loop and selects the new chord", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Play loop" }).click();
  await page.getByRole("button", { name: "Add chord to loop 1" }).click();
  await expect(page.locator(".progression-group").first().locator(".step-chip")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  const secondChord = page.locator("[data-chord-index]").nth(1);
  const name = await secondChord.locator("strong").innerText();
  await secondChord.click();

  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name: "Add parallel loop" }).click();
  await page.locator("[data-chord-index]").nth(2).click();
  await expect(page.locator(".progression-group")).toHaveCount(2);
  const firstLoop = page.locator(".progression-group").first();
  const secondLoop = page.locator(".progression-group").nth(1);
  const before = await graph(page);
  const firstHead = before.headIds[0];
  const lastId = before.nodes[firstHead].nextId;
  const secondHead = before.headIds[1];
  await firstLoop.getByRole("button", { name: "Add chord to loop 1" }).click();
  const after = await graph(page);
  const addedId = after.selectedNodeId;
  expect(after.nodes[lastId].nextId).toBe(addedId);
  expect(after.nodes[addedId].nextId).toBe(firstHead);
  expect(after.nodes[addedId].chordName).toBe(before.nodes[lastId].chordName);
  expect(after.nodes[secondHead]).toEqual(before.nodes[secondHead]);
  await expect(firstLoop.locator(".step-chip")).toHaveCount(3);
  await expect(secondLoop.locator(".step-chip")).toHaveCount(1);
  await expect(firstLoop.locator(".step-chip.selected")).toContainText(name);
  await expect(firstLoop.locator(".step-chip.selected")).toBeFocused();
  await expect(page.locator(".picker-choice-row")).toContainText(`Replace ${name} with`);

  await page.locator("[data-chord-index]").first().click();
  await expect(firstLoop.locator(".step-chip.selected")).toContainText("C");
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(firstLoop.locator(".step-chip.selected")).toContainText(name);
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(firstLoop.locator(".step-chip")).toHaveCount(2);

  await page.locator("[data-action='loop-mode']").click();
  await secondLoop.getByRole("button", { name: "Add chord to loop 2" }).click();
  await expect(secondLoop.locator(".step-chip")).toHaveCount(2);
  await expect(secondLoop.locator(".step-chip.selected")).toBeFocused();
});

test("voicing dials update playback, compact piano and saved loops", async ({ page }) => {
  await page.addInitScript(() => {
    window.__voicingMidi = [];
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({ outputs: new Map([["keys", { id: "keys", name: "Test keys", send(data) { window.__voicingMidi.push(data); } }]]), onstatechange: null }),
    });
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const graph = JSON.parse(localStorage.getItem(key));
    const node = graph.nodes[graph.headId];
    node.customChordEnabled = true;
    node.customChordRawInput = "60 64 67 72";
    node.customChordInputKind = "midi";
    localStorage.setItem(key, JSON.stringify(graph));
  });
  await page.reload();
  await page.locator(".midi-button").click();
  const midi = page.getByRole("dialog", { name: "MIDI", exact: true });
  await midi.getByLabel("MIDI", { exact: true }).check();
  await midi.getByRole("button", { name: "Close settings" }).click();
  await page.locator(".transport").getByRole("button", { name: "Voicing" }).click();
  const voicing = page.getByRole("dialog", { name: "Voicing", exact: true });
  await voicing.getByLabel("Chord voicing mode").selectOption("note");
  const chordDial = voicing.getByRole("slider", { name: "Chord voicing dial" });
  const box = await chordDial.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2, { steps: 8 });
  await expect(chordDial).toHaveAttribute("aria-valuetext", "D#4");
  await page.mouse.move(box.x + box.width / 2, box.y + 8, { steps: 8 });
  await page.mouse.up();
  await expect(chordDial).toHaveAttribute("aria-valuetext", "C4");
  await chordDial.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  await expect(chordDial).toHaveAttribute("aria-valuetext", "G3");
  await voicing.getByLabel("Bass voicing mode").selectOption("note");
  const bassDial = voicing.getByRole("slider", { name: "Bass voicing dial" });
  await bassDial.focus();
  for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowRight");
  await expect(bassDial).toHaveAttribute("aria-valuetext", "G2");
  await voicing.getByRole("button", { name: "Close voicing" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /CHORD NOTES/ }).click();
  await page.getByRole("button", { name: "Compact", exact: true }).click();
  await expect(page.getByRole("group", { name: "Piano voicing: G3, C4, E4" })).toBeVisible();
  await page.evaluate(() => { window.__voicingMidi = []; });
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.__voicingMidi.filter((data) => data[0] === 144).map((data) => data[1]))).toEqual([55, 60, 64]);
  await expect.poll(() => page.evaluate(() => window.__voicingMidi.some((data) => data[0] === 145 && data[1] === 48))).toBe(true);
  await page.getByRole("button", { name: "Pause loop" }).click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await page.getByRole("button", { name: "Save new loop" }).click();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("sonic-saucepan-saved-loops-v1"))[0].settings);
  expect(stored.chordVoicing).toEqual({ mode: "note", octaves: 0, pointer: 55 });
  expect(stored.bassVoicing).toEqual({ mode: "note", octaves: 0, pointer: 43 });
  await page.reload();
  await page.locator(".transport").getByRole("button", { name: "Voicing" }).click();
  await expect(page.getByRole("slider", { name: "Chord voicing dial" })).toHaveAttribute("aria-valuetext", "G3");
  await expect(page.getByRole("slider", { name: "Bass voicing dial" })).toHaveAttribute("aria-valuetext", "G2");
  await page.getByLabel("Chord voicing mode").selectOption("octave");
  await voicing.getByRole("button", { name: "Close voicing" }).click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await page.locator("[data-saved-loop-id]").first().click();
  await page.getByRole("button", { name: "Discard and continue" }).click();
  await page.locator(".transport").getByRole("button", { name: "Voicing" }).click();
  await expect(page.getByRole("slider", { name: "Chord voicing dial" })).toHaveAttribute("aria-valuetext", "G3");
  await expect(page.getByRole("slider", { name: "Bass voicing dial" })).toHaveAttribute("aria-valuetext", "G2");
});

test("live voicing changes apply at the next unscheduled bass beat and chord boundary", async ({ page }) => {
  await installPlaybackClock(page, "__voicingMidi");
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.evaluate(() => {
    const graphKey = "sonic-saucepan-session-graph-v1";
    const graph = JSON.parse(localStorage.getItem(graphKey));
    Object.assign(graph.nodes[graph.headId], { customChordEnabled: true, customChordRawInput: "60 64 67 72", customChordInputKind: "midi" });
    localStorage.setItem(graphKey, JSON.stringify(graph));
    const key = "sonic-saucepan-settings-v1";
    const settings = JSON.parse(localStorage.getItem(key)) ?? {};
    Object.assign(settings, { bpm: 120, beatsPerChord: 2, bassEnabled: true, bassPreset: "stride", humanizeAmount: 0 });
    localStorage.setItem(key, JSON.stringify(settings));
  });
  await page.reload();
  await page.locator(".midi-button").click();
  const midi = page.getByRole("dialog", { name: "MIDI", exact: true });
  await midi.getByLabel("MIDI", { exact: true }).check();
  await midi.getByRole("button", { name: "Close settings" }).click();
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  await page.evaluate(() => { window.__voicingMidi = []; });
  await page.getByRole("button", { name: "Play loop" }).click();
  await page.clock.runFor(160);
  const notes = () => page.evaluate(() => window.__voicingMidi.filter((data) => data[0] === 144 || data[0] === 145).map((data) => data.slice(0, 2)));
  expect(await notes()).toEqual([[144, 60], [144, 64], [144, 67], [144, 72], [145, 36]]);
  const trigger = page.locator(".transport").getByRole("button", { name: "Voicing" });
  await trigger.click();
  const panel = page.getByRole("dialog", { name: "Voicing", exact: true });
  await panel.getByLabel("Chord voicing mode").selectOption("note");
  const chordSlider = panel.getByLabel("Chord voicing slider");
  await chordSlider.focus();
  await chordSlider.fill("55");
  await expect(chordSlider).toBeFocused();
  await panel.getByLabel("Bass voicing mode").selectOption("note");
  const bassSlider = panel.getByLabel("Bass voicing slider");
  await bassSlider.focus();
  await bassSlider.fill("43");
  await expect(bassSlider).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".transport [data-action='perform']")).toHaveAttribute("aria-label", "Pause loop");
  await page.clock.runFor(500);
  expect(await notes()).toEqual([[144, 60], [144, 64], [144, 67], [144, 72], [145, 36], [145, 60]]);
  await page.clock.runFor(500);
  expect((await notes()).slice(-4)).toEqual([[144, 55], [144, 60], [144, 64], [145, 48]]);
  await page.clock.runFor(1000);
  expect((await notes()).slice(-4)).toEqual([[144, 55], [144, 60], [144, 64], [145, 48]]);
  await panel.getByLabel("Chord voicing mode").selectOption("octave");
  await panel.getByLabel("Chord voicing slider").fill("10");
  await panel.getByLabel("Bass voicing mode").selectOption("octave");
  await panel.getByLabel("Bass voicing slider").fill("10");
  await page.clock.runFor(1000);
  await expect(panel.locator("[data-voicing-result='chord']")).toContainText("MIDI limit constrained");
  await expect(panel.locator("[data-voicing-result='bass']")).toContainText("MIDI limit constrained");
  await panel.getByRole("button", { name: "Close voicing" }).click();
  await page.getByRole("button", { name: "Pause loop" }).click();
  await expect(page.getByRole("button", { name: "Play loop" })).toBeVisible();
  await expect(panel).toBeHidden();
});

test("parallel arpeggios retain scheduled notes and adopt voicing at their own boundaries", async ({ page }) => {
  await installPlaybackClock(page, "__voicingMidi");
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.evaluate(() => {
    const graphKey = "sonic-saucepan-session-graph-v1";
    const graph = JSON.parse(localStorage.getItem(graphKey));
    const first = graph.nodes[graph.headId];
    Object.assign(first, { customChordEnabled: true, customChordRawInput: "60 64 67", customChordInputKind: "midi", beatsPerChordOverride: 2 });
    const secondId = graph.nextNodeId++;
    graph.nodes[secondId] = { ...first, id: secondId, nextId: secondId, customChordRawInput: "62 65 69", beatsPerChordOverride: 3 };
    graph.headIds = [graph.headId, secondId];
    localStorage.setItem(graphKey, JSON.stringify(graph));
    const key = "sonic-saucepan-settings-v1";
    const settings = JSON.parse(localStorage.getItem(key)) ?? {};
    Object.assign(settings, { bpm: 120, chordPlaybackStyle: "arpeggio", bassEnabled: true, bassPreset: "root", humanizeAmount: 0 });
    localStorage.setItem(key, JSON.stringify(settings));
  });
  await page.reload();
  await page.locator(".midi-button").click();
  const midi = page.getByRole("dialog", { name: "MIDI", exact: true });
  await midi.getByLabel("MIDI", { exact: true }).check();
  await midi.getByRole("button", { name: "Close settings" }).click();
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  await page.evaluate(() => { window.__voicingMidi = []; });
  await page.getByRole("button", { name: "Play loop" }).click();
  await page.clock.runFor(160);
  const notes = () => page.evaluate(() => window.__voicingMidi.filter((data) => data[0] === 144 || data[0] === 145).map((data) => data.slice(0, 2)));
  expect(await notes()).toEqual([[144, 60], [145, 36], [144, 62], [145, 38]]);
  await page.locator(".transport").getByRole("button", { name: "Voicing" }).click();
  const panel = page.getByRole("dialog", { name: "Voicing", exact: true });
  await panel.getByLabel("Chord voicing mode").selectOption("note");
  await panel.getByLabel("Chord voicing slider").fill("55");
  await panel.getByLabel("Bass voicing mode").selectOption("note");
  await panel.getByLabel("Bass voicing slider").fill("43");
  await page.clock.runFor(950);
  expect((await notes()).slice(4)).toEqual([[144, 64], [144, 65], [144, 67], [144, 69]]);
  await page.clock.runFor(50);
  expect((await notes()).slice(-2)).toEqual([[144, 55], [145, 48]]);
  await page.clock.runFor(500);
  expect((await notes()).slice(-2)).toEqual([[144, 57], [145, 50]]);
  await expect(page.locator(".transport [data-action='perform']")).toHaveAttribute("aria-label", "Pause loop");
});

for (const width of [360, 390, 1280]) {
  test(`voicing is modal and keyboard operable at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
    await page.goto("/");
    await page.locator(".canvas-empty-add").click();
    const trigger = page.locator(".transport").getByRole("button", { name: "Voicing" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", { name: "Voicing", exact: true });
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toBeVisible();
    const graphBox = await page.locator(".graph-panel").boundingBox();
    const panelBox = await panel.boundingBox();
    expect(graphBox.height).toBeGreaterThan(100);
    expect(panelBox.y).toBeGreaterThanOrEqual(0);
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(width === 1280 ? 800 : 844);
    await expect(page.locator(".workspace")).toHaveAttribute("inert", "");
    for (const button of [trigger, panel.getByRole("button", { name: "Lower chord voicing" }), panel.getByRole("button", { name: "Raise bass voicing" })]) {
      const box = await button.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const slider = panel.getByLabel("Chord voicing slider");
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(slider).toBeFocused();
    await expect(slider).toHaveAttribute("aria-valuetext", "+1 octaves");
    if (testInfo.project.name === "mobile") {
      const step = panel.getByRole("button", { name: "Lower chord voicing" });
      await step.scrollIntoViewIfNeeded();
      const box = await step.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(slider).toHaveAttribute("aria-valuetext", "0 octaves");
      await slider.focus();
    }
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeHidden();
  });
}

test("Your Loop footer play stays available and fullest view keeps playback", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await expect(page.locator(".transport")).toBeVisible();
  await expect(page.locator(".transport [data-focus-key='play']")).toHaveAttribute("aria-label", "Play loop");
  await expect(page.locator(".canvas-tools [data-focus-key='graph-play']")).toHaveAttribute("aria-label", "Start loop from Your Loop controls");
  await page.getByRole("button", { name: "Loop only view" }).click();
  const trigger = page.getByRole("button", { name: "Voicing" });
  await page.locator(".canvas-tools [data-focus-key='graph-play']").click();
  await trigger.click();
  const panel = page.getByRole("dialog", { name: "Voicing", exact: true });
  await expect(panel).toBeVisible();
  await expect(page.locator(".transport")).toBeHidden();
  await expect(page.locator("[data-focus-key='graph-play']")).toHaveAttribute("aria-label", "Pause playback from Your Loop controls");
  await panel.getByRole("button", { name: "Close voicing" }).click();
  await page.locator(".canvas-tools [data-focus-key='graph-play']").click();
});

test("keyboard controls are collapsed and visually hidden on mobile, but keyboard accessible", async ({ page }, testInfo) => {
  await page.goto("/");
  const disclosure = page.locator(".graph-keyboard");
  const summary = disclosure.locator("summary");
  await expect(summary).toBeVisible();
  await expect(disclosure).not.toHaveAttribute("open");
  await page.reload();
  await expect(page.locator(".graph-keyboard")).not.toHaveAttribute("open");

  if (testInfo.project.name === "mobile") {
    const mobileDisclosure = page.locator(".graph-keyboard");
    await mobileDisclosure.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(mobileDisclosure).toHaveAttribute("open", "");
  }
});

test("selecting a node adds an outer ring without changing its inner circle", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const arc = CanvasRenderingContext2D.prototype.arc;
    const fill = CanvasRenderingContext2D.prototype.fill;
    const stroke = CanvasRenderingContext2D.prototype.stroke;
    const fillRect = CanvasRenderingContext2D.prototype.fillRect;
    let currentArc;
    window.__nodeCircles = [];
    CanvasRenderingContext2D.prototype.arc = function (x, y, radius, ...rest) {
      currentArc = { x, y, radius };
      return arc.call(this, x, y, radius, ...rest);
    };
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      if (this.canvas.classList.contains("webgl-stage")) window.__nodeCircles = [];
      return fillRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (this.canvas.classList.contains("webgl-stage") && this.fillStyle === "#1c303f") {
        window.__nodeCircles.push({ kind: "body", ...currentArc });
      }
      return fill.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.stroke = function (...args) {
      if (this.canvas.classList.contains("webgl-stage") && ["#9bd6ff", "#a8c4d2"].includes(this.strokeStyle)) {
        window.__nodeCircles.push({ kind: this.strokeStyle === "#9bd6ff" ? "ring" : "outline", width: this.lineWidth, ...currentArc });
      }
      return stroke.apply(this, args);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  const nodes = page.locator("[data-graph-node]");

  for (const node of [nodes.first(), nodes.last()]) {
    await node.click();
    await expect(node).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => page.evaluate(() => {
      const bodies = window.__nodeCircles.filter((circle) => circle.kind === "body");
      const outlines = window.__nodeCircles.filter((circle) => circle.kind === "outline");
      const rings = window.__nodeCircles.filter((circle) => circle.kind === "ring");
      if (bodies.length !== 2 || bodies[0].radius !== bodies[1].radius) return false;
      if (!bodies.every((body) => outlines.some((outline) =>
        outline.x === body.x && outline.y === body.y && outline.radius === body.radius && outline.width === 2))) return false;
      return bodies.filter((body) => rings.some((ring) =>
        ring.x === body.x && ring.y === body.y && ring.radius === body.radius + 5)).length === 1;
    })).toBe(true);
  }
});

test("view control cycles through full, loop-only, and editor layouts", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  const header = page.locator(".app-header");
  const footer = page.locator(".transport");
  const editor = page.getByRole("region", { name: "Loop editor" });
  const canvas = page.locator(".webgl-stage");
  const viewIcon = page.locator("[data-focus-key='full-view'] svg");
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(editor).toBeHidden();
  const fullHeight = (await canvas.boundingBox()).height;
  const fullIcon = await viewIcon.innerHTML();

  await page.getByRole("button", { name: "Loop only view" }).click();
  const loopOnlyIcon = await viewIcon.innerHTML();
  expect(loopOnlyIcon).not.toBe(fullIcon);
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await expect(editor).toBeHidden();
  await expect(canvas).toBeVisible();
  expect((await canvas.boundingBox()).height).toBeGreaterThan(fullHeight);
  const graphPlay = page.locator("[data-focus-key='graph-play']");
  await graphPlay.click();
  await expect(graphPlay).toHaveAttribute("aria-label", "Pause playback from Your Loop controls");
  await graphPlay.click();

  await page.getByRole("button", { name: "Exit full view" }).click();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(editor).toBeVisible();
  const editorIcon = await viewIcon.innerHTML();
  expect(new Set([fullIcon, loopOnlyIcon, editorIcon]).size).toBe(3);
  await page.getByRole("button", { name: "Full view", exact: true }).click();
  await expect(editor).toBeHidden();
  expect(await viewIcon.innerHTML()).toBe(fullIcon);
  await page.getByRole("button", { name: "Loop only view" }).click();
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await expect(header).toBeVisible();
});

test("loop-only view keeps playback errors visible", async ({ page }) => {
  await page.addInitScript(() => {
    window.AudioContext = undefined;
    window.webkitAudioContext = undefined;
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loop only view" }).click();
  await page.locator("[data-focus-key='graph-play']").click();
  await expect(page.locator("[data-platform-status]")).toBeVisible();
  await expect(page.locator("[data-platform-status]")).toContainText("Audio unavailable");
});

test("MIDI button opens usable controls and restores focus", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({ outputs: new Map([["keys", { id: "keys", name: "Test keys", send() {} }]]), onstatechange: null }),
    });
  });
  await page.goto("/");
  const trigger = page.locator(".midi-button");
  await trigger.click();
  const midi = page.getByRole("dialog", { name: "MIDI", exact: true });
  await expect(midi).toBeVisible();
  await midi.getByLabel("MIDI", { exact: true }).check();
  await expect(midi.getByLabel("MIDI Port")).toHaveValue("keys");
  await midi.getByLabel("Progression MIDI Channel").selectOption("3");
  await midi.getByLabel("Bass MIDI Channel").selectOption("4");
  await expect(midi.getByLabel("Progression MIDI Channel")).toHaveValue("3");
  await expect(midi.getByLabel("Bass MIDI Channel")).toHaveValue("4");
  await midi.getByRole("button", { name: "Close settings" }).click();
  await expect(trigger).toBeFocused();
});

test("key and tempo stay usable across updates, undo, and dismissal", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await keyButton(page).click();
  await expect(popover(page)).toBeVisible();
  const colors = await popover(page).evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    text: getComputedStyle(element).color,
  }));
  expect(colors.background).toBe("rgb(21, 34, 49)");
  expect(colors.text).toBe("rgb(245, 247, 245)");
  await popover(page).getByLabel("Central tone", { exact: true }).focus();
  await popover(page).getByLabel("Central tone", { exact: true }).selectOption("Bb");
  await expect(keyButton(page)).toContainText("Bb");
  await expect(popover(page).getByLabel("Central tone", { exact: true })).toBeFocused();
  const bpm = popover(page).getByLabel("Tempo in BPM");
  await bpm.fill("140");
  await expect(bpm).toBeFocused();
  await expect(keyButton(page)).toContainText("140 BPM");
  await popover(page).getByText("Rhythm / timing").click();
  const dropdowns = await page.evaluate(() => {
    const reference = getComputedStyle(document.querySelector(".settings-field select"));
    return [...document.querySelectorAll(".tone-popover select")].map((select) => {
      const style = getComputedStyle(select);
      return {
        consistentArrow: style.backgroundImage === reference.backgroundImage
          && style.backgroundPosition === reference.backgroundPosition,
        appearance: style.appearance,
        leftPadding: parseFloat(style.paddingLeft),
        rightPadding: parseFloat(style.paddingRight),
      };
    });
  });
  expect(dropdowns).toHaveLength(4);
  expect(dropdowns.every((dropdown) => dropdown.consistentArrow && dropdown.appearance === "none" && dropdown.rightPadding >= 25)).toBe(true);
  expect(dropdowns[0].leftPadding).toBe(dropdowns[0].rightPadding);
  await popover(page).getByLabel("Time signature").focus();
  await popover(page).getByLabel("Time signature").selectOption("3/4");
  await expect(popover(page).getByLabel("Time signature")).toBeVisible();
  await expect(popover(page).getByLabel("Time signature")).toBeFocused();
  const headingsAligned = await popover(page).locator(".rhythm-control-heading").evaluateAll((headings) => headings.every((heading) => {
    const [label, value] = heading.children;
    return label.getBoundingClientRect().right <= value.getBoundingClientRect().left;
  }));
  expect(headingsAligned).toBe(true);
  const bounds = await popover(page).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize().height);
  if (page.viewportSize().width > 700) {
    const graphBounds = await page.locator(".graph-panel").boundingBox();
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(graphBounds.y + graphBounds.height);
  }
  await popover(page).getByRole("slider", { name: "Layer width slider" }).scrollIntoViewIfNeeded();
  await expect(popover(page).getByRole("slider", { name: "Layer width slider" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);
  await expect(keyButton(page)).toBeFocused();
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(keyButton(page)).toContainText("96 BPM");
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(keyButton(page)).toContainText("C");
  await expect.poll(async () => Object.keys((await graph(page)).nodes).length).toBe(2);
  await page.getByRole("button", { name: "Redo graph edit" }).click();
  await expect(keyButton(page)).toContainText("Bb");
  await keyButton(page).click();
  if (page.viewportSize().width <= 700) await page.mouse.click(2, 2);
  else await page.getByRole("button", { name: "Fit loop" }).click();
  await expect(popover(page)).toHaveCount(0);
});

test("rhythm settings and chord overrides remain connected while looping", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await keyButton(page).click();
  const rhythm = popover(page);
  await rhythm.getByText("Rhythm / timing").click();
  await rhythm.getByLabel("Tempo in BPM").fill("144");
  await rhythm.getByLabel("Time signature").selectOption("6/8");
  await rhythm.getByLabel("Beats per chord").selectOption("2");
  await rhythm.getByRole("button", { name: "Metronome off" }).click();
  await expect(rhythm.getByRole("button", { name: "Metronome on" })).toBeFocused();
  await rhythm.getByLabel("Metronome beat spacing").focus();
  await rhythm.getByLabel("Metronome beat spacing").selectOption("eighth");
  await expect(rhythm.getByLabel("Metronome beat spacing")).toBeFocused();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await expect(rhythm.getByText(/Spacing controls clicks or hi-hats/)).toBeHidden();
  const settings = await page.evaluate(() => JSON.parse(localStorage.getItem("sonic-saucepan-settings-v1")));
  expect(settings).toMatchObject({ bpm: 144, timeSignature: "6/8", beatsPerChord: 2, metronomeEnabled: true, metronomeBeat: "eighth" });
  await rhythm.getByRole("button", { name: "Edit selected chord duration" }).click();
  const details = page.getByRole("dialog", { name: "Chord details" });
  await details.getByRole("combobox", { name: "Duration", exact: true }).selectOption("3");
  await details.getByRole("button", { name: "Close chord details" }).click();
  await expect(keyButton(page)).toBeFocused();
  await keyButton(page).click();
  await rhythm.getByText("Rhythm / timing").click();
  await expect(rhythm.getByText(/1 chord has a duration override/)).toContainText("3 beats override");
  await rhythm.getByRole("button", { name: "Metronome sound in Sound settings" }).click();
  const sound = page.getByRole("dialog", { name: "Sound" });
  await expect(sound.getByRole("button", { name: "Metronome on" })).toHaveAttribute("aria-pressed", "true");
  await expect(sound.getByLabel("Metronome Beats")).toHaveValue("eighth");
  await sound.getByRole("button", { name: "Close sound" }).click();
  await expect(keyButton(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
});

test("key surface controls fit narrow screens and support touch-sized targets", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await keyButton(page).click();
  await popover(page).getByText("Rhythm / timing").click();
  const dimensions = await popover(page).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      bounds: [box.left, box.top, box.right, box.bottom],
      controls: [...element.querySelectorAll("button, input, select, summary")].map((control) => {
        const rect = control.getBoundingClientRect();
        return [rect.width, rect.height];
      }),
      scrollWidth: element.scrollWidth,
      width: element.clientWidth,
    };
  });
  expect(dimensions.bounds[0]).toBeGreaterThanOrEqual(0);
  expect(dimensions.bounds[1]).toBeGreaterThanOrEqual(0);
  expect(dimensions.bounds[2]).toBeLessThanOrEqual(320);
  expect(dimensions.bounds[3]).toBeLessThanOrEqual(640);
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width);
  expect(dimensions.controls.every(([width, height]) => width >= 44 && height >= 44)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(keyButton(page)).toBeFocused();
});

test("releasing a tempo drag outside keeps the surface open; Escape only dismisses it", async ({ page }) => {
  await page.goto("/");
  await keyButton(page).click();
  const slider = popover(page).getByRole("slider", { name: "Tempo slider" });
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(2, 2, { steps: 3 });
  await page.mouse.up();
  await expect(popover(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);
  await expect(keyButton(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Open loop editor" })).toHaveCount(0);
  await keyButton(page).click();
  await page.mouse.click(2, 2);
  await expect(popover(page)).toHaveCount(0);
});

test("tempo and rhythm sliders stay synchronized during a drag and support precise entry", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await keyButton(page).click();
  const tone = popover(page).getByLabel("Central tone", { exact: true });
  await popover(page).getByRole("button", { name: "Next central tone" }).click();
  await expect(tone).toHaveValue("C#");
  await popover(page).getByRole("button", { name: "Previous central tone" }).click();
  await expect(tone).toHaveValue("C");

  const slider = popover(page).getByRole("slider", { name: "Tempo slider" });
  const box = await slider.boundingBox();
  await slider.evaluate((element) => { window.__draggedSlider = element; });
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 4 });
  const middle = Number(await slider.inputValue());
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 4 });
  const final = Number(await slider.inputValue());
  expect(final).toBeGreaterThan(middle);
  expect(await page.evaluate(() => window.__draggedSlider.isConnected)).toBe(true);
  await expect(popover(page).getByLabel("Tempo in BPM")).toHaveValue(String(final));
  await expect(keyButton(page)).toContainText(`${final} BPM`);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.mouse.up();
  await popover(page).getByText("Rhythm / timing").click();
  const swingSlider = popover(page).getByRole("slider", { name: "Swing slider" });
  await swingSlider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(popover(page).getByLabel("Swing", { exact: true })).toHaveValue("1");
  await popover(page).getByLabel("Swing", { exact: true }).fill("37");
  await expect(swingSlider).toHaveValue("37");
  await popover(page).getByRole("button", { name: "Close key and tempo" }).click();
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(keyButton(page)).toContainText("96 BPM");
});

test("tempo slider tracks a touch drag", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Touch interaction is covered by the mobile project");
  await page.goto("/");
  await keyButton(page).click();
  const slider = popover(page).getByRole("slider", { name: "Tempo slider" });
  const box = await slider.boundingBox();
  const touch = await page.context().newCDPSession(page);
  const point = (fraction) => ({ x: box.x + box.width * fraction, y: box.y + box.height / 2 });
  await slider.evaluate((element) => { window.__touchSlider = element; });
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0.3)] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(0.5)] });
  const middle = Number(await slider.inputValue());
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(0.8)] });
  const final = Number(await slider.inputValue());
  expect(final).toBeGreaterThan(middle);
  expect(await page.evaluate(() => window.__touchSlider.isConnected)).toBe(true);
  await expect(popover(page).getByLabel("Tempo in BPM")).toHaveValue(String(final));
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(keyButton(page)).toContainText(`${final} BPM`);
});

test("empty workspace keeps add controls visible and disabled in Play chords mode", async ({ page }) => {
  await page.goto("/");
  const emptyAdd = page.locator(".canvas-empty-add");
  const toolbarAdd = page.locator("[data-focus-key=graph-add]");
  await page.locator("[data-action=loop-mode]").click();
  await expect(emptyAdd).toBeVisible();
  await expect(emptyAdd).toBeDisabled();
  await expect(toolbarAdd).toBeVisible();
  await expect(toolbarAdd).toBeDisabled();
  await page.locator("[data-action=loop-mode]").click();
  await expect(emptyAdd).toBeEnabled();
  await expect(toolbarAdd).toBeEnabled();
});

test("transposition history preserves custom chords and mixed parallel loops during playback", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  const details = page.getByRole("dialog", { name: "Chord details" });
  await details.getByText("Advanced · custom chord & loop start").click();
  await details.getByLabel("Chord Source").selectOption("custom");
  await details.getByLabel("Custom Notes").fill("C E G Bb");
  await details.getByRole("button", { name: "Close chord details" }).click();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await page.getByRole("dialog", { name: "App menu" }).getByLabel("Chord style").selectOption("jazz");
  await page.getByRole("dialog", { name: "App menu" }).getByRole("button", { name: "Close app menu" }).click();
  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name: "Add parallel loop" }).click();
  await page.locator("[data-chord-index]").first().click();
  const before = await graph(page);
  expect(before.headIds).toHaveLength(2);
  expect(Object.values(before.nodes).some((node) => node.customChordEnabled)).toBe(true);
  await page.getByRole("button", { name: "Play loop" }).click();
  await keyButton(page).click();
  await popover(page).getByLabel("Central tone", { exact: true }).selectOption("Bb");
  const transposed = await graph(page);
  expect(transposed).not.toEqual(before);
  await popover(page).getByRole("button", { name: "Close key and tempo" }).click();
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect.poll(() => graph(page)).toEqual(before);
  await expect(keyButton(page)).toContainText("C");
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.getByRole("button", { name: "Redo graph edit" }).click();
  await expect.poll(() => graph(page)).toEqual(transposed);
  await expect(keyButton(page)).toContainText("Bb");
});

test("mode control preserves playback and blocks graph editing paths", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  const before = await graph(page);
  const toolbar = page.getByRole("group", { name: "Graph view controls" });
  const controls = await toolbar.locator("button").evaluateAll((buttons) => buttons.map((button) => button.dataset.focusKey));
  const addPosition = await toolbar.locator("[data-focus-key=graph-add]").boundingBox();
  const removePosition = await toolbar.locator("[data-focus-key=graph-remove]").boundingBox();
  await page.getByRole("button", { name: "Play loop" }).click();
  const mode = page.locator("[data-action=loop-mode]");
  await expect(mode).toHaveText("");
  await expect(mode).toHaveAttribute("aria-label", "Edit mode; switch to Play chords");
  await expect(mode.locator("svg")).toBeVisible();
  await mode.click();
  await expect(mode).toHaveAttribute("aria-label", "Play chords mode; switch to Edit");
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeEnabled();
  expect(await toolbar.locator("button").evaluateAll((buttons) => buttons.map((button) => button.dataset.focusKey))).toEqual(controls);
  await expect(toolbar.locator("[data-focus-key=graph-add]")).toBeDisabled();
  await expect(toolbar.locator("[data-focus-key=graph-remove]")).toBeDisabled();
  expect(await toolbar.locator("[data-focus-key=graph-add]").boundingBox()).toEqual(addPosition);
  expect(await toolbar.locator("[data-focus-key=graph-remove]").boundingBox()).toEqual(removePosition);
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  const nodes = page.locator("[data-graph-node]");
  await nodes.first().click();
  await expect(page.locator(".audition-hint")).toContainText("Notes: C – E – G");
  await expect.poll(() => graph(page)).toEqual(before);
  await expect(page.locator("[data-graph-picker]")).toBeVisible();
  await expect(page.locator("[data-graph-picker]")).toBeDisabled();
  await nodes.first().focus();
  await page.keyboard.press("c");
  await page.keyboard.press("Delete");
  await page.keyboard.press("o");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Space");
  await expect.poll(() => graph(page)).toEqual(before);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeEnabled();
  await mode.click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeEnabled();
  await expect(toolbar.locator("[data-focus-key=graph-add]")).toBeEnabled();
  await expect(toolbar.locator("[data-focus-key=graph-remove]")).toBeEnabled();
  await expect.poll(() => graph(page)).toEqual(before);
});

test("play chords mode layers node audio over a running loop and controls playback", async ({ page }) => {
  await page.addInitScript(() => {
    window.__chordStarts = [];
    const frequencies = new WeakSet();
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (...args) {
      const oscillator = createOscillator.apply(this, args);
      frequencies.add(oscillator.frequency);
      return oscillator;
    };
    const setValueAtTime = AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime = function (value, time) {
      if (frequencies.has(this)) window.__chordStarts.push(value);
      return setValueAtTime.call(this, value, time);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const graph = JSON.parse(localStorage.getItem(key));
    const ids = Object.keys(graph.nodes).map(Number).sort((a, b) => a - b);
    Object.assign(graph.nodes[ids[0]], { customChordEnabled: true, customChordRawInput: "C E G" });
    Object.assign(graph.nodes[ids[1]], { customChordEnabled: true, customChordRawInput: "D F# A" });
    localStorage.setItem(key, JSON.stringify(graph));
  });
  await page.reload();
  await page.getByRole("button", { name: "Open app menu" }).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  await menu.getByLabel("Always Play Chords").uncheck();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  const before = await graph(page);
  await page.getByRole("button", { name: "Play loop" }).click();
  await page.locator("[data-action=loop-mode]").click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeEnabled();
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  await page.evaluate(() => { window.__chordStarts = []; });
  await page.locator("[data-graph-node]").last().click();
  await expect.poll(() => page.evaluate(() => window.__chordStarts.some((frequency) => Math.abs(frequency - 293.665) < 0.1))).toBe(true);
  await expect(page.locator(".audition-hint")).toContainText("D – F# – A");
  await expect(page.locator("[data-chord-notes-summary]")).toContainText("D – F# – A");
  await expect.poll(() => page.evaluate(() => window.__chordStarts.some((frequency) => Math.abs(frequency - 261.626) < 0.1)), { timeout: 8000 }).toBe(true);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeEnabled();
  expect(await graph(page)).toEqual(before);
  await page.getByRole("button", { name: "Pause loop" }).click();
  await expect(page.getByRole("button", { name: "Play loop" })).toBeEnabled();
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeEnabled();
  await page.locator("[data-action=loop-mode]").click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeEnabled();
});

test("playing a node selects it and shows its notes in the graph and chord notes panel", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    window.__auditionStarts = 0;
    window.__graphBodies = [];
    let currentArc;
    const arc = CanvasRenderingContext2D.prototype.arc;
    const fill = CanvasRenderingContext2D.prototype.fill;
    const fillRect = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.arc = function (x, y, radius, ...rest) {
      currentArc = { x, y };
      return arc.call(this, x, y, radius, ...rest);
    };
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      if (this.canvas.classList.contains("webgl-stage")) window.__graphBodies = [];
      return fillRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (this.canvas.classList.contains("webgl-stage") && this.fillStyle === "#1c303f") window.__graphBodies.push(currentArc);
      return fill.apply(this, args);
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__auditionStarts++;
      return start.apply(this, args);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  const before = await page.evaluate(() => {
    const graphKey = "sonic-saucepan-session-graph-v1";
    const viewKey = "sonic-saucepan-interaction-v1";
    const graph = JSON.parse(localStorage.getItem(graphKey));
    const ids = Object.keys(graph.nodes).map(Number).sort((a, b) => a - b);
    Object.assign(graph.nodes[ids[0]], { customChordEnabled: true, customChordRawInput: "C E G" });
    Object.assign(graph.nodes[ids[1]], { customChordEnabled: true, customChordRawInput: "D F# A", muted: true });
    const view = JSON.parse(localStorage.getItem(viewKey));
    Object.assign(view, { sceneZoom: 1, scenePan: { x: 0, y: 0 }, nodeOffsets: { [ids[0]]: { x: -90, y: 0 }, [ids[1]]: { x: 90, y: 0 } } });
    localStorage.setItem(graphKey, JSON.stringify(graph));
    localStorage.setItem(viewKey, JSON.stringify(view));
    return graph;
  });
  await page.reload();
  await page.locator("[data-action=loop-mode]").click();
  const canvas = page.locator(".webgl-stage");
  const box = await canvas.boundingBox();
  await expect.poll(() => page.evaluate(() => window.__graphBodies.length)).toBe(2);
  const firstNode = await page.evaluate(() => window.__graphBodies[0]);
  const point = { x: box.x + firstNode.x, y: box.y + firstNode.y };
  if (testInfo.project.name === "mobile") await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await expect(page.locator(".audition-hint")).toContainText("Notes: C – E – G");
  const hint = await page.locator(".audition-hint").boundingBox();
  const keyboard = await page.locator(".graph-keyboard summary").boundingBox();
  expect(hint.x + hint.width).toBeLessThanOrEqual(keyboard.x);
  await expect.poll(() => page.evaluate(() => window.__auditionStarts)).toBeGreaterThan(0);
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  const nodes = page.locator("[data-graph-node]");
  await expect(nodes.first()).toHaveAttribute("aria-pressed", "true");
  await expect(nodes.last()).toHaveAttribute("aria-pressed", "false");
  const starts = await page.evaluate(() => window.__auditionStarts);
  await nodes.first().focus();
  await page.keyboard.press("]");
  await expect(nodes.last()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".audition-hint")).toContainText("Notes: D – F# – A");
  await expect(page.locator(".audition-hint")).toContainText("muted");
  expect(await page.evaluate(() => window.__auditionStarts)).toBe(starts);
  await nodes.first().click();
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-chord-notes-summary]")).toContainText("C – E – G");
  await page.getByRole("button", { name: /CHORD NOTES/ }).click();
  await expect(page.locator("[data-chord-notes-body]")).toContainText("C");
  await expect(page.locator("[data-chord-notes-body]")).toContainText("E");
  await expect(page.locator("[data-chord-notes-body]")).toContainText("G");
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  await nodes.last().click();
  await expect(page.locator("[data-chord-notes-summary]")).toContainText("D – F# – A");
  await expect(page.locator("[data-chord-notes-body] .chord-note-list")).toHaveText("D – F# – A");
  await nodes.first().click();
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-action=loop-mode]").click();
  await expect(page.locator(".step-chip.selected")).toContainText("D F# A");
  expect(await graph(page)).toEqual(before);
});

test("the progression editor can remove a chord during audition and restore the prior selection", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  const priorSelection = (await graph(page)).selectedNodeId;
  await page.locator("[data-action=loop-mode]").click();
  await page.keyboard.press("Escape");
  await page.locator(".step-chip").first().click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator(".step-chip")).toHaveCount(1);
  await page.locator("[data-action=loop-mode]").click();
  expect((await graph(page)).selectedNodeId).toBe(priorSelection);
  await expect(page.getByRole("button", { name: "Play loop" })).toBeEnabled();
});

test("audition sends custom MIDI notes and reports muted or unavailable chords", async ({ page }) => {
  await page.addInitScript(() => {
    window.__midiMessages = [];
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({ outputs: new Map([["keys", {
        id: "keys", name: "Test keys", send: (data) => window.__midiMessages.push([...data]),
      }]]), onstatechange: null }),
    });
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const state = JSON.parse(localStorage.getItem(key));
    Object.assign(state.nodes[state.selectedNodeId], {
      customChordEnabled: true, customChordRawInput: "60 64 67", customChordTransposeWithCentralTone: false,
    });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator(".midi-button").click();
  await page.getByRole("dialog", { name: "MIDI", exact: true }).getByLabel("MIDI", { exact: true }).check();
  await page.getByRole("dialog", { name: "MIDI", exact: true }).getByRole("button", { name: "Close settings" }).click();
  await page.locator("[data-action=loop-mode]").click();
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-graph-node]").first().click();
  await expect.poll(() => page.evaluate(() => window.__midiMessages.filter((message) => message[0] === 144).map((message) => message[1]))).toEqual([60, 64, 67]);
  await expect(page.locator(".canvas-hint")).toContainText("Playing");

  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const state = JSON.parse(localStorage.getItem(key));
    state.nodes[state.selectedNodeId].muted = true;
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator("[data-action=loop-mode]").click();
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-graph-node]").first().click();
  await expect(page.locator(".canvas-hint")).toContainText("muted");

  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const state = JSON.parse(localStorage.getItem(key));
    Object.assign(state.nodes[state.selectedNodeId], { muted: false, customChordRawInput: "invalid" });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator("[data-action=loop-mode]").click();
  await page.locator(".graph-keyboard summary").focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-graph-node]").first().click();
  await expect(page.locator(".canvas-hint")).toContainText("unavailable or unplayable");
  await expect(page.locator(".audition-hint")).toContainText("Notes: unavailable");
});
