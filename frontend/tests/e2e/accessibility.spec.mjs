import { expect, test } from "@playwright/test";

async function tabUntil(page, selector) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await page.locator(selector).evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Could not reach ${selector} using Tab`);
}

test("keyboard-only users can add a chord and start and stop the loop", async ({ page }) => {
  await page.goto("/");
  await tabUntil(page, ".canvas-empty-add");
  await page.keyboard.press("Enter");
  await expect(page.locator(".step-chip")).toHaveCount(1);

  await tabUntil(page, '[data-focus-key="play"]');
  await expect(page.getByRole("button", { name: "Play loop" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Play loop" })).toBeFocused();
});

test("keyboard-only editing, voicing, saving and recovering a loop", async ({ page }) => {
  await page.goto("/");
  await tabUntil(page, ".canvas-empty-add");
  await page.keyboard.press("Enter");
  await tabUntil(page, "[data-focus-key='graph-add']");
  await page.keyboard.press("Enter");
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await tabUntil(page, ".loop-actions summary");
  await page.keyboard.press("Enter");
  await tabUntil(page, "[data-focus-key='add-initial']");
  await page.keyboard.press("Enter");
  await tabUntil(page, "[data-focus-key='chord-0']");
  await page.keyboard.press("Enter");
  await expect(page.locator(".step-chip")).toHaveCount(3);
  await expect(page.locator(".progression-group")).toHaveCount(2);
  await tabUntil(page, "[data-focus-key='edit-node']");
  await page.keyboard.press("Enter");
  await tabUntil(page, "[data-node-timing-setting='beats-override']");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Chord details" })).toBeHidden();

  await tabUntil(page, "[data-focus-key='play']");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeFocused();
  await tabUntil(page, "[data-focus-key='voicing']");
  await page.keyboard.press("Enter");
  const voicing = page.getByRole("dialog", { name: "Voicing", exact: true });
  await expect(voicing).toHaveAttribute("aria-modal", "true");
  await tabUntil(page, "[data-focus-key='voicing-chord-range']");
  await page.keyboard.press("ArrowRight");
  await expect(voicing.getByLabel("Chord voicing slider")).toHaveAttribute("aria-valuetext", "+1 octaves");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-focus-key='voicing']")).toBeFocused();
  await tabUntil(page, "[data-focus-key='play']");
  await page.keyboard.press("Enter");

  await tabUntil(page, "[data-focus-key='saved']");
  await page.keyboard.press("Enter");
  await tabUntil(page, ".saved-loops-modal.open [data-saved-loop-input='name']");
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Keyboard loop");
  await tabUntil(page, ".saved-loops-modal.open [data-saved-loops-action='copy']");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /Load loop Keyboard loop/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await tabUntil(page, "[data-focus-key='graph-remove']");
  await page.keyboard.press("Enter");
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await tabUntil(page, "[data-focus-key='saved']");
  await page.keyboard.press("Enter");
  await tabUntil(page, ".saved-loops-modal.open [data-saved-loop-id]");
  await page.keyboard.press("Enter");
  const decision = page.getByRole("dialog", { name: /Unsaved changes before loading/ });
  await expect(decision).toBeVisible();
  await tabUntil(page, "[data-unsaved-choice='discard']");
  await page.keyboard.press("Enter");
  await expect(page.locator(".step-chip")).toHaveCount(3);
  await expect(page.locator(".progression-group")).toHaveCount(2);
});

test("keyboard focus is visible and named dialogs have ordered focus and Escape dismissal", async ({ page }) => {
  await page.goto("/");
  const trigger = ".app-menu-trigger";
  await tabUntil(page, trigger);
  await expect(page.locator(trigger)).toBeFocused();
  expect(await page.locator(trigger).evaluate((element) => getComputedStyle(element).outlineWidth)).toBe("3px");
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "App menu" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.getByRole("button", { name: "Close app menu" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Chord style")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Always Play Chords")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByLabel("Chord style")).toBeFocused();
  await page.keyboard.press("Escape");

  await expect(dialog).toBeHidden();
  await expect(page.locator(trigger)).toBeFocused();
});

test("long dialogs and key controls keep their headings and close buttons accessible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open app menu" }).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  await menu.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await menu.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const menuHeader = menu.locator(".settings-header");
  expect((await menuHeader.boundingBox()).y).toBeGreaterThanOrEqual((await menu.boundingBox()).y);
  await expect(menu.getByRole("button", { name: "Close app menu" })).toBeInViewport();
  await menu.getByRole("button", { name: "Close app menu" }).click();

  await page.locator("[data-focus-key='key']").click();
  const key = page.getByRole("dialog", { name: "Key and tempo" });
  await expect(key.getByRole("heading", { name: "Key & tempo" })).toBeVisible();
  await key.getByText("Rhythm / timing").click();
  await key.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await key.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(key.getByRole("button", { name: "Close key and tempo" })).toBeInViewport();
  expect((await key.locator(".tone-popover-heading").boundingBox()).y).toBeGreaterThanOrEqual((await key.boundingBox()).y);
  await key.getByRole("button", { name: "Close key and tempo" }).click();

  await page.locator(".canvas-empty-add").click();
  await page.keyboard.press("Escape");
  await page.locator("[data-focus-key='edit-node']").click();
  const details = page.getByRole("dialog", { name: "Chord details" });
  await details.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await details.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(details.getByRole("button", { name: "Close chord details" })).toBeInViewport();
  expect((await details.locator(".settings-header").boundingBox()).y).toBeGreaterThanOrEqual((await details.boundingBox()).y);
});

test("unsaved-load decision names its action, preserves edits, and restores focus on Escape and backdrop dismissal", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  const name = loops.getByLabel("Loop name");
  await name.fill("Source loop");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await page.keyboard.press("Escape");
  await page.getByText("Loop actions", { exact: true }).click();
  await page.getByRole("button", { name: "Clear workspace" }).click();
  const clearDecision = page.locator("dialog.unsaved-changes-dialog");
  await expect(clearDecision).toBeVisible();
  const discardClear = clearDecision.getByRole("button", { name: "Discard and continue" });
  if (await discardClear.count()) await discardClear.click();
  else await clearDecision.getByRole("button", { name: "Clear workspace" }).click();
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await loops.getByLabel("Loop name").fill("Target loop");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await page.getByRole("button", { name: "Loops", exact: true }).click();

  const sourceLoop = loops.getByRole("button", { name: /Load loop Source loop/ });
  await sourceLoop.click();
  const decision = page.getByRole("dialog", { name: /Unsaved changes before loading another loop/ });
  await expect(decision).toContainText("load the saved loop");
  await expect(decision).toContainText('Saving will update the existing saved loop "Target loop".');
  await expect(decision.getByRole("button", { name: "Save and continue" })).toBeVisible();
  await expect(decision.getByRole("button", { name: "Discard and continue" })).toBeVisible();
  await expect(decision.getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(decision).toBeHidden();
  await expect(sourceLoop).toBeFocused();
  await expect(page.locator(".step-chip")).toHaveCount(2);

  await sourceLoop.click();
  await expect(decision).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(decision).toBeHidden();
  await expect(sourceLoop).toBeFocused();
  await expect(page.locator(".step-chip")).toHaveCount(2);
});

test("SIMULATION: MIDI is opt-in and its status and reconnect action are keyboard accessible", async ({ page }) => {
  await page.addInitScript(() => {
    window.__midiRequests = 0;
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async () => {
        window.__midiRequests++;
        throw new DOMException("Permission denied", "NotAllowedError");
      },
    });
  });
  await page.goto("/");
  await tabUntil(page, ".midi-button");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "MIDI" });
  const toggle = dialog.locator("[data-setting=midi-enabled]");
  const refresh = dialog.getByRole("button", { name: "Connect / refresh outputs" });
  await expect(toggle).not.toBeChecked();
  await expect.poll(() => page.evaluate(() => window.__midiRequests)).toBe(0);
  await expect(dialog.locator("[data-midi-connection-status]")).toContainText("MIDI is off");
  await expect(dialog.locator("[data-midi-connection-status]")).toHaveAttribute("role", "status");

  await expect(dialog.getByRole("button", { name: "Close settings" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(refresh).toBeFocused();
  await page.keyboard.press("Enter");

  const announcement = dialog.locator("[data-midi-connection-status]");
  await expect(announcement).toContainText("permission denied");
  await expect(announcement).toContainText("Local audio remains available");
  await expect(dialog.getByRole("button", { name: "Connect / refresh outputs" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__midiRequests)).toBe(1);
  const globalAnnouncement = page.locator("[data-platform-status]");
  await expect(globalAnnouncement).toContainText("Local audio remains available");
  await expect(globalAnnouncement).toHaveAttribute("role", "status");
});

test("SIMULATION: changing a MIDI channel does not repeat an unchanged connection status", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async () => ({ outputs: new Map([["keys", { id: "keys", name: "Test keys", send() {} }]]), onstatechange: null }),
    });
  });
  await page.goto("/");
  await page.locator(".midi-button").click();
  const dialog = page.getByRole("dialog", { name: "MIDI" });
  await dialog.getByLabel("MIDI", { exact: true }).check();
  const status = dialog.locator("[data-midi-connection-status]");
  await expect(status).toContainText("MIDI connected");
  await status.evaluate((element) => {
    window.__midiStatusChanges = 0;
    new MutationObserver(() => { window.__midiStatusChanges++; }).observe(element, { childList: true, characterData: true, subtree: true });
  });
  await dialog.getByLabel("Progression MIDI Channel").selectOption("2");
  expect(await page.evaluate(() => window.__midiStatusChanges)).toBe(0);
});

for (const { width, height, zoom = 1 } of [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 640, height: 360 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
  { width: 780, height: 844, zoom: 2 },
]) {
  test(`menu target and key popover leave transport reachable at ${width}x${height}, ${zoom}x CSS zoom`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Viewport is set explicitly");
    await page.setViewportSize({ width, height });
    await page.goto("/");
    if (zoom !== 1) await page.evaluate((value) => { document.documentElement.style.zoom = String(value); }, zoom);
    await page.locator(".canvas-empty-add").click();
    const menu = await page.locator(".app-menu-trigger").boundingBox();
    expect(menu.width).toBeGreaterThanOrEqual(44);
    expect(menu.height).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: /Change key and tempo/ }).click();
    const popover = await page.getByRole("dialog", { name: "Key and tempo" }).boundingBox();
    for (const button of await page.locator(".transport button:visible").all()) {
      const bounds = await button.boundingBox();
      const intersects = popover.x < bounds.x + bounds.width && popover.x + popover.width > bounds.x
        && popover.y < bounds.y + bounds.height && popover.y + popover.height > bounds.y;
      expect(intersects, `Popover covers ${await button.getAttribute("data-focus-key")}`).toBe(false);
    }
  });
}

test("reduced motion removes app transitions and responds to a runtime preference change", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const modal = page.locator(".settings-modal.app-menu-modal");
  expect(await modal.evaluate((element) => getComputedStyle(element).transitionDuration)).not.toBe("0s");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => modal.evaluate((element) => getComputedStyle(element).transitionDuration)).toBe("0s");
  expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
});
