import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/graph-animation.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { createGraphAnimation } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

function animation(options = {}) {
  const callbacks = new Map();
  let nextFrame = 0;
  let now = 100;
  const canvas = { getBoundingClientRect: () => options.rect ?? { width: 640, height: 480 } };
  const calls = { layout: 0, simulate: 0, viewport: 0, paint: 0, pulse: 0, transition: 0 };
  const controller = createGraphAnimation({
    getCanvas: () => options.canvas === false ? null : canvas,
    buildLayout: (width, height) => { calls.layout++; return { width, height }; },
    canSimulate: () => options.canSimulate ?? true,
    reducedMotion: () => options.reducedMotion ?? false,
    stepForces: () => { calls.simulate++; return typeof options.energy === "function" ? options.energy() : options.energy ?? 0; },
    advanceViewport: (time) => { calls.viewport++; return typeof options.viewportAnimating === "function" ? options.viewportAnimating(time) : options.viewportAnimating ?? false; },
    hasActivePulses: (time) => { calls.pulse++; return typeof options.pulse === "function" ? options.pulse(time) : options.pulse ?? false; },
    hasActiveTransitions: (time) => { calls.transition++; return typeof options.transition === "function" ? options.transition(time) : options.transition ?? false; },
    paint: () => { calls.paint++; },
    requestFrame: (callback) => { const id = ++nextFrame; callbacks.set(id, callback); return id; },
    cancelFrame: (id) => callbacks.delete(id),
    now: () => now,
  });
  return {
    controller, calls, callbacks,
    flush(time = now) {
      now = time;
      const [id, callback] = callbacks.entries().next().value ?? [];
      if (callback) {
        callbacks.delete(id);
        callback(now);
      }
    },
  };
}

test("scene frames coalesce, advance the force simulation, paint and schedule the next frame", () => {
  const scene = animation({ energy: 1 });
  scene.controller.requestSceneFrame();
  scene.controller.requestSceneFrame();
  assert.equal(scene.callbacks.size, 1);
  scene.flush();
  assert.deepEqual(scene.calls, { layout: 1, simulate: 1, viewport: 1, paint: 1, pulse: 0, transition: 0 });
  assert.equal(scene.callbacks.size, 1);
  scene.controller.dispose();
  assert.equal(scene.callbacks.size, 0);
});

test("an idle settled scene paints once and schedules no more frames", () => {
  const scene = animation();
  scene.controller.requestSceneFrame();
  for (let frame = 0; frame < 120; frame++) scene.flush(100 + frame * 16);
  assert.equal(scene.calls.paint, 1);
  assert.equal(scene.calls.simulate, 1);
  assert.equal(scene.callbacks.size, 0);
});

test("requesting a repaint after settling does not restart the force simulation", () => {
  const scene = animation();
  scene.controller.requestSceneFrame();
  scene.flush();
  scene.controller.requestSceneFrame();
  scene.flush();
  assert.equal(scene.calls.paint, 2);
  assert.equal(scene.calls.simulate, 1);
  assert.equal(scene.callbacks.size, 0);
});

test("forces continue only until the settling threshold, and wake restarts them", () => {
  let energy = 0.051;
  const scene = animation({ energy: () => energy });
  scene.controller.wake();
  scene.flush();
  assert.equal(scene.callbacks.size, 1);
  energy = 0.05;
  scene.flush();
  assert.equal(scene.callbacks.size, 0);
  scene.controller.requestSceneFrame();
  scene.flush();
  assert.equal(scene.calls.simulate, 2);
  energy = 1;
  scene.controller.wake();
  scene.controller.wake();
  assert.equal(scene.callbacks.size, 1);
  scene.flush();
  assert.equal(scene.calls.simulate, 3);
  assert.equal(scene.callbacks.size, 1);
  energy = 0;
  scene.flush();
  assert.equal(scene.callbacks.size, 0);
});

for (const [effect, duration] of [["pulse", 620], ["transition", 500], ["viewportAnimating", 220]]) {
  test(`${effect} wakes a settled scene and schedules through its completion frame`, () => {
    let start = null;
    const scene = animation({ [effect]: (now) => start !== null && now - start < duration });
    scene.controller.requestSceneFrame();
    scene.flush();
    assert.equal(scene.callbacks.size, 0);
    start = 200;
    scene.controller.requestSceneFrame();
    scene.flush(start);
    assert.equal(scene.callbacks.size, 1);
    scene.flush(start + duration - 1);
    assert.equal(scene.callbacks.size, 1);
    scene.flush(start + duration);
    assert.equal(scene.callbacks.size, 0);
    assert.equal(scene.calls.paint, 4);
    assert.equal(scene.calls.simulate, 1);
  });
}

test("reduced motion skips forces and suppressed effects but completes viewport updates", () => {
  const options = { reducedMotion: false, energy: 1, pulse: true, transition: true, viewportAnimating: true };
  const scene = animation(options);
  scene.controller.requestSceneFrame();
  scene.flush();
  assert.equal(scene.callbacks.size, 1);
  options.reducedMotion = true;
  scene.controller.wake();
  scene.flush();
  assert.equal(scene.callbacks.size, 1);
  options.viewportAnimating = false;
  scene.flush();
  assert.equal(scene.callbacks.size, 0);
  assert.equal(scene.calls.simulate, 1);
  assert.equal(scene.calls.paint, 3);
});

test("simulation pauses without spinning and wake resumes when eligible", () => {
  const options = { canSimulate: false, energy: 1 };
  const scene = animation(options);
  scene.controller.wake();
  scene.flush();
  assert.equal(scene.calls.simulate, 0);
  assert.equal(scene.callbacks.size, 0);
  options.canSimulate = true;
  scene.controller.wake();
  scene.flush();
  assert.equal(scene.calls.simulate, 1);
  assert.equal(scene.callbacks.size, 1);
  scene.controller.dispose();
});

test("an unavailable or zero-sized canvas does not paint or spin the frame loop", () => {
  const missing = animation({ canvas: false, reducedMotion: false });
  missing.controller.requestSceneFrame();
  missing.flush();
  assert.equal(missing.calls.paint, 0);
  assert.equal(missing.callbacks.size, 0);
  const collapsed = animation({ rect: { width: 0, height: 480 } });
  collapsed.controller.requestSceneFrame();
  collapsed.flush();
  assert.equal(collapsed.calls.paint, 0);
  assert.equal(collapsed.callbacks.size, 0);
  collapsed.controller.wake();
  collapsed.flush();
  assert.equal(collapsed.callbacks.size, 0);
});

test("resize or canvas replacement wakes a scene after an unavailable frame", () => {
  const options = { canvas: false, rect: { width: 0, height: 480 } };
  const scene = animation(options);
  scene.controller.requestSceneFrame();
  scene.flush();
  options.canvas = true;
  scene.controller.wake();
  scene.flush();
  assert.equal(scene.callbacks.size, 0);
  options.rect.width = 640;
  scene.controller.wake();
  scene.flush();
  assert.equal(scene.calls.paint, 1);
  assert.equal(scene.callbacks.size, 0);
});
