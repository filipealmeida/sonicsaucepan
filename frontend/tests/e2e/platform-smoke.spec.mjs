import { expect, test } from "@playwright/test";

async function addChord(page) {
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
}

async function enableMidi(page) {
  await page.locator(".midi-button").click();
  await page.locator("[data-setting=midi-enabled]").click();
}

const status = (page) => page.locator("[data-platform-status]");

test("SIMULATION: missing Web Audio is actionable in full view", async ({ page }) => {
  await page.addInitScript(() => {
    window.AudioContext = undefined;
    window.webkitAudioContext = undefined;
  });
  await addChord(page);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(status(page)).toBeVisible();
  await expect(status(page)).toContainText("Audio unavailable");
  await expect(status(page)).toContainText("tap Play to retry");
  await expect(page.getByRole("button", { name: "Play loop" })).toBeVisible();
});

test("SIMULATION: audio activation rejection pauses playback and reports recovery", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(AudioContext.prototype, "state", { get: () => "suspended" });
    AudioContext.prototype.resume = () => Promise.reject(new DOMException("Activation denied", "NotAllowedError"));
  });
  await addChord(page);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(status(page)).toContainText("Activation denied");
  await expect(page.getByRole("button", { name: "Play loop" })).toBeVisible();
});

test("SIMULATION: suspending AudioContext pauses with visible recovery status", async ({ page }) => {
  await page.addInitScript(() => {
    const Audio = window.AudioContext;
    window.AudioContext = class extends Audio {
      constructor(...args) {
        super(...args);
        window.__audio = this;
      }
    };
  });
  await addChord(page);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await page.evaluate(() => window.__audio.suspend());
  await expect(status(page)).toContainText("Audio context suspended");
  await expect(page.getByRole("button", { name: "Play loop" })).toBeVisible();
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
  await expect(status(page)).toBeHidden();
});

for (const mode of ["unsupported", "denied", "empty"]) {
  test(`SIMULATION: Web MIDI ${mode} leaves local playback available`, async ({ page }) => {
    await page.addInitScript((mode) => {
      window.__midiRequests = 0;
      Object.defineProperty(navigator, "requestMIDIAccess", {
        configurable: true,
        value: mode === "unsupported" ? undefined : async () => {
          window.__midiRequests++;
          if (mode === "denied") throw new DOMException("Permission denied", "NotAllowedError");
          return { outputs: new Map(), onstatechange: null };
        },
      });
    }, mode);
    await addChord(page);
    await enableMidi(page);
    await expect(status(page)).toContainText(mode === "empty" ? "No MIDI outputs" : mode === "denied" ? "permission denied" : "Web MIDI unavailable");
    await expect(status(page)).toContainText("Local audio remains available");
    await expect(page.locator("[data-setting=midi-enabled]")).not.toBeChecked();
    if (mode === "denied") expect(await page.evaluate(() => window.__midiRequests)).toBe(1);
    await page.locator(".settings-modal.open .settings-close").click();
    await page.getByRole("button", { name: "Play loop" }).click();
    await expect(page.getByRole("button", { name: "Pause loop" })).toBeVisible();
    await expect(status(page)).toBeVisible();
  });
}

test("SIMULATION: MIDI options fallback, send failure and reconnect update visible status", async ({ page }) => {
  await page.addInitScript(() => {
    window.__midiRequests = 0;
    window.__failMidiSend = true;
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async (options) => {
        window.__midiRequests++;
        if (options) throw new TypeError("Options unsupported");
        return {
          outputs: new Map([["test", {
            id: "test", name: "Test instrument",
            send() { if (window.__failMidiSend) throw new Error("Instrument disconnected"); },
          }]]),
          onstatechange: null,
        };
      },
    });
  });
  await addChord(page);
  await enableMidi(page);
  await expect(page.locator("[data-setting=midi-enabled]")).toBeChecked();
  expect(await page.evaluate(() => window.__midiRequests)).toBe(2);
  await page.locator(".settings-modal.open .settings-close").click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect(status(page)).toContainText("Instrument disconnected");
  await page.getByRole("button", { name: "Pause loop" }).click();
  await page.evaluate(() => { window.__failMidiSend = false; });
  await enableMidi(page);
  await expect(status(page)).toBeHidden();
});

test("SIMULATION: MIDI discovery errors are visible rather than unhandled rejections", async ({ page }) => {
  await page.addInitScript(() => {
    window.__midiAccess = {
      outputs: new Map([["test", { id: "test", name: "Test instrument", send() {} }]]),
      onstatechange: null,
    };
    Object.defineProperty(navigator, "requestMIDIAccess", { value: async () => window.__midiAccess });
  });
  await addChord(page);
  await enableMidi(page);
  await expect(page.locator("[data-setting=midi-enabled]")).toBeChecked();
  await page.evaluate(() => {
    window.__midiAccess.outputs.forEach = () => { throw new Error("Port discovery failed"); };
    window.__midiAccess.onstatechange();
  });
  await expect(status(page)).toContainText("Port discovery failed");
  await expect(page.locator("[data-setting=midi-enabled]")).not.toBeChecked();
});

test("SIMULATION: MIDI output disconnect and reconnect update the dialog state", async ({ page }) => {
  await page.addInitScript(() => {
    window.__midiAccess = {
      outputs: new Map([["test", { id: "test", name: "Test instrument", send() {} }]]),
      onstatechange: null,
    };
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => window.__midiAccess,
    });
  });
  await page.goto("/");
  await page.locator(".midi-button").click();
  const dialog = page.getByRole("dialog", { name: "MIDI" });
  await dialog.locator("[data-setting=midi-enabled]").click();
  await expect(dialog.locator("[data-midi-connection-status]")).toContainText("MIDI connected");
  await expect(dialog.locator("[data-midi-selected-output]")).toContainText("Test instrument");

  await page.evaluate(() => {
    window.__midiAccess.outputs.clear();
    window.__midiAccess.onstatechange();
  });
  await expect(dialog.locator("[data-midi-connection-status]")).toContainText("MIDI output disconnected");
  await expect(dialog.locator("[data-midi-connection-status]")).toContainText("Refresh outputs");
  await expect(dialog.locator("[data-setting=midi-enabled]")).not.toBeChecked();

  await page.evaluate(() => {
    window.__midiAccess.outputs.set("test", { id: "test", name: "Test instrument", send() {} });
  });
  await dialog.getByRole("button", { name: "Connect / refresh outputs" }).click();
  await expect(dialog.locator("[data-midi-connection-status]")).toContainText("MIDI connected");
  await expect(dialog.locator("[data-setting=midi-enabled]")).toBeChecked();
});

test("SIMULATION: browser visibility pauses scheduled audio and requires explicit restart", async ({ page }) => {
  await page.addInitScript(() => {
    window.__starts = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__starts++;
      return start.apply(this, args);
    };
  });
  await addChord(page);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.__starts)).toBeGreaterThan(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(status(page)).toContainText("Playback paused in background");
  const starts = await page.evaluate(() => window.__starts);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("button", { name: "Play loop" })).toBeVisible();
  expect(await page.evaluate(() => window.__starts)).toBe(starts);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.__starts)).toBeGreaterThan(starts);
  await expect(status(page)).toBeHidden();
});
