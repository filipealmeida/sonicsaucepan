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

test("graph tools are icon-only with optional guidance", async ({ page }) => {
  await page.goto("/");
  const tools = page.getByRole("group", { name: "Graph view controls" });
  for (const button of await tools.locator("button").all()) {
    await expect(button).toHaveAttribute("title", /.+/);
    if (await button.getAttribute("data-focus-key") === "graph-play") {
      await expect(button.locator("svg")).toBeVisible();
    } else {
      await expect(button).toHaveText("");
    }
    const box = await button.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const help = page.getByRole("button", { name: "Show graph help" });
  await expect(page.locator("#graph-help")).toBeHidden();
  await help.click();
  await expect(help).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#graph-help")).toBeVisible();
  await page.locator(".canvas-empty-add").click();
  await expect(page.locator("#graph-help")).toBeVisible();
  await page.getByRole("button", { name: "Show graph help" }).click();
  await expect(page.locator("#graph-help")).toBeHidden();
});

test("maximum full view removes the panel frame and workspace inset", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Loop only view" }).click();

  const panel = page.locator(".graph-panel");
  const workspace = page.locator(".workspace");
  await expect(page.locator(".stage-shell")).toHaveClass(/graph-loop-only/);
  await expect.poll(() => panel.evaluate((element) => getComputedStyle(element).borderRadius)).toBe("0px");
  await expect.poll(() => panel.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("0px");
  await expect.poll(() => workspace.evaluate((element) => getComputedStyle(element).padding)).toBe("0px");
});

test("sound controls share modal presentation and focus behavior", async ({ page }) => {
  await page.goto("/");
  for (const [trigger, name] of [["voicing", "Voicing"], ["filters", "Live filters"], ["sound", "Sound"]]) {
    const button = page.locator(`[data-focus-key="${trigger}"]`);
    await button.click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(page.locator(".workspace")).toHaveAttribute("inert", "");
    await expect(dialog.locator(".settings-close")).toBeFocused();
    expect(await dialog.locator("..").locator(".settings-backdrop").evaluate((el) => getComputedStyle(el).backdropFilter)).toContain("blur");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    await button.click();
    await dialog.locator("..").locator(".settings-backdrop").click({ position: { x: 5, y: 5 } });
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  }
});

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
  await expect(page.locator(".graph-control-help")).toBeHidden();
  await page.getByRole("button", { name: "Show graph help" }).tap();
  await expect(page.locator(".graph-control-help")).toHaveText("Play chords lets you play over the loop. + copies the selected chord.");
  for (const control of [
    page.locator(".canvas-empty-add"),
    page.locator("[data-action='loop-mode']"), page.getByRole("button", { name: "Fit loop" }),
    page.getByRole("button", { name: "Loop only view" }), page.locator("[data-focus-key='graph-add']"),
    page.locator("[data-focus-key='graph-remove']"),
  ]) {
    const box = await control.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole("button", { name: "Open loop editor" })).toHaveCount(0);

  await page.locator(".canvas-empty-add").tap();
  await page.getByRole("button", { name: "Loop only view" }).tap();
  await page.getByRole("button", { name: "Exit full view" }).tap();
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
  const graphPlay = page.locator("[data-focus-key='graph-play']");

  await graphPlay.tap();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.locator("[data-action='loop-mode']").tap();
  await expect(page.locator(".graph-control-help")).toContainText("over the loop");
  await expect(graphPlay).toBeEnabled();
  await expect(graphPlay).toHaveAttribute("aria-label", "Pause playback from Your Loop controls");
  await page.locator(".graph-keyboard summary").tap();
  const sounds = await page.evaluate(() => window.__discoverySounds);
  await page.locator("[data-graph-node]").first().tap();
  await expect.poll(() => page.evaluate(() => window.__discoverySounds)).toBeGreaterThan(sounds);
  await page.locator(".graph-keyboard summary").tap();
  await page.locator("[data-action='loop-mode']").tap();
  await expect(page.locator(".step-chip.selected")).toContainText(name);
  expect(await graph(page)).toEqual(before);

  await page.getByRole("button", { name: "Full view", exact: true }).tap();
  await expect(graphPlay).toBeVisible();
  await page.getByRole("button", { name: "Loop only view" }).tap();
  await page.getByRole("button", { name: "Exit full view" }).tap();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await page.getByRole("button", { name: "Full view", exact: true }).tap();
  await page.getByRole("button", { name: "Loop only view" }).tap();
  await expect(graphPlay).toBeVisible();
  await expect(page.getByRole("button", { name: "Open loop editor" })).toHaveCount(0);
  await page.getByRole("button", { name: "Exit full view" }).tap();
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
  const graphPlay = page.locator("[data-focus-key='graph-play']");
  await keyboardActivate(page, graphPlay);
  await page.keyboard.press("Escape");
  await expect(page.locator(".step-chip.selected")).toContainText(name);
  await expect(graphPlay).toBeVisible();
  await keyboardActivate(page, page.getByRole("button", { name: "Full view", exact: true }));
  await keyboardActivate(page, page.getByRole("button", { name: "Loop only view" }));
  await expect(graphPlay).toBeVisible();
  await expect(page.getByRole("button", { name: "Open loop editor" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".step-chip")).toHaveCount(2);
  expect(await graph(page)).toEqual(before);
  await keyboardActivate(page, page.getByRole("button", { name: "Pause loop" }));
});
