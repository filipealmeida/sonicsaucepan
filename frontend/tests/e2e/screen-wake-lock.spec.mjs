import { expect, test } from "@playwright/test";

test("loop playback holds a screen wake lock until paused or backgrounded", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.wakeLockEvents = [];
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: async (type) => {
          window.wakeLockEvents.push(`request:${type}`);
          const lock = new EventTarget();
          lock.release = async () => {
            window.wakeLockEvents.push("release");
            lock.dispatchEvent(new Event("release"));
          };
          return lock;
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "+ Add C" }).click();
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toEqual([]);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toEqual(["request:screen"]);
  await page.getByRole("button", { name: "Pause loop" }).click();
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toEqual(["request:screen", "release"]);
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toEqual(["request:screen", "release", "request:screen"]);
  await page.evaluate(() => window.dispatchEvent(new Event("sonic-app-background")));
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toEqual(["request:screen", "release", "request:screen", "release"]);
  await expect(page.getByRole("button", { name: "Play loop" })).toBeVisible();
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toHaveLength(5);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toEqual([
    "request:screen", "release", "request:screen", "release", "request:screen", "release",
  ]);
  await expect(page.getByRole("button", { name: "Play loop" })).toBeVisible();
});
