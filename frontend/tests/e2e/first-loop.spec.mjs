import { expect, test } from "@playwright/test";

const graphKey = "sonic-saucepan-session-graph-v1";
const viewKey = "sonic-saucepan-interaction-v1";
const graph = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), graphKey);

for (const width of [1280, 360, 390, 430]) {
  test(`first loop editing and style recovery at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      window.__firstLoopSounds = 0;
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...args) {
        window.__firstLoopSounds++;
        return start.apply(this, args);
      };
    });
    await page.goto("/");
    await page.getByRole("button", { name: "+ Add C" }).click();
    await page.getByRole("button", { name: "Show graph help" }).click();
    await expect(page.locator(".canvas-hint")).toContainText("Tap the selected chord to change it");
    const hint = await page.locator(".canvas-hint").boundingBox();
    const keyboard = await page.locator(".graph-keyboard summary").boundingBox();
    expect(hint.x + hint.width).toBeLessThanOrEqual(keyboard.x);

    const mode = page.locator("[data-action='loop-mode']");
    await expect(mode).toHaveText("");
    await expect(mode).toHaveAttribute("aria-label", "Edit mode; switch to Play chords");
    await mode.click();
    await expect(mode).toBeFocused();
    await expect(mode).toHaveText("");
    await expect(mode).toHaveAttribute("aria-label", "Play chords mode; switch to Edit");
    await expect(page.locator(".transport-copy")).toContainText("Tap a chord to audition");
    const beforeAudition = await page.evaluate(() => window.__firstLoopSounds);
    await page.locator(".graph-keyboard summary").focus();
    await page.keyboard.press("Enter");
    const graphNode = page.locator("[data-graph-node]").first();
    const beforeNodes = (await graph(page)).nodes;
    await graphNode.click();
    await expect.poll(() => page.evaluate(() => window.__firstLoopSounds)).toBeGreaterThan(beforeAudition);
    expect((await graph(page)).nodes).toEqual(beforeNodes);
    await page.locator(".graph-keyboard summary").focus();
    await page.keyboard.press("Enter");
    await mode.click();
    await expect(mode).toBeFocused();
    await expect(mode).toHaveText("");
    await page.getByRole("button", { name: "Play loop" }).click();
    await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
    await page.getByRole("button", { name: "Pause loop" }).click();

    await page.keyboard.press("Escape");
    await expect(page.locator("[data-chord-index]").first()).toBeVisible();
    await page.locator(".step-chip").first().click();
    await expect(page.locator(".picker-choice-row")).toContainText("Replace C with");
    const replacement = page.locator("[data-chord-index]").nth(1);
    const chordName = await replacement.locator("strong").innerText();
    await replacement.click();
    await expect(replacement).toBeFocused();
    await expect(replacement).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".step-chip").first()).toContainText(chordName);
    await page.getByRole("button", { name: /Copy .* after itself/ }).click();
    await expect(page.locator(".step-chip")).toHaveCount(2);
    await page.getByRole("button", { name: "Edit selected chord" }).click();
    const details = page.getByRole("dialog", { name: "Chord details" });
    await expect(details).toBeVisible();
    await details.getByRole("button", { name: "Close chord details" }).click();
    await expect(page.getByRole("button", { name: "Edit selected chord" })).toBeFocused();

    await page.getByRole("button", { name: "Loops", exact: true }).click();
    const loops = page.getByRole("dialog", { name: "Saved loops" });
    await loops.getByText("About saving loops").click();
    await expect(loops.getByText("Loading or starting a new loop replaces the workspace.")).toBeVisible();
    await loops.getByLabel("Loop name").fill("First loop");
    await loops.getByRole("button", { name: "Save new loop" }).click();
    await expect(loops.getByRole("button", { name: /Load loop First loop/ })).toBeVisible();
    await loops.getByRole("button", { name: "Close saved loops" }).click();
    await page.getByRole("button", { name: "Remove selected chord" }).click();
    await expect(page.locator(".step-chip")).toHaveCount(1);
    await page.getByRole("button", { name: "Loops", exact: true }).click();
    await loops.getByRole("button", { name: /Load loop First loop/ }).click();
    await page.getByRole("dialog", { name: /Unsaved changes before loading another loop/ })
      .getByRole("button", { name: "Discard and continue" }).click();
    await expect(page.locator(".step-chip")).toHaveCount(2);
    await expect(page.locator(".step-chip").first()).toContainText(chordName);

    await page.addInitScript((key) => {
      if (sessionStorage.getItem("first-loop-style-seeded")) return;
      const view = JSON.parse(localStorage.getItem(key) || "{}");
      view.activeStyleId = "missing-style";
      localStorage.setItem(key, JSON.stringify(view));
      sessionStorage.setItem("first-loop-style-seeded", "true");
    }, viewKey);
    await page.reload();
    const warning = page.locator(".style-warning");
    await expect(warning).toContainText('Chord style "missing-style" is unavailable');
    await expect(warning).toContainText("Existing chords are preserved");
    await expect(page.locator("[data-chord-index]")).toHaveCount(0);
    const preserved = (await graph(page)).nodes;
    const recover = warning.getByRole("button", { name: "Choose chord style" });
    const bounds = await recover.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    await recover.click();
    const menu = page.getByRole("dialog", { name: "App menu" });
    const style = menu.getByLabel("Chord style");
    await expect(style).toBeFocused();
    await style.selectOption("original");
    await expect(style).toBeFocused();
    await menu.getByRole("button", { name: "Close app menu" }).click();
    await expect(warning).toHaveCount(0);
    await expect(page.locator(".graph-keyboard summary")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-chord-index]").first()).toBeVisible();
    expect((await graph(page)).nodes).toEqual(preserved);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("an empty workspace can recover from an unavailable style", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify({ activeStyleId: "missing-style" }));
  }, viewKey);
  await page.goto("/");
  await expect(page.locator(".canvas-empty-add")).toBeDisabled();
  await page.getByRole("button", { name: "Choose chord style" }).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  await menu.getByLabel("Chord style").selectOption("original");
  await menu.getByRole("button", { name: "Close app menu" }).click();
  await expect(page.locator(".canvas-empty-add")).toBeEnabled();
  await page.locator(".canvas-empty-add").click();
  await expect(page.getByRole("button", { name: "Play loop" })).toBeEnabled();
});
