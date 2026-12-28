import { expect, test } from "@playwright/test";

const GRAPH = "sonic-saucepan-session-graph-v1";
const VIEW = "sonic-saucepan-interaction-v1";
const LOOPS = "sonic-saucepan-saved-loops-v1";

const graph = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), GRAPH);
const stored = (page, key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name)), key);
const steps = (page) => page.locator(".step-chip");
const menu = (page) => page.getByRole("dialog", { name: "App menu" });
const keyTempo = (page) => page.getByRole("dialog", { name: "Key and tempo" });

async function start(page) {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await expect(steps(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
}

async function openMenu(page) {
  await page.getByRole("button", { name: "Open app menu" }).click();
}

async function closeMenu(page) {
  await menu(page).getByRole("button", { name: "Close app menu" }).click();
}

async function openLoopAction(page, name) {
  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__oscillatorStarts = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__oscillatorStarts++;
      return start.apply(this, args);
    };
    window.__printCalls = 0;
    window.print = () => { window.__printCalls++; };
  });
});

test("first chord, graph history, parallel playback and chord sheet", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Loop only view" }).click();
  await page.getByRole("button", { name: "Exit full view" }).click();
  const firstChoice = page.locator("[data-chord-index]").nth(1);
  const name = await firstChoice.locator("strong").innerText();
  await firstChoice.click();
  await expect(steps(page)).toHaveCount(1);
  await expect(steps(page).first()).toContainText(name);

  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await expect(steps(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Remove selected chord" }).click();
  await expect(steps(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(steps(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Redo graph edit" }).click();
  await expect(steps(page)).toHaveCount(1);

  await openLoopAction(page, "Add parallel loop");
  await expect(page.getByText("First chord of new loop")).toBeVisible();
  await page.locator("[data-chord-index]").first().click();
  await expect(steps(page)).toHaveCount(2);
  expect((await graph(page)).headIds).toHaveLength(2);

  const before = await page.evaluate(() => window.__oscillatorStarts);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__oscillatorStarts)).toBeGreaterThan(before);
  await expect(page.locator(".step-chip.is-playing")).toHaveCount(2);
  await page.getByRole("button", { name: "Pause loop" }).click();

  await openLoopAction(page, "Share chord sheet");
  const preview = page.locator("dialog.chord-sheet-dialog");
  await expect(preview).toBeVisible();
  await expect(preview.getByText("Loop 1 · plays in parallel")).toBeVisible();
  await expect(preview.getByText("Loop 2 · plays in parallel")).toBeVisible();
  await expect(preview.locator(".chord-sheet-step")).toHaveCount(2);
  await expect(preview.locator(".chord-sheet-diagrams")).toHaveCount(2);
  await preview.getByRole("button", { name: "Print / Save as PDF" }).click();
  expect(await page.evaluate(() => window.__printCalls)).toBe(1);
  await preview.getByRole("button", { name: "Close chord sheet" }).click();
  await expect(preview).toHaveCount(0);
  await expect(page.locator(".loop-actions summary")).toBeFocused();
});

test("custom chord editing and sound updates preserve the open modal and focus", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  const details = page.getByRole("dialog", { name: "Chord details" });
  await details.getByText("Advanced · custom chord & loop start").click();
  await details.getByLabel("Chord Source").selectOption("custom");
  const input = details.getByLabel("Custom Notes");
  await input.fill("C E G Bb");
  await expect(input).toBeFocused();
  await expect(details).toBeVisible();
  await expect(details.locator("[data-node-timing-custom-preview]")).toContainText("C E G Bb");
  await expect.poll(async () => (await graph(page)).nodes[0].customChordRawInput).toBe("C E G Bb");
  await details.getByRole("button", { name: "Test Chord" }).click();
  await details.getByRole("button", { name: "Close chord details" }).click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await page.getByRole("button", { name: /Change key and tempo/ }).click();
  const bpm = keyTempo(page).getByLabel("Tempo in BPM");
  await bpm.focus();
  await bpm.fill("140");
  await expect(bpm).toBeFocused();
  await expect(keyTempo(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /Change key and tempo/ })).toContainText("140 BPM");
  const before = await page.evaluate(() => window.__oscillatorStarts);
  await expect.poll(() => page.evaluate(() => window.__oscillatorStarts)).toBeGreaterThan(before);
  await expect(bpm).toBeFocused();
  await expect(keyTempo(page)).toBeVisible();
  await keyTempo(page).getByRole("button", { name: "Close key and tempo" }).click();
  await page.getByRole("button", { name: "Pause loop" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Open app menu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  await expect(details.getByLabel("Custom Notes")).toHaveValue("C E G Bb");
});

test("legacy saved loops and active styles survive save, load and reload", async ({ page }) => {
  await page.goto("/");
  const legacyGraph = {
    headId: 0, selectedNodeId: 0, nextNodeId: 1,
    nodes: { 0: { id: 0, type: "chord-selection", chordName: "C", nextId: 0 } },
  };
  await page.evaluate(({ key, legacyGraph }) => {
    localStorage.setItem(key, JSON.stringify([{ id: "legacy", name: "Old loop", graph: legacyGraph, settings: {}, updatedAt: "2020-01-01T00:00:00.000Z" }]));
  }, { key: LOOPS, legacyGraph });
  await page.reload();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await page.getByRole("button", { name: /Old loop/ }).click();
  await expect(steps(page)).toHaveCount(1);
  await expect(steps(page).first()).toContainText("C");
  await page.reload();
  await expect(page.getByRole("button", { name: "Open app menu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(steps(page).first()).toContainText("C");
  const legacyNode = (await graph(page)).nodes[0];
  await openMenu(page);
  await expect(menu(page).getByLabel("Chord style")).toHaveValue("original");
  await menu(page).getByLabel("Chord style").focus();
  await menu(page).getByLabel("Chord style").selectOption("jazz");
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByLabel("Chord style")).toBeFocused();
  await closeMenu(page);
  await expect(steps(page).first()).toContainText("C");
  expect((await graph(page)).nodes[0].chordId).toBe(legacyNode.chordId);
  const before = await page.evaluate(() => window.__oscillatorStarts);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.__oscillatorStarts)).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Pause loop" }).click();
  await page.locator("[data-chord-index]").first().click();
  await expect(steps(page).first()).toContainText("Cmaj7");
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await page.getByLabel("Copy name").fill("Jazz loop");
  await page.getByRole("button", { name: "Save a copy" }).click();
  expect((await stored(page, LOOPS))[0].activeStyleId).toBe("jazz");
  await page.reload();
  await openMenu(page);
  await expect(menu(page).getByLabel("Chord style")).toHaveValue("jazz");
  await menu(page).getByLabel("Chord style").selectOption("original");
  await closeMenu(page);
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await page.getByRole("button", { name: /Load loop Jazz loop/ }).click();
  const decision = page.getByRole("dialog", { name: /Unsaved changes before loading another loop/ });
  await expect(decision).toBeVisible();
  await decision.getByRole("button", { name: "Discard and continue" }).click();
  await expect(decision).toBeHidden();
  await expect.poll(async () => (await stored(page, VIEW)).activeStyleId).toBe("jazz");
  await expect(steps(page).first()).toContainText("Cmaj7");
  await page.reload();
  await openMenu(page);
  await expect(menu(page).getByLabel("Chord style")).toHaveValue("jazz");
});

test("unavailable style stays explicit while existing chords still play", async ({ page }) => {
  await start(page);
  const original = (await graph(page)).nodes[0];
  await page.addInitScript((key) => {
    if (sessionStorage.getItem("e2e-unknown-style-seeded")) return;
    const state = JSON.parse(localStorage.getItem(key) || "{}");
    state.activeStyleId = "missing-style";
    localStorage.setItem(key, JSON.stringify(state));
    sessionStorage.setItem("e2e-unknown-style-seeded", "true");
  }, VIEW);
  await page.reload();
  await expect(page.locator("[data-chord-index]")).toHaveCount(0);
  await openMenu(page);
  await expect(menu(page).getByLabel("Chord style")).toHaveValue("missing-style");
  await expect(menu(page).getByRole("option", { name: "Unavailable: missing-style" })).toBeAttached();
  await closeMenu(page);
  await page.locator('[data-focus-key="sound"]').click();
  await page.getByRole("dialog", { name: "Sound" }).getByRole("button", { name: "Bass on" }).click();
  await page.getByRole("dialog", { name: "Sound" }).getByRole("button", { name: "Close Sound" }).click();
  expect((await graph(page)).nodes[0].chordId).toBe(original.chordId);
  const before = await page.evaluate(() => window.__oscillatorStarts);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.__oscillatorStarts)).toBeGreaterThan(before);
  await expect(page.locator(".step-chip.is-playing")).toHaveCount(1);
  await page.getByRole("button", { name: "Pause loop" }).click();
  await page.reload();
  expect((await stored(page, VIEW)).activeStyleId).toBe("missing-style");
  expect((await graph(page)).nodes[0].chordId).toBe(original.chordId);
  await openMenu(page);
  await expect(menu(page).getByLabel("Chord style")).toHaveValue("missing-style");
});
