import { expect, test } from "@playwright/test";

async function prepareGraph(page) {
  await page.addInitScript(() => {
    const arc = CanvasRenderingContext2D.prototype.arc;
    const fill = CanvasRenderingContext2D.prototype.fill;
    const fillRect = CanvasRenderingContext2D.prototype.fillRect;
    let currentArc;
    window.__graphBodies = [];
    window.__graphPaintTime = 0;
    CanvasRenderingContext2D.prototype.arc = function (x, y, radius, ...rest) {
      currentArc = { x, y, radius };
      return arc.call(this, x, y, radius, ...rest);
    };
    CanvasRenderingContext2D.prototype.fillRect = function (...args) {
      if (this.canvas.classList.contains("webgl-stage")) {
        window.__graphBodies = [];
        window.__graphPaintTime = performance.now();
      }
      return fillRect.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.fill = function (...args) {
      if (this.canvas.classList.contains("webgl-stage") && this.fillStyle === "#1c303f") {
        window.__graphBodies.push(currentArc);
      }
      return fill.apply(this, args);
    };
  });
  await page.goto("/");
  await page.locator(".canvas-empty-add").click();
  await page.getByRole("button", { name: /Copy .* after itself/ }).click();
  await expect.poll(() => page.evaluate(() => window.__graphBodies.length)).toBe(2);
  await expect.poll(() => page.evaluate(() => performance.now() - window.__graphPaintTime), { timeout: 15_000 }).toBeGreaterThan(350);
  const lastPaint = await page.evaluate(() => window.__graphPaintTime);
  await page.getByRole("button", { name: "Fit loop" }).click();
  await expect.poll(() => page.evaluate(() => window.__graphPaintTime)).toBeGreaterThan(lastPaint);
  await expect.poll(() => page.evaluate(() => performance.now() - window.__graphPaintTime), { timeout: 15_000 }).toBeGreaterThan(350);
}

async function startDrag(page, testInfo) {
  const before = await page.evaluate(() => window.__graphBodies.map((point) => ({ ...point })));
  const box = await page.locator(".webgl-stage").boundingBox();
  const dragged = before[0];
  const neighbor = before[1];
  const direction = dragged.x < neighbor.x ? -1 : 1;
  const start = { x: box.x + dragged.x, y: box.y + dragged.y };
  let endDrag;
  let cancelDrag;
  if (testInfo.project.name === "mobile") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
    for (let step = 1; step <= 6; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove", touchPoints: [{ x: start.x + direction * 70 * step / 6, y: start.y }],
      });
    }
    endDrag = () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    cancelDrag = () => cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + direction * 70, start.y, { steps: 6 });
    endDrag = () => page.mouse.up();
    cancelDrag = async () => {
      await page.locator(".webgl-stage").dispatchEvent("pointercancel", { pointerId: 1 });
      await page.mouse.up();
    };
  }
  await expect.poll(async () => {
    const current = await page.evaluate(() => window.__graphBodies[0]);
    return Math.abs(current.x - dragged.x - direction * 70);
  }).toBeLessThan(2);
  return { neighbor, endDrag, cancelDrag };
}

test("dragging a settled node moves its neighbors before release", async ({ page }, testInfo) => {
  await prepareGraph(page);
  const { neighbor, endDrag } = await startDrag(page, testInfo);
  await expect.poll(async () => {
    const current = await page.evaluate(() => window.__graphBodies[1]);
    return Math.hypot(current.x - neighbor.x, current.y - neighbor.y);
  }, { timeout: 3000 }).toBeGreaterThan(1);
  await endDrag();
  await expect.poll(() => page.evaluate(() => performance.now() - window.__graphPaintTime), { timeout: 15_000 }).toBeGreaterThan(350);
});

test("reduced motion keeps neighbors still while dragging", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await prepareGraph(page);
  const { neighbor, endDrag } = await startDrag(page, testInfo);
  await page.waitForTimeout(300);
  const current = await page.evaluate(() => window.__graphBodies[1]);
  expect(current).toEqual(neighbor);
  await endDrag();
});

test("cancelling a settled drag lets the released node settle", async ({ page }, testInfo) => {
  await prepareGraph(page);
  const { cancelDrag } = await startDrag(page, testInfo);
  await expect.poll(() => page.evaluate(() => performance.now() - window.__graphPaintTime), { timeout: 15_000 }).toBeGreaterThan(350);
  const beforeCancel = await page.evaluate(() => window.__graphBodies[0]);
  await cancelDrag();
  await expect.poll(async () => {
    const current = await page.evaluate(() => window.__graphBodies[0]);
    return Math.hypot(current.x - beforeCancel.x, current.y - beforeCancel.y);
  }).toBeGreaterThan(1);
});
