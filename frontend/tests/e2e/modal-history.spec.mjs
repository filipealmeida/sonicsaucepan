import { expect, test } from "@playwright/test";

const marker = (page) => page.evaluate(() => history.state?.__sonicSaucepanModal?.entry?.kind ?? null);

async function enterApp(page) {
  await page.goto("/?previous=1");
  await page.goto("/");
}

for (const modal of [
  { button: ".midi-button", name: "MIDI", kind: "settings", close: "Close settings" },
  { button: "[data-focus-key=graph-sound]", name: "Sound", kind: "sound", close: "Close perform options" },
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
  await page.getByLabel("Loop Name").fill("History test");
  await page.getByRole("button", { name: "Save Current State" }).click();
  await page.getByRole("button", { name: /History test/ }).click();
  await expect(page.getByRole("dialog", { name: "Saved loops" })).toBeHidden();
  await expect.poll(() => marker(page)).toBeNull();

  await page.locator("[data-action=saved-loops]").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear Workspace" }).click();
  await expect(page.getByRole("dialog", { name: "Saved loops" })).toBeHidden();
  await expect.poll(() => marker(page)).toBeNull();
  await page.goBack();
  await expect(page).toHaveURL("/?previous=1");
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
  const select = page.getByLabel("Editing chord");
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
