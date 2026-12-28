import { expect, test } from "@playwright/test";

const settingsKey = "sonic-saucepan-settings-v1";
const graphKey = "sonic-saucepan-session-graph-v1";

test("preferences and diagnostics persist, and reset requires confirmation", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  await loops.getByLabel("Loop name").fill("Keep me");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await page.evaluate(() => localStorage.setItem("other-app-data", "untouched"));

  await page.getByRole("button", { name: "Open app menu" }).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  await menu.getByLabel("Chord style").selectOption("jazz");
  await menu.getByLabel("Always Play Chords").uncheck();
  await menu.getByLabel("Debug console").check();
  await expect(menu.getByLabel("Debug console")).toBeFocused();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  await expect(page.getByRole("region", { name: "Debug console" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await expect(menu.getByLabel("Chord style")).toHaveValue("jazz");
  await expect(menu.getByLabel("Always Play Chords")).not.toBeChecked();
  await expect(menu.getByLabel("Debug console")).toBeChecked();
  await expect(menu.getByText(/tab backup/)).toBeVisible();

  const before = await page.evaluate(({ settingsKey, graphKey }) => ({
    settings: localStorage.getItem(settingsKey),
    graph: localStorage.getItem(graphKey),
    backup: sessionStorage.getItem(graphKey),
    loops: localStorage.getItem("sonic-saucepan-saved-loops-v1"),
  }), { settingsKey, graphKey });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Choose Cancel");
    await dialog.dismiss();
  });
  await menu.getByRole("button", { name: "Reset All" }).click();
  expect(await page.evaluate(({ settingsKey, graphKey }) => ({
    settings: localStorage.getItem(settingsKey),
    graph: localStorage.getItem(graphKey),
    backup: sessionStorage.getItem(graphKey),
    loops: localStorage.getItem("sonic-saucepan-saved-loops-v1"),
  }), { settingsKey, graphKey })).toEqual(before);
  await expect(menu).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await menu.getByRole("button", { name: "Reset All" }).click();
  await expect(page.locator(".canvas-empty-add")).toBeVisible();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await expect(menu.getByLabel("Always Play Chords")).toBeChecked();
  await expect(menu.getByLabel("Chord style")).toHaveValue("original");
  await expect(menu.getByLabel("Debug console")).not.toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem("other-app-data"))).toBe("untouched");
  await menu.getByRole("button", { name: "Close app menu" }).click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Saved loops" })).toContainText("No saved loops yet");
});

test("picker previews follow the preference without stopping the loop", async ({ page }) => {
  await page.addInitScript(() => {
    window.__previewOscillators = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__previewOscillators++;
      return start.apply(this, args);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Open app menu" }).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  await menu.getByLabel("Always Play Chords").uncheck();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  await page.getByRole("button", { name: "Play loop" }).click();

  const previewDelta = () => page.locator("[data-chord-index]").nth(1).evaluate((button) => {
    const before = window.__previewOscillators;
    button.click();
    return window.__previewOscillators - before;
  });
  expect(await previewDelta()).toBe(0);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await menu.getByLabel("Always Play Chords").check();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  expect(await previewDelta()).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.getByRole("button", { name: "Pause loop" }).click();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await menu.getByLabel("Always Play Chords").uncheck();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  expect(await previewDelta()).toBeGreaterThan(0);
});

test("contextual and keyboard help is available without hover", async ({ page, isMobile }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open app menu" }).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  await expect(menu.getByText(/previews it even while a loop is playing/)).toBeHidden();
  await menu.getByLabel("Show help and hints").check();
  const help = menu.locator(".app-help summary");
  if (isMobile) await help.tap();
  else {
    await help.focus();
    await page.keyboard.press("Enter");
  }
  await expect(menu.getByText(/complete keyboard reference/)).toBeVisible();
  await expect(menu.getByText(/previews it even while a loop is playing/)).toBeVisible();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  await expect(page.locator(".graph-extra-help")).toBeHidden();
  await page.getByRole("button", { name: "Show graph help" }).click();
  await expect(page.locator(".graph-extra-help")).toBeVisible();
  const graphHelp = page.locator(".graph-keyboard summary");
  if (isMobile) {
    await graphHelp.focus();
    await page.keyboard.press("Enter");
  }
  else {
    await graphHelp.focus();
    await page.keyboard.press("Enter");
  }
  await expect(page.locator(".graph-keyboard-content")).toContainText("Delete or Backspace");
  await expect(page.locator(".graph-keyboard-content")).toContainText("Space starts or pauses");
  await page.keyboard.press("Escape");
  const filters = page.locator(".transport").getByRole("button", { name: /^Filters/ });
  if (isMobile) await filters.tap();
  else {
    await filters.focus();
    await page.keyboard.press("Enter");
  }
  await expect(page.locator("#performance-filters")).toContainText("Frequency sets where the filter acts");
  await expect(page.locator("#performance-filters")).toContainText("hold Space or Enter");
});
