import { expect, test } from "@playwright/test";

test("sound panels align and shortcuts use the same order in both toolbars", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(page.locator("[data-focus-key='sound']")).toBeVisible();
  const keys = ["voicing", "filters", "effects", "equalizer", "sound"];
  for (const [selector, prefix] of [[".transport", ""], [".canvas-tools", "graph-"]]) {
    const order = await page.locator(`${selector} [data-focus-key]`).evaluateAll((buttons, expected) =>
      buttons.map((button) => button.dataset.focusKey).filter((key) => expected.includes(key)), keys.map((key) => prefix + key));
    expect(order).toEqual(keys.map((key) => prefix + key));
  }
  await page.locator("[data-focus-key='sound']").click();
  const sections = page.getByRole("dialog", { name: "Sound" }).locator(".sound-section");
  const heights = await sections.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
  expect(heights).toHaveLength(3);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  await page.getByRole("dialog", { name: "Sound" }).getByRole("button", { name: "Close Sound" }).click();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await page.getByLabel("Show help and hints").check();
  await page.getByRole("dialog", { name: "App menu" }).getByRole("button", { name: "Close app menu" }).click();
  await page.locator("[data-focus-key='sound']").click();
  const expandedHeights = await sections.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
  expect(Math.max(...expandedHeights) - Math.min(...expandedHeights)).toBeLessThanOrEqual(1);
});

test("loop-only play button highlights playback and clears when paused", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  const view = page.locator("[data-focus-key='full-view']");
  if (await view.getAttribute("aria-label") === "Full view") await view.click();
  await page.getByRole("button", { name: "Loop only view" }).click();
  const play = page.locator("[data-focus-key='graph-play']");
  await expect(play).not.toHaveClass(/playing/);
  await play.click();
  await expect(play).toHaveClass(/playing/);
  await expect(play).toHaveAttribute("aria-label", "Pause playback from Your Loop controls");
  await play.click();
  await expect(play).not.toHaveClass(/playing/);
  await expect(play).toHaveAttribute("aria-label", "Start loop from Your Loop controls");
});

test("optional panel help defaults off and persists without hiding controls", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-focus-key='sound']").click();
  const sound = page.getByRole("dialog", { name: "Sound" });
  const hint = sound.getByText("Changes are live. Sounding and already scheduled notes do not change.");
  await expect(hint).toBeHidden();
  await expect(sound.getByLabel("Global waveform")).toBeVisible();
  await expect(sound.getByLabel("Metronome Beats")).toBeVisible();
  if (test.info().project.name === "mobile") {
    await expect(sound.getByLabel("Metronome Beats")).toBeInViewport();
    expect(await sound.locator(".settings-fields").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  }
  await sound.getByRole("button", { name: "Close Sound" }).click();

  await page.getByRole("button", { name: "Open app menu" }).click();
  const menu = page.getByRole("dialog", { name: "App menu" });
  const toggle = menu.getByLabel("Show help and hints");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(menu.getByText(/previews it even while a loop is playing/)).toBeVisible();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  await page.reload();
  await page.locator("[data-focus-key='sound']").click();
  await expect(hint).toBeVisible();
  await sound.getByRole("button", { name: "Close Sound" }).click();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await menu.getByRole("button", { name: "Close app menu" }).click();
  await page.locator("[data-focus-key='sound']").click();
  await expect(hint).toBeHidden();
});

test("sound controls fit without desktop scrolling and toolbar shortcuts fit a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.locator("[data-focus-key='sound']").click();
  const sound = page.getByRole("dialog", { name: "Sound" });
  const overflow = await sound.locator(".settings-fields").evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(overflow).toBeLessThanOrEqual(1);
  await sound.getByRole("button", { name: "Close Sound" }).click();
  await page.setViewportSize({ width: 320, height: 700 });
  const transport = page.locator(".transport");
  expect(await transport.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  for (const name of ["Voicing", "Filters", "Sound", "Effects", "Equalizer"]) {
    await expect(transport.getByRole("button", { name: new RegExp(`^${name}`) })).toBeInViewport();
  }
});

test("graph shortcuts open voicing, filters and sound in every layout", async ({ page }) => {
  await page.goto("/");
  for (const layout of ["graph", "editor", "loop-only"]) {
    if (layout === "editor") await page.keyboard.press("Escape");
    if (layout === "loop-only") {
      await page.getByRole("button", { name: "Full view", exact: true }).click();
      await page.getByRole("button", { name: "Loop only view" }).click();
    }
    const toolbar = page.getByRole("group", { name: "Graph view controls" });
    const voicing = toolbar.getByRole("button", { name: "Voicing" });
    await expect(voicing).toHaveAttribute("title", "Voicing");
    await voicing.click();
    const voicingDialog = page.getByRole("dialog", { name: "Voicing" });
    await expect(voicingDialog).toBeVisible();
    await voicingDialog.getByRole("button", { name: "Close voicing" }).click();
    await expect(voicing).toBeFocused();

    const filters = toolbar.getByRole("button", { name: /^Filters/ });
    await expect(filters).toHaveAttribute("title", "Filters");
    await filters.click();
    const filtersDialog = page.getByRole("dialog", { name: "Live filters" });
    await expect(filtersDialog).toBeVisible();
    await filtersDialog.getByRole("button", { name: "Close live filters" }).click();
    await expect(filters).toBeFocused();

    const soundDialog = page.getByRole("dialog", { name: "Sound" });
    const sound = toolbar.getByRole("button", { name: "Sound" });
    await expect(sound).toHaveAttribute("title", "Sound");
    await sound.click();
    await expect(soundDialog).toBeVisible();
    await expect(soundDialog.getByLabel("Global waveform")).toBeInViewport();
    await soundDialog.getByRole("button", { name: "Close Sound" }).click();
    await expect(sound).toBeFocused();
  }
});

test("graph filters shortcut restores focus and history", async ({ page }) => {
  await page.goto("/?previous=1");
  await page.goto("/");
  const trigger = page.locator("[data-focus-key='graph-filters']");
  await trigger.click();
  const filters = page.getByRole("dialog", { name: "Live filters" });
  await expect(filters).toBeVisible();
  await page.goBack();
  await expect(filters).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.goForward();
  await expect(filters).toBeVisible();
  await expect(filters.getByRole("button", { name: "Close live filters" })).toBeFocused();
});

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
    await expect(dialog.getByRole("heading", { name: "Global chord effects rack" })).toHaveCount(0);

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

    await dialog.getByRole("button", { name: "Close Sound" }).click();
    const effectsTrigger = page.locator(`[data-focus-key="${entry === "sound" ? "effects" : "graph-effects"}"]`);
    await effectsTrigger.click();
    const effects = page.getByRole("dialog", { name: "Effects" });
    const effectsSummary = (name) => effects.locator(`[data-sound-summary="${name}"]`);
    const chorus = effects.getByLabel("Enable chorus");
    await chorus.check();
    await effects.getByText("Chorus settings").click();
    const width = effects.getByLabel(/Width:/);
    await width.focus();
    const scrollBefore = await effects.evaluate((element) => element.scrollTop);
    await width.fill("12");
    await expect(width).toBeFocused();
    expect(await effects.evaluate((element) => element.scrollTop)).toBe(scrollBefore);
    await expect(effectsSummary("chorus")).toHaveText("Width: 12 cents");
    await chorus.uncheck();
    await expect(width).toHaveValue("12");
    await chorus.check();
    await expect(effectsSummary("effects")).toContainText("Chorus on");
    await expect(width).toHaveValue("12");

    await page.keyboard.press("Escape");
    await expect(effectsTrigger).toBeFocused();
    await trigger.click();
    await expect(dialog.getByLabel("Global bass pattern")).toHaveValue("stride");
    await expect(dialog.getByLabel("Metronome Sound")).toHaveValue("funk");
    await dialog.getByRole("button", { name: "Close Sound" }).click();
    await effectsTrigger.click();
    await expect(effects.getByLabel("Enable chorus")).toBeChecked();
    await expect(effectsSummary("chorus")).toHaveText("Width: 12 cents");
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
  await page.keyboard.press("Escape");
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
  await expect(sound.locator("[data-sound-summary='chord']")).toContainText("Global: Square");
  await sound.getByRole("button", { name: "Close Sound" }).click();
  const effectsTrigger = page.locator('[data-focus-key="effects"]');
  await effectsTrigger.click();
  const effects = page.getByRole("dialog", { name: "Effects" });
  await effects.getByLabel("Enable chorus").check();
  await effects.getByLabel("Enable delay").check();
  await effects.getByText("Chorus settings").click();
  const chorusWidth = effects.getByLabel(/Width:/);
  await chorusWidth.fill("12");
  await expect(chorusWidth).toBeFocused();
  await expect(effects.locator("[data-sound-summary='effects']")).toContainText("Chorus on · Delay on");
  await page.keyboard.press("Escape");
  await expect(effectsTrigger).toBeFocused();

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
  await sound.getByRole("button", { name: "Close Sound" }).click();
  await effectsTrigger.click();
  await expect(effects.getByLabel("Enable chorus")).toBeChecked();
  await expect(effects.getByLabel("Enable delay")).toBeChecked();
  await effects.getByText("Chorus settings").click();
  await expect(effects.getByLabel(/Width:/)).toHaveValue("12");
  await effects.getByRole("button", { name: "Close Effects" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  await expect(details.locator("[data-node-timing-effective-waveform]")).toHaveText("sawtooth");
  await expect(details.locator("[data-node-timing-effective-effects]")).toHaveText("Chorus only");
  await openAdvanced();
  await expect(details.getByLabel("Custom Notes")).toHaveValue("C E G Bb");
  expect(await page.locator(".progression-group").count()).toBe(2);
});

for (const zoom of [1, 2]) {
  test(`Sound keeps close and keyboard focus accessible at ${zoom}x zoom`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto("/");
    if (zoom !== 1) await page.evaluate((value) => { document.documentElement.style.zoom = String(value); }, zoom);
    const trigger = page.locator('[data-focus-key="sound"]');
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Sound" });
    const close = dialog.getByRole("button", { name: "Close Sound" });
    const scroller = dialog.locator(".settings-fields");
    await expect(close).toBeFocused();
    expect(await scroller.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    const lastControl = dialog.getByLabel("Metronome Beats");
    await lastControl.focus();
    const focusedBounds = await lastControl.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const viewport = element.closest(".settings-fields").getBoundingClientRect();
      return { top: rect.top - viewport.top, bottom: rect.bottom - viewport.bottom };
    });
    expect(focusedBounds.top).toBeGreaterThanOrEqual(0);
    expect(focusedBounds.bottom).toBeLessThanOrEqual(0);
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
    await expect(lastControl).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await close.click();
    await expect(trigger).toBeFocused();
  });
}
