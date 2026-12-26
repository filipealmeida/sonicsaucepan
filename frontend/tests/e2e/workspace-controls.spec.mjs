import { expect, test } from "@playwright/test";

const graph = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("sonic-saucepan-session-graph-v1")));
const keyButton = (page) => page.getByRole("button", { name: /Change key and tempo/ });
const popover = (page) => page.getByRole("dialog", { name: "Key and tempo" });

test("selecting a node adds an outer ring without changing its inner circle", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const arc = CanvasRenderingContext2D.prototype.arc;
    const fill = CanvasRenderingContext2D.prototype.fill;
    const stroke = CanvasRenderingContext2D.prototype.stroke;
    const fillRect = CanvasRenderingContext2D.prototype.fillRect;
    let currentArc;
    window.__nodeCircles = [];
    CanvasRenderingContext2D.prototype.arc = function (x, y, radius, ...rest) {
      currentArc = { x, y, radius };
      return arc.call(this, x, y, radius, ...rest);
    };
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      if (this.canvas.classList.contains("webgl-stage")) window.__nodeCircles = [];
      return fillRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (this.canvas.classList.contains("webgl-stage") && this.fillStyle === "#1c303f") {
        window.__nodeCircles.push({ kind: "body", ...currentArc });
      }
      return fill.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.stroke = function (...args) {
      if (this.canvas.classList.contains("webgl-stage") && ["#9bd6ff", "#a8c4d2"].includes(this.strokeStyle)) {
        window.__nodeCircles.push({ kind: this.strokeStyle === "#9bd6ff" ? "ring" : "outline", width: this.lineWidth, ...currentArc });
      }
      return stroke.apply(this, args);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.locator(".graph-keyboard summary").click();
  const nodes = page.locator("[data-graph-node]");

  for (const node of [nodes.first(), nodes.last()]) {
    await node.click();
    await expect(node).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => page.evaluate(() => {
      const bodies = window.__nodeCircles.filter((circle) => circle.kind === "body");
      const outlines = window.__nodeCircles.filter((circle) => circle.kind === "outline");
      const rings = window.__nodeCircles.filter((circle) => circle.kind === "ring");
      if (bodies.length !== 2 || bodies[0].radius !== bodies[1].radius) return false;
      if (!bodies.every((body) => outlines.some((outline) =>
        outline.x === body.x && outline.y === body.y && outline.radius === body.radius && outline.width === 2))) return false;
      return bodies.filter((body) => rings.some((ring) =>
        ring.x === body.x && ring.y === body.y && ring.radius === body.radius + 5)).length === 1;
    })).toBe(true);
  }
});

test("view control cycles through full, loop-only, and editor layouts", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  const header = page.locator(".app-header");
  const footer = page.locator(".transport");
  const editor = page.getByRole("region", { name: "Loop editor" });
  const canvas = page.locator(".webgl-stage");
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(editor).toBeHidden();
  const fullHeight = (await canvas.boundingBox()).height;

  await page.getByRole("button", { name: "Loop only view" }).click();
  await expect(header).toBeHidden();
  await expect(footer).toBeHidden();
  await expect(editor).toBeHidden();
  await expect(canvas).toBeVisible();
  expect((await canvas.boundingBox()).height).toBeGreaterThan(fullHeight);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.getByRole("button", { name: "Pause loop" }).click();

  await page.getByRole("button", { name: "Exit full view" }).click();
  await expect(header).toBeVisible();
  await expect(footer).toBeVisible();
  await expect(editor).toBeVisible();
  await page.getByRole("button", { name: "Full view", exact: true }).click();
  await expect(editor).toBeHidden();
  await page.getByRole("button", { name: "Loop only view" }).click();
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await expect(header).toBeVisible();
});

test("loop-only view keeps playback errors visible", async ({ page }) => {
  await page.addInitScript(() => {
    window.AudioContext = undefined;
    window.webkitAudioContext = undefined;
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Loop only view" }).click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(page.locator("[data-platform-status]")).toBeVisible();
  await expect(page.locator("[data-platform-status]")).toContainText("Audio unavailable");
});

test("MIDI button opens usable controls and restores focus", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({ outputs: new Map([["keys", { id: "keys", name: "Test keys", send() {} }]]), onstatechange: null }),
    });
  });
  await page.goto("/");
  const trigger = page.locator(".midi-button");
  await trigger.click();
  const midi = page.getByRole("dialog", { name: "MIDI", exact: true });
  await expect(midi).toBeVisible();
  await midi.getByLabel("MIDI", { exact: true }).check();
  await expect(midi.getByLabel("MIDI Port")).toHaveValue("keys");
  await midi.getByLabel("Progression MIDI Channel").selectOption("3");
  await midi.getByLabel("Bass MIDI Channel").selectOption("4");
  await expect(midi.getByLabel("Progression MIDI Channel")).toHaveValue("3");
  await expect(midi.getByLabel("Bass MIDI Channel")).toHaveValue("4");
  await midi.getByRole("button", { name: "Close settings" }).click();
  await expect(trigger).toBeFocused();
});

test("key and tempo stay usable across updates, undo, and dismissal", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await keyButton(page).click();
  await expect(popover(page)).toBeVisible();
  const colors = await popover(page).evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    text: getComputedStyle(element).color,
  }));
  expect(colors.background).toBe("rgb(21, 34, 49)");
  expect(colors.text).toBe("rgb(245, 247, 245)");
  await popover(page).getByLabel("Central tone", { exact: true }).focus();
  await popover(page).getByLabel("Central tone", { exact: true }).selectOption("Bb");
  await expect(keyButton(page)).toContainText("Bb");
  await expect(popover(page).getByLabel("Central tone", { exact: true })).toBeFocused();
  const bpm = popover(page).getByLabel("Tempo in BPM");
  await bpm.fill("140");
  await expect(bpm).toBeFocused();
  await expect(keyButton(page)).toContainText("140 BPM");
  await popover(page).getByText("Rhythm / timing").click();
  const dropdowns = await page.evaluate(() => {
    const reference = getComputedStyle(document.querySelector(".settings-field select"));
    return [...document.querySelectorAll(".tone-popover select")].map((select) => {
      const style = getComputedStyle(select);
      return {
        consistentArrow: style.backgroundImage === reference.backgroundImage
          && style.backgroundPosition === reference.backgroundPosition,
        appearance: style.appearance,
        leftPadding: parseFloat(style.paddingLeft),
        rightPadding: parseFloat(style.paddingRight),
      };
    });
  });
  expect(dropdowns).toHaveLength(3);
  expect(dropdowns.every((dropdown) => dropdown.consistentArrow && dropdown.appearance === "none" && dropdown.rightPadding >= 25)).toBe(true);
  expect(dropdowns[0].leftPadding).toBe(dropdowns[0].rightPadding);
  await popover(page).getByLabel("Time signature").focus();
  await popover(page).getByLabel("Time signature").selectOption("3/4");
  await expect(popover(page).getByLabel("Time signature")).toBeVisible();
  await expect(popover(page).getByLabel("Time signature")).toBeFocused();
  const headingsAligned = await popover(page).locator(".rhythm-control-heading").evaluateAll((headings) => headings.every((heading) => {
    const [label, value] = heading.children;
    return label.getBoundingClientRect().right <= value.getBoundingClientRect().left;
  }));
  expect(headingsAligned).toBe(true);
  const bounds = await popover(page).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize().height);
  if (page.viewportSize().width > 700) {
    const graphBounds = await page.locator(".graph-panel").boundingBox();
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(graphBounds.y + graphBounds.height);
  }
  await popover(page).getByRole("slider", { name: "Layer width slider" }).scrollIntoViewIfNeeded();
  await expect(popover(page).getByRole("slider", { name: "Layer width slider" })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);
  await expect(keyButton(page)).toBeFocused();
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(keyButton(page)).toContainText("96 BPM");
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(keyButton(page)).toContainText("C");
  await expect.poll(async () => Object.keys((await graph(page)).nodes).length).toBe(2);
  await page.getByRole("button", { name: "Redo graph edit" }).click();
  await expect(keyButton(page)).toContainText("Bb");
  await keyButton(page).click();
  await page.getByRole("button", { name: "Fit loop" }).click();
  await expect(popover(page)).toHaveCount(0);
});

test("tempo and rhythm sliders stay synchronized during a drag and support precise entry", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await keyButton(page).click();
  const tone = popover(page).getByLabel("Central tone", { exact: true });
  await popover(page).getByRole("button", { name: "Next central tone" }).click();
  await expect(tone).toHaveValue("C#");
  await popover(page).getByRole("button", { name: "Previous central tone" }).click();
  await expect(tone).toHaveValue("C");

  const slider = popover(page).getByRole("slider", { name: "Tempo slider" });
  const box = await slider.boundingBox();
  await slider.evaluate((element) => { window.__draggedSlider = element; });
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 4 });
  const middle = Number(await slider.inputValue());
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 4 });
  const final = Number(await slider.inputValue());
  expect(final).toBeGreaterThan(middle);
  expect(await page.evaluate(() => window.__draggedSlider.isConnected)).toBe(true);
  await expect(popover(page).getByLabel("Tempo in BPM")).toHaveValue(String(final));
  await expect(keyButton(page)).toContainText(`${final} BPM`);
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.mouse.up();
  await popover(page).getByText("Rhythm / timing").click();
  const swingSlider = popover(page).getByRole("slider", { name: "Swing slider" });
  await swingSlider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(popover(page).getByLabel("Swing", { exact: true })).toHaveValue("1");
  await popover(page).getByLabel("Swing", { exact: true }).fill("37");
  await expect(swingSlider).toHaveValue("37");
  await popover(page).getByRole("button", { name: "Close key and tempo" }).click();
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect(keyButton(page)).toContainText("96 BPM");
});

test("tempo slider tracks a touch drag", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Touch interaction is covered by the mobile project");
  await page.goto("/");
  await keyButton(page).click();
  const slider = popover(page).getByRole("slider", { name: "Tempo slider" });
  const box = await slider.boundingBox();
  const touch = await page.context().newCDPSession(page);
  const point = (fraction) => ({ x: box.x + box.width * fraction, y: box.y + box.height / 2 });
  await slider.evaluate((element) => { window.__touchSlider = element; });
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0.3)] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(0.5)] });
  const middle = Number(await slider.inputValue());
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(0.8)] });
  const final = Number(await slider.inputValue());
  expect(final).toBeGreaterThan(middle);
  expect(await page.evaluate(() => window.__touchSlider.isConnected)).toBe(true);
  await expect(popover(page).getByLabel("Tempo in BPM")).toHaveValue(String(final));
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(keyButton(page)).toContainText(`${final} BPM`);
});

test("empty workspace keeps add controls visible and disabled in Play chords mode", async ({ page }) => {
  await page.goto("/");
  const emptyAdd = page.locator(".canvas-empty-add");
  const toolbarAdd = page.locator("[data-focus-key=graph-add]");
  await page.locator("[data-action=loop-mode]").click();
  await expect(emptyAdd).toBeVisible();
  await expect(emptyAdd).toBeDisabled();
  await expect(toolbarAdd).toBeVisible();
  await expect(toolbarAdd).toBeDisabled();
  await page.locator("[data-action=loop-mode]").click();
  await expect(emptyAdd).toBeEnabled();
  await expect(toolbarAdd).toBeEnabled();
});

test("transposition history preserves custom chords and mixed parallel loops during playback", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit selected chord" }).click();
  const details = page.getByRole("dialog", { name: "Chord details" });
  await details.getByText("Advanced · custom notes & loop start").click();
  await details.getByLabel("Chord Source").selectOption("custom");
  await details.getByLabel("Custom Notes").fill("C E G Bb");
  await details.getByRole("button", { name: "Close chord details" }).click();
  await page.getByRole("button", { name: "Open app menu" }).click();
  await page.getByRole("dialog", { name: "App menu" }).getByLabel("Chord style").selectOption("jazz");
  await page.getByRole("dialog", { name: "App menu" }).getByRole("button", { name: "Close app menu" }).click();
  await page.locator(".loop-actions summary").click();
  await page.getByRole("button", { name: "Add parallel loop" }).click();
  await page.locator("[data-chord-index]").first().click();
  const before = await graph(page);
  expect(before.headIds).toHaveLength(2);
  expect(Object.values(before.nodes).some((node) => node.customChordEnabled)).toBe(true);
  await page.getByRole("button", { name: "Play loop" }).click();
  await keyButton(page).click();
  await popover(page).getByLabel("Central tone", { exact: true }).selectOption("Bb");
  const transposed = await graph(page);
  expect(transposed).not.toEqual(before);
  await popover(page).getByRole("button", { name: "Close key and tempo" }).click();
  await page.getByRole("button", { name: "Undo graph edit" }).click();
  await expect.poll(() => graph(page)).toEqual(before);
  await expect(keyButton(page)).toContainText("C");
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.getByRole("button", { name: "Redo graph edit" }).click();
  await expect.poll(() => graph(page)).toEqual(transposed);
  await expect(keyButton(page)).toContainText("Bb");
});

test("icon-only mode pauses playback and blocks graph editing paths", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  const before = await graph(page);
  const toolbar = page.getByRole("group", { name: "Graph view controls" });
  const controls = await toolbar.locator("button").evaluateAll((buttons) => buttons.map((button) => button.dataset.focusKey));
  const addPosition = await toolbar.locator("[data-focus-key=graph-add]").boundingBox();
  const removePosition = await toolbar.locator("[data-focus-key=graph-remove]").boundingBox();
  await page.getByRole("button", { name: "Play loop" }).click();
  const mode = page.locator("[data-action=loop-mode]");
  await expect(mode).toHaveText("");
  await expect(mode.locator("svg")).toBeVisible();
  await mode.click();
  await expect(mode).toHaveAttribute("aria-label", "Play chords mode, loop off");
  await expect(page.getByRole("button", { name: /Loop playback unavailable/ })).toBeDisabled();
  expect(await toolbar.locator("button").evaluateAll((buttons) => buttons.map((button) => button.dataset.focusKey))).toEqual(controls);
  await expect(toolbar.locator("[data-focus-key=graph-add]")).toBeDisabled();
  await expect(toolbar.locator("[data-focus-key=graph-remove]")).toBeDisabled();
  expect(await toolbar.locator("[data-focus-key=graph-add]").boundingBox()).toEqual(addPosition);
  expect(await toolbar.locator("[data-focus-key=graph-remove]").boundingBox()).toEqual(removePosition);
  await page.locator(".graph-keyboard summary").click();
  const nodes = page.locator("[data-graph-node]");
  await nodes.first().click();
  await expect(page.locator(".audition-hint")).toContainText("Notes: C – E – G");
  await expect.poll(() => graph(page)).toEqual(before);
  await expect(page.locator("[data-graph-picker]")).toBeVisible();
  await expect(page.locator("[data-graph-picker]")).toBeDisabled();
  await nodes.first().focus();
  await page.keyboard.press("c");
  await page.keyboard.press("Delete");
  await page.keyboard.press("o");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Space");
  await expect.poll(() => graph(page)).toEqual(before);
  await expect(page.getByRole("button", { name: /Loop playback unavailable/ })).toBeDisabled();
  await mode.click();
  await expect(page.getByRole("button", { name: "Play loop" })).toBeEnabled();
  await expect(toolbar.locator("[data-focus-key=graph-add]")).toBeEnabled();
  await expect(toolbar.locator("[data-focus-key=graph-remove]")).toBeEnabled();
  await expect.poll(() => graph(page)).toEqual(before);
});

test("playing a node selects it and shows its notes in the graph and chord notes panel", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    window.__auditionStarts = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__auditionStarts++;
      return start.apply(this, args);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  const before = await page.evaluate(() => {
    const graphKey = "sonic-saucepan-session-graph-v1";
    const viewKey = "sonic-saucepan-interaction-v1";
    const graph = JSON.parse(localStorage.getItem(graphKey));
    const ids = Object.keys(graph.nodes).map(Number).sort((a, b) => a - b);
    Object.assign(graph.nodes[ids[0]], { customChordEnabled: true, customChordRawInput: "C E G" });
    Object.assign(graph.nodes[ids[1]], { customChordEnabled: true, customChordRawInput: "D F# A", muted: true });
    const view = JSON.parse(localStorage.getItem(viewKey));
    Object.assign(view, { sceneZoom: 1, scenePan: { x: 0, y: 0 }, nodeOffsets: { [ids[0]]: { x: -90, y: 0 }, [ids[1]]: { x: 90, y: 0 } } });
    localStorage.setItem(graphKey, JSON.stringify(graph));
    localStorage.setItem(viewKey, JSON.stringify(view));
    return graph;
  });
  await page.reload();
  await page.locator("[data-action=loop-mode]").click();
  const canvas = page.locator(".webgl-stage");
  const box = await canvas.boundingBox();
  const point = { x: box.x + box.width / 2 - 70, y: box.y + box.height / 2 - 25 };
  if (testInfo.project.name === "mobile") await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await expect(page.locator(".audition-hint")).toContainText("Notes: C – E – G");
  const hint = await page.locator(".audition-hint").boundingBox();
  const keyboard = await page.locator(".graph-keyboard summary").boundingBox();
  expect(hint.x + hint.width).toBeLessThanOrEqual(keyboard.x);
  await expect.poll(() => page.evaluate(() => window.__auditionStarts)).toBeGreaterThan(0);
  await page.locator(".graph-keyboard summary").click();
  const nodes = page.locator("[data-graph-node]");
  await expect(nodes.first()).toHaveAttribute("aria-pressed", "true");
  await expect(nodes.last()).toHaveAttribute("aria-pressed", "false");
  const starts = await page.evaluate(() => window.__auditionStarts);
  await nodes.first().focus();
  await page.keyboard.press("]");
  await expect(nodes.last()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".audition-hint")).toContainText("Notes: D – F# – A");
  await expect(page.locator(".audition-hint")).toContainText("muted");
  expect(await page.evaluate(() => window.__auditionStarts)).toBe(starts);
  await nodes.first().click();
  await page.locator(".graph-keyboard summary").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-chord-notes-summary]")).toContainText("C – E – G");
  await page.getByRole("button", { name: /CHORD NOTES/ }).click();
  await expect(page.locator("[data-chord-notes-body]")).toContainText("C");
  await expect(page.locator("[data-chord-notes-body]")).toContainText("E");
  await expect(page.locator("[data-chord-notes-body]")).toContainText("G");
  await page.locator(".graph-keyboard summary").click();
  await nodes.last().click();
  await expect(page.locator("[data-chord-notes-summary]")).toContainText("D – F# – A");
  await expect(page.locator("[data-chord-notes-body] .chord-note-list")).toHaveText("D – F# – A");
  await nodes.first().click();
  await page.locator(".graph-keyboard summary").click();
  await page.locator("[data-action=loop-mode]").click();
  await expect(page.locator(".step-chip.selected")).toContainText("D F# A");
  expect(await graph(page)).toEqual(before);
});

test("the progression editor can remove a chord during audition and restore the prior selection", async ({ page }) => {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  const priorSelection = (await graph(page)).selectedNodeId;
  await page.locator("[data-action=loop-mode]").click();
  await page.keyboard.press("Escape");
  await page.locator(".step-chip").first().click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator(".step-chip")).toHaveCount(1);
  await page.locator("[data-action=loop-mode]").click();
  expect((await graph(page)).selectedNodeId).toBe(priorSelection);
  await expect(page.getByRole("button", { name: "Play loop" })).toBeEnabled();
});

test("audition sends custom MIDI notes and reports muted or unavailable chords", async ({ page }) => {
  await page.addInitScript(() => {
    window.__midiMessages = [];
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({ outputs: new Map([["keys", {
        id: "keys", name: "Test keys", send: (data) => window.__midiMessages.push([...data]),
      }]]), onstatechange: null }),
    });
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const state = JSON.parse(localStorage.getItem(key));
    Object.assign(state.nodes[state.selectedNodeId], {
      customChordEnabled: true, customChordRawInput: "60 64 67", customChordTransposeWithCentralTone: false,
    });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator(".midi-button").click();
  await page.getByRole("dialog", { name: "MIDI", exact: true }).getByLabel("MIDI", { exact: true }).check();
  await page.getByRole("dialog", { name: "MIDI", exact: true }).getByRole("button", { name: "Close settings" }).click();
  await page.locator("[data-action=loop-mode]").click();
  await page.locator(".graph-keyboard summary").click();
  await page.locator("[data-graph-node]").first().click();
  await expect.poll(() => page.evaluate(() => window.__midiMessages.filter((message) => message[0] === 144).map((message) => message[1]))).toEqual([60, 64, 67]);
  await expect(page.locator(".canvas-hint")).toContainText("Playing");

  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const state = JSON.parse(localStorage.getItem(key));
    state.nodes[state.selectedNodeId].muted = true;
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator("[data-action=loop-mode]").click();
  await page.locator(".graph-keyboard summary").click();
  await page.locator("[data-graph-node]").first().click();
  await expect(page.locator(".canvas-hint")).toContainText("muted");

  await page.evaluate(() => {
    const key = "sonic-saucepan-session-graph-v1";
    const state = JSON.parse(localStorage.getItem(key));
    Object.assign(state.nodes[state.selectedNodeId], { muted: false, customChordRawInput: "invalid" });
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator("[data-action=loop-mode]").click();
  await page.locator(".graph-keyboard summary").click();
  await page.locator("[data-graph-node]").first().click();
  await expect(page.locator(".canvas-hint")).toContainText("unavailable or unplayable");
  await expect(page.locator(".audition-hint")).toContainText("Notes: unavailable");
});
