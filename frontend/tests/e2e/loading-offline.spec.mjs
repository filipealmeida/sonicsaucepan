import { expect, test } from "@playwright/test";

test("loaded workspace remains usable offline without external requests", async ({ page, context }) => {
  const external = [];
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== "http://127.0.0.1:4179") external.push(request.url());
  });
  await page.addInitScript(() => {
    window.__starts = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__starts++;
      return start.apply(this, args);
    };
  });
  await page.goto("/");
  await expect(page.locator(".canvas-empty-add")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".graph-heading h1")).toHaveCSS("font-family", /Georgia/);
  await expect(page.locator("body")).toHaveCSS("font-family", /system-ui/);
  await context.setOffline(true);
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: "Play loop" }).click();
  await expect.poll(() => page.evaluate(() => window.__starts)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pause loop" }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("sonic-saucepan-session-graph-v1")).headIds)).toHaveLength(1);
  expect(external).toEqual([]);
});

test("startup reports a missing app module", async ({ page }) => {
  await page.route(/\/(?:src\/main\.ts|assets\/main-[^/]+\.js)(?:\?.*)?$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Sonic Saucepan could not start");
  await expect(page.getByRole("alert")).toContainText("Avoid clearing site or app data");
});

test("startup reports a missing production stylesheet", async ({ page }) => {
  test.skip(process.env.SMOKE_PRODUCTION !== "1", "Requires production assets");
  await page.route(/\/assets\/main-[^/]+\.css$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Sonic Saucepan could not start");
});

test("storage failures remain visible and explain recovery", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = function () { throw new Error("storage blocked"); };
    Storage.prototype.setItem = function () { throw new Error("storage blocked"); };
  });
  await page.goto("/");
  await expect(page.locator(".app-header [data-storage-status]")).toContainText("check storage permissions");
  await page.locator(".canvas-empty-add").click();
  await expect(page.locator(".app-header [data-storage-status]")).toContainText("Changes are not saved");
  await expect(page.locator(".app-header [data-storage-status]")).toContainText("free space");
});

test("production assets load under a nested base path", async ({ page }) => {
  test.skip(process.env.SMOKE_PRODUCTION !== "1", "Requires production assets");
  const assets = [];
  await page.route("**/nested/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes("/assets/")) assets.push(url.pathname);
    url.pathname = url.pathname.replace(/^\/nested\//, "/");
    const response = await route.fetch({ url: url.toString() });
    await route.fulfill({ response });
  });
  await page.goto("/nested/");
  await expect(page.locator(".canvas-empty-add")).toBeVisible();
  expect(assets.some((path) => path.endsWith(".js"))).toBe(true);
  expect(assets.some((path) => path.endsWith(".css"))).toBe(true);
  expect(assets.every((path) => path.startsWith("/nested/assets/"))).toBe(true);
});
