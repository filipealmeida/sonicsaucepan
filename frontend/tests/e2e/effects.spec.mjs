import { expect, test } from "@playwright/test";

for (const showHelp of [false, true]) {
  test(`equalizer and filters keep their actions at the top with help ${showHelp ? "on" : "off"}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto("/");
    if (showHelp) {
      await page.getByRole("button", { name: "Open app menu" }).click();
      const menu = page.getByRole("dialog", { name: "App menu" });
      await menu.getByLabel("Show help and hints").check();
      await menu.getByRole("button", { name: "Close app menu" }).click();
    }

    await page.locator("[data-focus-key='equalizer']").click();
    const equalizer = page.getByRole("dialog", { name: "Equalizer" });
    const reset = equalizer.getByRole("button", { name: "Reset equalizer" });
    expect((await reset.boundingBox()).y).toBeLessThan((await equalizer.getByLabel(/Low \(200 Hz\)/).boundingBox()).y);
    await equalizer.getByLabel(/Low \(200 Hz\)/).fill("6");
    await reset.click();
    await expect(equalizer.getByLabel(/Low \(200 Hz\)/)).toHaveValue("0");
    await equalizer.getByRole("button", { name: "Close Equalizer" }).click();

    await page.locator("[data-focus-key='filters']").click();
    const filters = page.getByRole("dialog", { name: "Live filters" });
    const release = filters.getByRole("button", { name: "Release all filters" });
    expect((await release.boundingBox()).y).toBeLessThan((await filters.locator("[data-performance-filter] summary").first().boundingBox()).y);
    for (const summary of await filters.locator("[data-performance-filter] summary").all()) await summary.click();
    for (const latch of await filters.locator("[data-filter-latch]").all()) await latch.check();
    await expect(filters.locator("[data-filters-active]")).toContainText("Notch");
    await filters.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    expect(await filters.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(release).toBeInViewport();
    await expect(filters.getByRole("button", { name: "Close live filters" })).toBeInViewport();
    const firstFilter = filters.locator("[data-performance-filter] summary").first();
    await firstFilter.focus();
    expect((await firstFilter.boundingBox()).y).toBeGreaterThanOrEqual((await filters.locator(".settings-top").boundingBox()).y + (await filters.locator(".settings-top").boundingBox()).height);
    await filters.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await release.click();
    await expect(filters.locator("[data-filters-active]")).toHaveText("Active: none");
    await expect(filters.getByLabel("Latch low-pass filter (use slider to adjust)")).not.toBeChecked();
  });
}

test("equalizer is live, accessible from both toolbars, and restored with a saved loop", async ({ page }) => {
  await page.addInitScript(() => {
    window.eqChanges = [];
    const bands = new WeakMap();
    const create = AudioContext.prototype.createBiquadFilter;
    AudioContext.prototype.createBiquadFilter = function (...args) {
      const filter = create.apply(this, args);
      bands.set(filter.gain, filter);
      return filter;
    };
    const target = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (value, ...args) {
      if (bands.has(this)) window.eqChanges.push([bands.get(this).type, value]);
      return target.call(this, value, ...args);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  const trigger = page.locator("[data-focus-key='equalizer']");
  await trigger.click();
  const eq = page.getByRole("dialog", { name: "Equalizer" });
  await expect(eq).toContainText("Does not affect bass, metronome or external MIDI");
  await page.goBack();
  await expect(eq).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.goForward();
  await expect(eq).toBeVisible();
  await eq.getByLabel(/Low \(200 Hz\)/).fill("6");
  await eq.getByLabel(/Mid \(1 kHz\)/).fill("-3");
  expect(await page.evaluate(() => window.eqChanges)).toContainEqual(["lowshelf", 6]);
  expect(await page.evaluate(() => window.eqChanges)).toContainEqual(["peaking", -3]);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.reload();
  await page.locator("[data-focus-key='graph-equalizer']").click();
  await expect(eq.getByLabel(/Low \(200 Hz\)/)).toHaveValue("6");
  await expect(eq.getByLabel(/Mid \(1 kHz\)/)).toHaveValue("-3");
  await eq.getByRole("button", { name: "Close Equalizer" }).click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  const loops = page.getByRole("dialog", { name: "Saved loops" });
  await loops.getByLabel("Loop name").fill("Equalized");
  await loops.getByRole("button", { name: "Save new loop" }).click();
  await loops.getByRole("button", { name: "Close saved loops" }).click();
  await trigger.click();
  await eq.getByRole("button", { name: "Reset equalizer" }).click();
  await expect(eq.getByLabel(/Low \(200 Hz\)/)).toHaveValue("0");
  await eq.getByRole("button", { name: "Close Equalizer" }).click();
  await page.getByRole("button", { name: "Loops", exact: true }).click();
  await loops.getByRole("button", { name: /Load loop Equalized/ }).click();
  await page.getByRole("dialog", { name: /Unsaved changes before loading another loop/ })
    .getByRole("button", { name: "Discard and continue" }).click();
  await trigger.click();
  await expect(eq.getByLabel(/Low \(200 Hz\)/)).toHaveValue("6");
  await expect(eq.getByLabel(/Mid \(1 kHz\)/)).toHaveValue("-3");
});

test("the persistent effects rack and live filters remain separate", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.effectTargets = [];
    window.filterTargets = [];
    window.resonanceTargets = [];
    window.effectDelays = 0;
    window.effectDetunes = [];
    const detunes = new WeakSet();
    const filterParams = new WeakMap();
    const resonanceParams = new WeakMap();
    const createFilter = AudioContext.prototype.createBiquadFilter;
    AudioContext.prototype.createBiquadFilter = function (...args) {
      const filter = createFilter.apply(this, args);
      filterParams.set(filter.frequency, filter);
      resonanceParams.set(filter.Q, filter);
      return filter;
    };
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (...args) {
      const oscillator = createOscillator.apply(this, args);
      detunes.add(oscillator.detune);
      return oscillator;
    };
    const createDelay = AudioContext.prototype.createDelay;
    AudioContext.prototype.createDelay = function (...args) {
      window.effectDelays += 1;
      return createDelay.apply(this, args);
    };
    const setValue = AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime = function (value, ...args) {
      if (detunes.has(this)) window.effectDetunes.push(value);
      return setValue.call(this, value, ...args);
    };
    const target = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (value, ...args) {
      window.effectTargets.push(value);
      if (filterParams.has(this)) window.filterTargets.push([filterParams.get(this).type, value]);
      if (resonanceParams.has(this)) window.resonanceTargets.push([resonanceParams.get(this).type, value]);
      return target.call(this, value, ...args);
    };
  });
  await page.goto("/");
  const openEffects = () => page.locator(".transport").getByRole("button", { name: "Effects" }).click();
  await openEffects();
  const sound = page.getByRole("dialog", { name: "Effects" });
  await sound.locator("summary").filter({ hasText: "Chorus" }).click();
  await sound.getByLabel("Enable chorus").check();
  await sound.getByLabel(/Width:/).fill("12");
  await sound.locator("summary").filter({ hasText: "Delay" }).click();
  await sound.getByLabel("Enable delay").check();
  await sound.getByLabel(/Time:/).fill("480");
  await page.reload();
  await openEffects();
  await sound.locator("summary").filter({ hasText: "Chorus" }).click();
  await sound.locator("summary").filter({ hasText: "Delay" }).click();
  await expect(sound.getByLabel("Enable chorus")).toBeChecked();
  await expect(sound.getByLabel("Enable delay")).toBeChecked();
  await expect(sound.getByLabel(/Width:/)).toHaveValue("12");
  await expect(sound.getByLabel(/Time:/)).toHaveValue("480");
  await expect(sound.locator("[data-performance-filter]")).toHaveCount(0);
  await sound.getByRole("button", { name: "Close Effects" }).click();
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Play loop" }).click();
  const filtersToggle = page.locator(".transport [data-filters-toggle]");
  await filtersToggle.click();
  const filters = page.getByRole("dialog", { name: "Live filters" });
  await expect(filters).toContainText("not bass, metronome or external MIDI");
  await expect(filters).toContainText("including latches");
  await expect(page.locator(".transport [data-action='perform']")).toHaveAttribute("aria-label", "Pause loop");

  const low = filters.locator("[data-performance-filter='lowpass']");
  const high = filters.locator("[data-performance-filter='highpass']");
  const band = filters.locator("[data-performance-filter='bandpass']");
  const notch = filters.locator("[data-performance-filter='notch']");
  await expect(low).not.toHaveAttribute("open");
  await expect(high).not.toHaveAttribute("open");
  await expect(band).not.toHaveAttribute("open");
  await expect(notch).not.toHaveAttribute("open");
  await expect(low.locator("[data-effect-pad]")).toBeHidden();
  await expect(high.locator("[data-effect-pad]")).toBeHidden();
  await low.locator("summary").click();
  const pad = low.getByRole("button", { name: /Hold and slide/ });
  await pad.scrollIntoViewIfNeeded();
  const rect = await pad.boundingBox();
  await page.mouse.move(rect.x + rect.width * 0.2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.8, rect.y + rect.height / 2);
  await expect(low.locator("[data-filter-value]")).not.toHaveText("1095");
  await page.mouse.up();
  const targets = await page.evaluate(() => window.effectTargets);
  expect(targets.slice(-2)).toEqual([1, 0]);

  await pad.focus();
  await page.keyboard.down("Space");
  expect((await page.evaluate(() => window.effectTargets)).slice(-2)).toEqual([0, 1]);
  await page.keyboard.up("Space");
  expect((await page.evaluate(() => window.effectTargets)).slice(-2)).toEqual([1, 0]);

  if (testInfo.project.name === "mobile") {
    await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
    expect((await page.evaluate(() => window.effectTargets)).slice(-2)).toEqual([1, 0]);
    await low.getByLabel(/Latch low-pass filter/).check();
    await pad.scrollIntoViewIfNeeded();
    const touchRect = await pad.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: touchRect.x + 20, y: touchRect.y + 20 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await cdp.detach();
    await expect(low.getByLabel(/Latch low-pass filter/)).not.toBeChecked();
    expect((await page.evaluate(() => window.effectTargets)).slice(-2)).toEqual([1, 0]);
  }

  await low.getByLabel(/Latch low-pass filter/).check();
  await low.getByLabel("Low-pass filter cutoff").fill("25");
  await low.getByLabel("Low-pass filter cutoff").focus();
  await page.keyboard.press("ArrowRight");
  await expect(low.getByLabel("Low-pass filter cutoff")).toHaveValue("26");
  await low.getByLabel("Low-pass resonance").fill("6");
  expect(await page.evaluate(() => window.resonanceTargets.some(([type, value]) => type === "lowpass" && value === 6))).toBe(true);
  await expect(low.getByLabel("Low-pass filter cutoff")).toHaveAttribute("aria-valuetext", /\d+ Hz/);
  await high.locator("summary").click();
  const highPad = high.getByRole("button", { name: /Hold and slide/ });
  await highPad.focus();
  await page.keyboard.down("Enter");
  await expect(high.locator("[data-filter-status]")).toHaveText("· On");
  await expect(filters.locator("[data-filters-active]")).toHaveText("Active: Low-pass, High-pass");
  await expect(filtersToggle).toHaveAttribute("aria-label", "Filters, active: Low-pass, High-pass");
  await page.keyboard.up("Enter");
  await expect(high.locator("[data-filter-status]")).toHaveText("· Off");
  await expect(low.getByLabel(/Latch low-pass filter/)).toBeChecked();
  await high.getByLabel(/Latch high-pass filter/).check();
  await high.getByLabel("High-pass filter cutoff").fill("75");
  await high.getByLabel("High-pass resonance").fill("4");
  expect(await page.evaluate(() => window.resonanceTargets.some(([type, value]) => type === "highpass" && value === 4))).toBe(true);
  await expect(low.getByLabel(/Latch low-pass filter/)).toBeChecked();
  await expect(high.locator("[data-filter-status]")).toHaveText("· On");
  await expect(filters.locator("[data-filters-active]")).toHaveText("Active: Low-pass, High-pass");
  await band.locator("summary").click();
  await band.getByLabel(/Latch band-pass filter/).check();
  await band.getByLabel("Band-pass center frequency").fill("70");
  expect(await page.evaluate(() => window.filterTargets.some(([type, value]) => type === "bandpass" && value > 2000))).toBe(true);
  await notch.locator("summary").click();
  const notchPad = notch.getByRole("button", { name: /Hold and slide/ });
  await notchPad.focus();
  await page.keyboard.down("Space");
  await expect(notch.locator("[data-filter-status]")).toHaveText("· On");
  await page.keyboard.up("Space");
  await expect(notch.locator("[data-filter-status]")).toHaveText("· Off");
  await notch.getByLabel(/Latch notch filter/).check();
  await notch.getByLabel("Notch center frequency").fill("30");
  expect(await page.evaluate(() => window.filterTargets.some(([type, value]) => type === "notch" && value < 500))).toBe(true);
  await expect(band.getByLabel(/Latch band-pass filter/)).toBeChecked();
  expect(await page.evaluate(() => window.filterTargets.some(([type, value]) => type === "highpass" && value > 3000))).toBe(true);
  await high.locator("summary").click();
  await expect(high).not.toHaveAttribute("open");
  await expect(high.locator("[data-filter-status]")).toHaveText("· On");
  await filters.getByRole("button", { name: "Release all filters" }).click();
  await expect(filters.locator("[data-filters-active]")).toHaveText("Active: none");
  for (const section of [low, high, band, notch]) {
    await expect(section.locator("[data-filter-latch]")).not.toBeChecked();
    await expect(section.locator("[data-filter-status]")).toHaveText("· Off");
  }
  await low.getByLabel(/Latch low-pass filter/).check();
  await filters.getByRole("button", { name: "Close live filters" }).click();
  await filtersToggle.click();
  await expect(low).not.toHaveAttribute("open");
  await expect(high).not.toHaveAttribute("open");
  await expect(band).not.toHaveAttribute("open");
  await expect(notch).not.toHaveAttribute("open");
  await expect(low.locator("[data-filter-status]")).toHaveText("· Off");
  await expect(high.locator("[data-filter-status]")).toHaveText("· Off");
  await expect(band.locator("[data-filter-status]")).toHaveText("· Off");
  await expect(notch.locator("[data-filter-status]")).toHaveText("· Off");
  await low.locator("summary").click();
  await low.getByLabel(/Latch low-pass filter/).check();
  await filters.getByRole("button", { name: "Close live filters" }).click();
  await openEffects();
  await expect(filters).toBeHidden();
  await sound.getByRole("button", { name: "Close Effects" }).click();
  await filtersToggle.click();
  await expect(low.locator("[data-filter-status]")).toHaveText("· Off");
  await filters.getByRole("button", { name: "Close live filters" }).click();

  await page.evaluate(() => { window.effectDelays = 0; window.effectDetunes = []; });
  await page.getByRole("button", { name: "Pause loop" }).click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.effectDelays)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.effectDetunes.some((value) => Math.abs(value) > 8))).toBe(true);
});

test("filter cancellation, focus loss and loop-only transport are safe", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loop only view" }).click();
  const toggle = page.locator("[data-focus-key='graph-filters']");
  const play = page.locator("[data-focus-key='graph-play']");
  await play.click();
  await toggle.click();
  const filters = page.getByRole("dialog", { name: "Live filters" });
  const low = filters.locator("[data-performance-filter='lowpass']");
  await expect(filters.getByRole("button", { name: "Close live filters" })).toBeFocused();
  await low.locator("summary").click();
  const latch = low.getByLabel(/Latch low-pass filter/);
  const pad = low.locator("[data-effect-pad]");
  await latch.check();
  const rect = await pad.boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await pad.dispatchEvent("pointercancel", { pointerId: 1, pointerType: "mouse", button: 0 });
  await page.mouse.up();
  await expect(latch).not.toBeChecked();
  await expect(low.locator("[data-filter-status]")).toHaveText("· Off");
  await latch.check();
  await expect(play).toHaveAttribute("aria-label", "Pause playback from Your Loop controls");
  await expect(latch).toBeChecked();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(latch).not.toBeChecked();
  await latch.check();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  await expect(latch).not.toBeChecked();
  await latch.check();
  await page.keyboard.press("Escape");
  await expect(filters).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(low.locator("[data-filter-status]")).toHaveText("· Off");
});

test("adjusting an active filter does not repeat its unchanged live status", async ({ page }) => {
  await page.goto("/");
  await page.locator(".transport [data-filters-toggle]").click();
  const filters = page.getByRole("dialog", { name: "Live filters" });
  const low = filters.locator("[data-performance-filter='lowpass']");
  await low.locator("summary").click();
  await low.getByLabel(/Latch low-pass filter/).check();
  const status = filters.locator("[data-filters-active]");
  await expect(status).toHaveText("Active: Low-pass");
  await status.evaluate((element) => {
    window.__filterStatusChanges = 0;
    new MutationObserver(() => { window.__filterStatusChanges++; }).observe(element, { childList: true, characterData: true, subtree: true });
  });
  await low.getByLabel("Low-pass filter cutoff").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => window.__filterStatusChanges)).toBe(0);
  await low.getByLabel(/Latch low-pass filter/).uncheck();
  await expect(status).toHaveText("Active: none");
  expect(await page.evaluate(() => window.__filterStatusChanges)).toBe(1);
});

test("live filters remain usable at 2x zoom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  await page.locator(".transport [data-filters-toggle]").click();
  const filters = page.getByRole("dialog", { name: "Live filters" });
  await expect(filters).toBeVisible();
  const bounds = await page.evaluate(() => {
    const filter = document.querySelector(".performance-filters").getBoundingClientRect();
    return { filterLeft: filter.left, filterRight: filter.right, filterBottom: filter.bottom, filterTop: filter.top, height: innerHeight, width: innerWidth };
  });
  expect(bounds.filterLeft).toBeGreaterThanOrEqual(0);
  expect(bounds.filterRight).toBeLessThanOrEqual(bounds.width);
  expect(bounds.filterTop).toBeGreaterThanOrEqual(0);
  expect(bounds.filterBottom).toBeLessThanOrEqual(bounds.height);
  await expect(page.locator(".transport")).toHaveAttribute("inert", "");
  const low = filters.locator("[data-performance-filter='lowpass']");
  await low.locator("summary").click();
  await low.getByLabel(/Latch low-pass filter/).check();
  await filters.getByRole("button", { name: "Release all filters" }).click();
  await expect(low.getByLabel(/Latch low-pass filter/)).not.toBeChecked();
  await filters.getByRole("button", { name: "Close live filters" }).click();
  await page.locator(".transport [data-action='perform']").click();
  await expect(page.locator(".transport [data-action='perform']")).toHaveAttribute("aria-label", "Pause loop");
});
