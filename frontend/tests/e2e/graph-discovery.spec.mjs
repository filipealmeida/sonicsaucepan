import { expect, test } from "@playwright/test";

const graphKey = "sonic-saucepan-session-graph-v1";
const graph = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), graphKey);

async function keyboardActivate(page, target) {
  for (let i = 0; i < 100; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      await page.keyboard.press("Enter");
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error(`Could not reach ${await target.evaluate((element) => element.outerHTML)} by keyboard`);
}

test("touch journey keeps controls discoverable and preserves the loop across views", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Touch journey");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.__discoverySounds = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__discoverySounds++;
      return start.apply(this, args);
    };
  });
  await page.goto("/");

  const tools = page.getByRole("group", { name: "Graph view controls" });
  const canvas = page.locator(".webgl-stage");
  expect((await canvas.boundingBox()).y + (await canvas.boundingBox()).height)
    .toBeLessThanOrEqual((await tools.boundingBox()).y);
  await expect(page.locator(".graph-control-help")).toHaveText("Play chords pauses looping. + copies the selected chord.");
  for (const control of [
    page.locator(".canvas-empty-add"), page.locator(".graph-keyboard summary"),
    page.locator("[data-action='loop-mode']"), page.getByRole("button", { name: "Fit loop" }),
    page.getByRole("button", { name: "Loop only view" }), page.locator("[data-focus-key='graph-add']"),
    page.locator("[data-focus-key='graph-remove']"), page.getByRole("button", { name: "Open loop editor" }),
  ]) {
    const box = await control.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }

  await page.locator(".canvas-empty-add").tap();
  await page.getByRole("button", { name: "Open loop editor" }).tap();
  const replacement = page.locator("[data-chord-index]").nth(1);
  const name = await replacement.locator("strong").innerText();
  await replacement.tap();
  await expect(page.locator(".step-chip.selected")).toContainText(name);
  await page.locator("[data-focus-key='graph-add']").tap();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  const before = await graph(page);
  expect(Object.values(before.nodes).map((node) => node.chordName)).toEqual([name, name]);
  await page.getByRole("button", { name: "Fit loop" }).tap();
  await page.locator("[data-focus-key='graph-remove']").tap();
  await expect(page.locator(".step-chip")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo graph edit" }).tap();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await page.getByRole("button", { name: "Redo graph edit" }).tap();
  await expect(page.locator(".step-chip")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo graph edit" }).tap();
  await expect.poll(() => graph(page)).toEqual(before);

  await page.getByRole("button", { name: "Play loop" }).tap();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.locator("[data-action='loop-mode']").tap();
  await expect(page.locator(".graph-control-help")).toContainText("Loop paused");
  await expect(page.getByRole("button", { name: /Loop playback unavailable/ })).toBeDisabled();
  await page.locator(".graph-keyboard summary").tap();
  const sounds = await page.evaluate(() => window.__discoverySounds);
  await page.locator("[data-graph-node]").first().tap();
  await expect.poll(() => page.evaluate(() => window.__discoverySounds)).toBeGreaterThan(sounds);
  await page.locator(".graph-keyboard summary").tap();
  await page.locator("[data-action='loop-mode']").tap();
  await expect(page.locator(".step-chip.selected")).toContainText(name);
  expect(await graph(page)).toEqual(before);

  await page.getByRole("button", { name: "Play loop" }).tap();
  await page.getByRole("button", { name: "Full view", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.getByRole("button", { name: "Open loop editor" }).tap();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await page.getByRole("button", { name: "Full view", exact: true }).tap();
  await page.getByRole("button", { name: "Loop only view" }).tap();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.getByRole("button", { name: "Open loop editor" }).tap();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  expect(await graph(page)).toEqual(before);
  await page.getByRole("button", { name: "Pause loop" }).tap();
});

test("keyboard-only first loop uses the graph alternative and returns from each view", async ({ page }) => {
  await page.goto("/");
  await keyboardActivate(page, page.locator(".canvas-empty-add"));
  await keyboardActivate(page, page.locator(".graph-keyboard summary"));
  await keyboardActivate(page, page.locator("[data-graph-picker]"));
  await keyboardActivate(page, page.locator("[data-graph-family]").first());
  const replacement = page.locator("[data-graph-chord]").nth(1);
  const name = await replacement.innerText();
  await keyboardActivate(page, replacement);
  await keyboardActivate(page, page.locator("[data-focus-key='graph-add']"));
  const before = await graph(page);
  expect(Object.values(before.nodes).map((node) => node.chordName)).toEqual([name, name]);
  await keyboardActivate(page, page.locator(".graph-keyboard summary"));
  await keyboardActivate(page, page.locator("[data-action='loop-mode']"));
  await keyboardActivate(page, page.locator(".graph-keyboard summary"));
  await keyboardActivate(page, page.locator("[data-graph-node]").first());
  await expect(page.locator(".audition-hint")).toContainText("Notes:");
  await keyboardActivate(page, page.locator(".graph-keyboard summary"));
  await keyboardActivate(page, page.locator("[data-action='loop-mode']"));
  expect(await graph(page)).toEqual(before);
  await keyboardActivate(page, page.getByRole("button", { name: "Play loop" }));
  await keyboardActivate(page, page.getByRole("button", { name: "Open loop editor" }));
  await expect(page.locator(".step-chip.selected")).toContainText(name);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await keyboardActivate(page, page.getByRole("button", { name: "Full view", exact: true }));
  await keyboardActivate(page, page.getByRole("button", { name: "Loop only view" }));
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await keyboardActivate(page, page.getByRole("button", { name: "Open loop editor" }));
  await expect(page.locator(".step-chip")).toHaveCount(2);
  expect(await graph(page)).toEqual(before);
  await keyboardActivate(page, page.getByRole("button", { name: "Pause loop" }));
});
