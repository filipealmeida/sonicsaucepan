import { test, expect } from "@playwright/test";

const key = "sonic-saucepan-saved-loops-v1";

test("save, update, copy, duplicate and load keep their targets explicit", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  await expect(loops).toContainText("Unsaved changes");
  await expect(loops.getByText("Loops include chords")).toBeHidden();
  await loops.getByText("About saving loops").click();
  await expect(loops.getByText("Loops include chords")).toBeVisible();
  await loops.getByLabel("Loop name").fill("Original");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  await expect(loops.locator(".saved-loop-context")).toContainText("Original · Saved");
  await loops.getByLabel("Copy name").fill(" original ");
  await loops.getByRole("button", { name: "Save a copy" }).click();
  await expect(loops.getByRole("alert")).toContainText("already exists");
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).length, key)).toBe(1);
  await loops.getByLabel("Copy name").fill("Copy");
  await loops.getByRole("button", { name: "Save a copy" }).click();
  const copies = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  expect(copies.map((loop) => loop.name)).toEqual(["Copy", "Original"]);
  expect(copies[0].id).not.toBe(copies[1].id);
  await page.reload();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await expect(loops.locator(".saved-loop-context")).toContainText("Copy · Saved");
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.reload();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await expect(loops).toContainText("Unsaved changes");
  await expect(loops.getByRole("button", { name: "Save changes to Copy" })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await loops.getByRole("button", { name: "Save changes to Copy" }).click();
  const updated = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  expect(Object.keys(updated[0].graph.nodes)).toHaveLength(2);
  expect(Object.keys(updated[1].graph.nodes)).toHaveLength(1);
  await loops.getByRole("button", { name: "Load loop Original" }).click();
  await expect(page.locator(".step-chip")).toHaveCount(1);
});

test("pagination preserves keyboard position and announces the displayed range", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await page.getByRole("button", { name: "Save new loop" }).click();
  await page.evaluate((k) => {
    const [record] = JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k, JSON.stringify(Array.from({ length: 10 }, (_, index) => ({
      ...record, id: `page-${index}`, name: `Loop ${index + 1}`,
    }))));
  }, key);
  await page.reload();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  const pageTwo = loops.getByRole("button", { name: "Page 2" });
  await pageTwo.focus();
  await page.keyboard.press("Enter");
  await expect(pageTwo).toBeFocused();
  await expect(pageTwo).toHaveAttribute("aria-current", "page");
  await expect(loops.locator(".saved-loop-index")).toContainText("Showing 9–10 of 10");
  await expect(loops.getByRole("list", { name: "Saved loops" }).getByRole("listitem")).toHaveCount(2);
  await expect(loops.getByRole("button", { name: "Load loop Loop 9" })).toBeVisible();
});

test("storage failure leaves both the workspace and saved loop intact", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  await loops.getByLabel("Loop name").fill("Kept");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  const before = await page.evaluate((k) => localStorage.getItem(k), key);
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.evaluate((k) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === k) throw new DOMException("Storage full", "QuotaExceededError");
      return original.call(this, name, value);
    };
  }, key);
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await loops.getByRole("button", { name: "Save changes to Kept" }).click();
  await expect(loops.getByRole("alert").first()).toContainText("Could not save");
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(before);
  await loops.getByRole("button", { name: "Load loop Kept (current saved loop)" }).click();
  await page.getByRole("dialog", { name: /Unsaved changes before loading/ }).getByRole("button", { name: "Cancel" }).click();
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await expect(page.locator(".step-chip")).toHaveCount(2);
});

test("New loop protects edits and leaves saved loops intact", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  await loops.getByLabel("Loop name").fill("Kept");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  const saved = await page.evaluate((k) => localStorage.getItem(k), key);
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await loops.getByRole("button", { name: "New loop", exact: true }).click();
  const decision = page.getByRole("dialog", { name: /Unsaved changes before clearing/ });
  await decision.getByRole("button", { name: "Cancel" }).click();
  await expect(loops).toBeVisible();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await loops.getByRole("button", { name: "New loop", exact: true }).click();
  await decision.getByRole("button", { name: "Discard and continue" }).click();
  await expect(loops).toBeHidden();
  await expect(page.locator(".step-chip")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(saved);
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await expect(loops.locator(".saved-loop-context")).toContainText("New loop · Not yet saved");
  await expect(loops.getByRole("button", { name: "Load loop Kept" })).toBeVisible();
});

test("New loop works for an empty saved loop", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  await loops.getByLabel("Loop name").fill("Empty");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  await loops.getByRole("button", { name: "New loop", exact: true }).click();
  await expect(loops).toBeHidden();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await expect(loops.locator(".saved-loop-context")).toContainText("New loop · Not yet saved");
  await expect(loops.getByRole("button", { name: "Load loop Empty" })).toBeVisible();
});

test("clear workspace decision buttons are aligned and equally sized", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.keyboard.press("Escape");
  await page.getByText("Loop actions", { exact: true }).click();
  await page.getByRole("button", { name: "Clear workspace" }).click();
  const buttons = page.locator(".unsaved-changes-actions button");
  await expect(buttons).toHaveCount(3);
  const boxes = await buttons.evaluateAll((elements) => elements.map((element) => {
    const { x, width, height } = element.getBoundingClientRect();
    return { x, width, height };
  }));
  expect(boxes[1]).toEqual(boxes[0]);
  expect(boxes[2]).toEqual(boxes[0]);
});
