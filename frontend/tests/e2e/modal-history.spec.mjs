import { expect, test } from "@playwright/test";

const marker = (page) => page.evaluate(() => history.state?.__sonicSaucepanModal?.entry?.kind ?? null);

async function enterApp(page) {
  await page.goto("/?previous=1");
  await page.goto("/");
}

for (const modal of [
  { button: ".midi-button", name: "MIDI", kind: "settings", close: "Close settings" },
  { button: "[data-focus-key=graph-sound]", name: "Sound", kind: "sound", close: "Close Sound" },
  { button: "[data-focus-key=voicing]", name: "Voicing", kind: "voicing", close: "Close voicing" },
  { button: "[data-focus-key=filters]", name: "Live filters", kind: "filters", close: "Close live filters" },
  { button: "[data-action=saved-loops]", name: "Saved loops", kind: "loops", close: "Close saved loops" },
]) {
  test(`${modal.name} follows Back, Forward and the close button`, async ({ page }) => {
    await enterApp(page);
    await page.locator(modal.button).click();
    const dialog = page.getByRole("dialog", { name: modal.name });
    await expect(dialog).toBeVisible();
    await expect.poll(() => marker(page)).toBe(modal.kind);

    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL("/");
    await page.goForward();
    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: modal.close }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => marker(page)).toBeNull();
    await page.goBack();
    await expect(page).toHaveURL("/?previous=1");
  });
}

test("chord details and chord sheet restore with Forward", async ({ page }) => {
  await enterApp(page);
  await page.locator(".canvas-empty-add").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  const details = page.getByRole("dialog", { name: "Chord details" });
  await expect(details).toBeVisible();
  await page.goBack();
  await expect(details).toBeHidden();
  await page.goForward();
  await expect(details).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect.poll(() => marker(page)).toBeNull();

  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name: "Share chord sheet" }).click();
  const sheet = page.locator("dialog.chord-sheet-dialog");
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await page.goForward();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close chord sheet" }).click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => marker(page)).toBeNull();
  await page.goBack();
  await expect(page).toHaveURL("/?previous=1");
});

test("loading and clearing a loop remove the active modal history entry", async ({ page }) => {
  await enterApp(page);
  await page.locator(".canvas-empty-add").click();
  await page.locator("[data-action=saved-loops]").click();
  await page.getByLabel("Loop name").fill("History test");
  await page.getByRole("button", { name: "Save new loop" }).click();
  await page.getByRole("dialog", { name: "Saved loops" }).getByRole("button", { name: "Close saved loops" }).click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.locator("[data-action=saved-loops]").click();
  await page.getByRole("button", { name: /Load loop History test/ }).click();
  await page.getByRole("dialog", { name: /Unsaved changes before loading another loop/ })
    .getByRole("button", { name: "Discard and continue" }).click();
  await expect(page.getByRole("dialog", { name: "Saved loops" })).toBeHidden();
  await expect.poll(() => marker(page)).toBeNull();

  await page.keyboard.press("Escape");
  await page.getByText("Loop actions", { exact: true }).click();
  await page.getByRole("button", { name: "Clear workspace" }).click();
  const clearDecision = page.locator("dialog.unsaved-changes-dialog");
  await expect(clearDecision).toBeVisible();
  await expect(clearDecision).toContainText("Saved loops will not be deleted.");
  const discardClear = clearDecision.getByRole("button", { name: "Discard and continue" });
  if (await discardClear.count()) await discardClear.click();
  else await clearDecision.getByRole("button", { name: "Clear workspace" }).click();
  await expect(page.getByRole("dialog", { name: "Saved loops" })).toBeHidden();
  await expect.poll(() => marker(page)).toBeNull();
  await page.goBack();
  await expect(page).toHaveURL("/?previous=1");
});

test("Back cancels an unsaved decision before closing the saved-loops panel", async ({ page }) => {
  await enterApp(page);
  await page.locator(".canvas-empty-add").click();
  await page.locator("[data-action=saved-loops]").click();
  await page.getByLabel("Loop name").fill("Back test");
  await page.getByRole("button", { name: "Save new loop" }).click();
  await page.getByRole("dialog", { name: "Saved loops" }).getByRole("button", { name: "Close saved loops" }).click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.locator("[data-action=saved-loops]").click();
  await page.getByRole("button", { name: /Load loop Back test/ }).click();
  const decision = page.locator("dialog.unsaved-changes-dialog");
  await expect(decision).toBeVisible();

  await page.goBack();
  await expect(decision).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Saved loops" })).toBeHidden();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await page.goForward();
  await expect(page.getByRole("dialog", { name: "Saved loops" })).toBeVisible();
  await expect(page.locator(".step-chip")).toHaveCount(2);
});

test("reload does not restore a stale modal history entry", async ({ page }) => {
  await enterApp(page);
  await page.locator(".midi-button").click();
  await page.reload();
  await expect(page.getByRole("dialog", { name: "MIDI" })).toBeHidden();
  await expect.poll(() => marker(page)).toBeNull();
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page).toHaveURL("/?previous=1");
});

test("opening another modal immediately after closing keeps history in sync", async ({ page }) => {
  await enterApp(page);
  await page.locator(".midi-button").click();
  await page.evaluate(() => {
    document.querySelector("[data-settings-action=close].settings-close").click();
    document.querySelector("[data-action=saved-loops]").click();
  });
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  await expect(loops).toBeVisible();
  await expect.poll(() => marker(page)).toBe("loops");
  await page.goBack();
  await expect(loops).toBeHidden();
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page).toHaveURL("/?previous=1");
});

test("changing the chord in details is retained by Forward", async ({ page }) => {
  await enterApp(page);
  await page.locator(".canvas-empty-add").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  const select = page.getByRole("combobox", { name: "Chord", exact: true });
  const firstValue = await select.locator("option").first().getAttribute("value");
  await select.selectOption(firstValue);
  await page.goBack();
  await page.goForward();
  await expect(select).toHaveValue(firstValue);
});

test("closing the chord sheet and immediately opening another modal does not retain the sheet", async ({ page }) => {
  await enterApp(page);
  await page.locator(".canvas-empty-add").click();
  await page.keyboard.press("Escape");
  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name: "Share chord sheet" }).click();
  await page.evaluate(() => {
    document.querySelector("[data-sheet-close]").click();
    document.querySelector(".midi-button").click();
  });
  const midi = page.getByRole("dialog", { name: "MIDI" });
  await expect(midi).toBeVisible();
  await expect.poll(() => marker(page)).toBe("settings");
  await page.goBack();
  await expect(midi).toBeHidden();
  await expect(page.locator("dialog.chord-sheet-dialog")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/?previous=1");
});
