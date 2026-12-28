import { expect, test } from "@playwright/test";

for (const entry of ["sound", "graph-sound"]) {
  test(`Sound state and focus are consistent from ${entry}`, async ({ page }) => {
    await page.goto("/");
    const trigger = page.locator(`[data-focus-key="${entry}"]`);
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Sound" });
    const summary = (name) => dialog.locator(`[data-sound-summary="${name}"]`);
    await expect(dialog.getByRole("heading", { name: "Chord sound & playback" })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Bass", exact: true })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Rhythm & metronome" })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Global chord effects rack" })).toBeVisible();

    await dialog.getByLabel("Global waveform").selectOption("square");
    await dialog.getByLabel("Chord playback").selectOption("arpeggio");
    await expect(summary("chord")).toHaveText("Global: Square · Ascending arpeggio");

    const pattern = dialog.getByLabel("Global bass pattern");
    await pattern.selectOption("stride");
    const bass = dialog.getByRole("button", { name: "Bass on" });
    await bass.click();
    await expect(summary("bass")).toHaveText("Global bass: Off · Pattern: Stride");
    await expect(summary("bassState")).toContainText("silent for all chords");
    await expect(pattern).toHaveValue("stride");
    await dialog.getByRole("button", { name: "Bass off" }).click();
    await expect(pattern).toHaveValue("stride");
    await pattern.selectOption("off");
    await expect(summary("bassState")).toContainText("overrides can still play");
    await pattern.selectOption("stride");

    await dialog.getByLabel("Metronome Sound").selectOption("funk");
    await dialog.getByLabel("Metronome Beats").selectOption("eighth");
    const metronome = dialog.locator("[data-perform-action=toggle-metronome]");
    if (await metronome.getAttribute("aria-pressed") === "false") await metronome.click();
    await metronome.click();
    await expect(summary("rhythm")).toHaveText("Off · Drums: Funk · Eighth notes");
    await expect(summary("rhythmState")).toContainText("silent");
    await metronome.click();
    await expect(dialog.getByLabel("Metronome Sound")).toHaveValue("funk");
    await expect(dialog.getByLabel("Metronome Beats")).toHaveValue("eighth");

    const chorus = dialog.getByLabel("Enable chorus");
    await chorus.check();
    await dialog.getByText("Chorus settings").click();
    const width = dialog.getByLabel(/Width:/);
    await width.focus();
    const scrollBefore = await dialog.locator(".settings-fields").evaluate((element) => element.scrollTop);
    await width.fill("12");
    await expect(width).toBeFocused();
    expect(await dialog.locator(".settings-fields").evaluate((element) => element.scrollTop)).toBe(scrollBefore);
    await expect(summary("chorus")).toHaveText("Width: 12 cents");
    await chorus.uncheck();
    await expect(width).toHaveValue("12");
    await chorus.check();
    await expect(summary("effects")).toContainText("Chorus on");
    await expect(width).toHaveValue("12");

    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog.getByLabel("Global bass pattern")).toHaveValue("stride");
    await expect(dialog.getByLabel("Metronome Sound")).toHaveValue("funk");
    await expect(dialog.getByLabel("Enable chorus")).toBeChecked();
    await expect(summary("chorus")).toHaveText("Width: 12 cents");
  });
}

test("disabled Sound settings persist across entry points and reload", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-focus-key="sound"]').click();
  const dialog = page.getByRole("dialog", { name: "Sound" });
  await dialog.getByLabel("Global bass pattern").selectOption("oom-pah");
  await dialog.getByRole("button", { name: "Bass on" }).click();
  await dialog.getByLabel("Metronome Sound").selectOption("latin");
  await dialog.getByRole("button", { name: "Close Sound" }).click();
  await page.reload();
  await page.locator('[data-focus-key="graph-sound"]').click();
  await expect(dialog.locator("[data-sound-summary=bassState]")).toContainText("silent for all chords");
  await expect(dialog.getByLabel("Global bass pattern")).toHaveValue("oom-pah");
  await expect(dialog.locator("[data-sound-summary=rhythmState]")).toContainText("silent");
  await expect(dialog.getByLabel("Metronome Sound")).toHaveValue("latin");
  await dialog.getByRole("button", { name: "Bass off" }).click();
  await dialog.getByRole("button", { name: "Metronome off" }).click();
  await expect(dialog.getByLabel("Global bass pattern")).toHaveValue("oom-pah");
  await expect(dialog.getByLabel("Metronome Sound")).toHaveValue("latin");
});

test("global sound changes update inheriting chords without replacing chord overrides", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await expect(page.locator(".step-chip")).toHaveCount(2);
  await page.getByRole("button", { name: "Open loop editor" }).click();
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  const details = page.getByRole("dialog", { name: "Chord details" });
  const openAdvanced = async () => {
    const advanced = details.locator("details.advanced-chord");
    if (!(await advanced.evaluate((element) => element.open))) await advanced.locator("summary").click();
  };
  await details.locator("select[data-node-timing-setting='waveform-override']").selectOption("sawtooth");
  await details.locator("select[data-node-timing-setting='effects-override']").selectOption("chorus");
  await openAdvanced();
  await details.getByLabel("Chord Source").selectOption("custom");
  const customNotes = details.getByLabel("Custom Notes");
  await customNotes.fill("C E G Bb");
  await expect(customNotes).toBeFocused();
  await details.getByRole("button", { name: "Close chord details" }).click();

  await page.locator(".step-chip").first().click();
  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name: "Add parallel loop" }).click();
  await page.locator("[data-chord-index]").first().click();
  await expect(page.locator(".progression-group")).toHaveCount(2);
  await expect(page.getByText("Parallel loops play simultaneously. Each row is a separate loop with its own start and step sequence.")).toBeVisible();
  await expect(page.locator(".section-toggle").first()).toContainText(/Loop 2 · step 1 selected/);

  const soundTrigger = page.locator('[data-focus-key="sound"]');
  await soundTrigger.click();
  const sound = page.getByRole("dialog", { name: "Sound" });
  await sound.getByLabel("Global waveform").selectOption("square");
  await sound.getByLabel("Enable chorus").check();
  await sound.getByLabel("Enable delay").check();
  await sound.getByText("Chorus settings").click();
  const chorusWidth = sound.getByLabel(/Width:/);
  await chorusWidth.fill("12");
  await expect(chorusWidth).toBeFocused();
  await expect(sound.locator("[data-sound-summary='chord']")).toContainText("Global: Square");
  await expect(sound.locator("[data-sound-summary='effects']")).toContainText("Chorus on · Delay on");
  await page.keyboard.press("Escape");
  await expect(soundTrigger).toBeFocused();

  await page.getByRole("button", { name: "Edit selected chord" }).click();
  await expect(details.locator("[data-node-timing-waveform-source]")).toHaveText("Inherits global waveform · effective waveform");
  await expect(details.locator("[data-node-timing-effective-waveform]")).toHaveText("square");
  await expect(details.locator("[data-node-timing-effects-source]")).toHaveText("Inherits global rack · effective effects");
  await expect(details.locator("[data-node-timing-effective-effects]")).toHaveText("Global rack · Chorus on · Delay on");
  await details.getByRole("button", { name: "Close chord details" }).click();

  await page.locator(".progression-group").first().locator(".step-chip").nth(1).click();
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  await expect(details.locator("[data-node-timing-waveform-source]")).toHaveText("Chord override · effective waveform");
  await expect(details.locator("[data-node-timing-effective-waveform]")).toHaveText("sawtooth");
  await expect(details.locator("[data-node-timing-effects-source]")).toHaveText("Chord override · replaces global rack · effective effects");
  await expect(details.locator("[data-node-timing-effective-effects]")).toHaveText("Chorus only");
  await openAdvanced();
  await expect(details.getByLabel("Custom Notes")).toHaveValue("C E G Bb");
  await expect(details.getByText(/Loop 1: .* · Loop 2:/)).toBeVisible();
  await details.getByRole("button", { name: "Start this loop here" }).click();
  const headsBeforeReload = await page.evaluate(() => JSON.parse(localStorage.getItem("sonic-saucepan-session-graph-v1")).headIds);
  expect(headsBeforeReload).toHaveLength(2);
  await details.getByRole("button", { name: "Close chord details" }).click();

  await page.reload();
  await page.locator('[data-focus-key="sound"]').click();
  await expect(sound.getByLabel("Global waveform")).toHaveValue("square");
  await expect(sound.getByLabel("Enable chorus")).toBeChecked();
  await expect(sound.getByLabel("Enable delay")).toBeChecked();
  await expect(sound.getByLabel(/Width:/)).toHaveValue("12");
  await sound.getByRole("button", { name: "Close Sound" }).click();
  await page.getByRole("button", { name: "Open loop editor" }).click();
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  await expect(details.locator("[data-node-timing-effective-waveform]")).toHaveText("sawtooth");
  await expect(details.locator("[data-node-timing-effective-effects]")).toHaveText("Chorus only");
  await openAdvanced();
  await expect(details.getByLabel("Custom Notes")).toHaveValue("C E G Bb");
  expect(await page.locator(".progression-group").count()).toBe(2);
});

for (const zoom of [1, 2]) {
  test(`Sound keeps close and keyboard focus accessible at ${zoom}x zoom`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto("/");
    if (zoom !== 1) await page.evaluate((value) => { document.documentElement.style.zoom = String(value); }, zoom);
    const trigger = page.locator('[data-focus-key="sound"]');
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Sound" });
    const close = dialog.getByRole("button", { name: "Close Sound" });
    const scroller = dialog.locator(".settings-fields");
    await expect(close).toBeFocused();
    const disclosures = dialog.locator(".effect-card summary");
    for (let index = 0; index < await disclosures.count(); index++) await disclosures.nth(index).click();
    expect(await scroller.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    const lastControl = dialog.getByLabel(/Mix:/);
    await lastControl.focus();
    const focusedBounds = await lastControl.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const viewport = element.closest(".settings-fields").getBoundingClientRect();
      return { top: rect.top - viewport.top, bottom: rect.bottom - viewport.bottom };
    });
    expect(focusedBounds.top).toBeGreaterThanOrEqual(0);
    expect(focusedBounds.bottom).toBeLessThanOrEqual(0);
    for (let index = 0; index < await disclosures.count(); index++) await disclosures.nth(index).click();
    await close.focus();
    await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const bounds = await dialog.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const closeRect = element.querySelector(".settings-close").getBoundingClientRect();
      const scroll = element.querySelector(".settings-fields");
      return { left: rect.left, right: rect.right, closeTop: closeRect.top, closeBottom: closeRect.bottom,
        top: rect.top, bottom: rect.bottom, overflow: scroll.scrollWidth - scroll.clientWidth };
    });
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(390);
    expect(bounds.closeTop).toBeGreaterThanOrEqual(bounds.top);
    expect(bounds.closeBottom).toBeLessThanOrEqual(bounds.bottom);
    expect(bounds.overflow).toBeLessThanOrEqual(1);
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.locator("summary").last()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await close.click();
    await expect(trigger).toBeFocused();
  });
}
