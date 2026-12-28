import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/stage-lifecycle.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { createStageLifecycle } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

function harness() {
  const calls = [];
  const canvas = {};
  let currentCanvas = canvas;
  const observers = [];
  const lifecycle = createStageLifecycle({
    root: { querySelector: () => currentCanvas },
    createObserver: (callback) => {
      const observer = { callback, observe: (element) => calls.push(["observe", element]), disconnect: () => calls.push(["disconnect"]) };
      observers.push(observer);
      return observer;
    },
    updatePopover: () => calls.push(["popover"]),
    redraw: (element) => calls.push(["redraw", element]),
  });
  return { calls, canvas, observers, lifecycle, setCurrentCanvas: (value) => { currentCanvas = value; } };
}

test("canvas stage redraws on mount and resize and disconnects replaced observers", () => {
  const { calls, canvas, observers, lifecycle } = harness();
  lifecycle.mount(canvas);
  observers[0].callback();
  lifecycle.mount(canvas);
  lifecycle.dispose();
  assert.deepEqual(calls, [
    ["observe", canvas], ["redraw", canvas], ["popover"], ["redraw", canvas],
    ["disconnect"], ["observe", canvas], ["redraw", canvas], ["disconnect"],
  ]);
});

test("resize wakes the current canvas and tolerates its removal", () => {
  const { calls, canvas, observers, lifecycle, setCurrentCanvas } = harness();
  const replacement = {};
  lifecycle.mount(canvas);
  setCurrentCanvas(replacement);
  observers[0].callback();
  setCurrentCanvas(null);
  observers[0].callback();
  assert.deepEqual(calls, [
    ["observe", canvas], ["redraw", canvas],
    ["popover"], ["redraw", replacement], ["popover"],
  ]);
});
