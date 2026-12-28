import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const cache = new Map();
async function moduleUrl(name) {
  if (cache.has(name)) return cache.get(name);
  const source = await readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
  let code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  for (const match of [...code.matchAll(/from "(\.\/[^"]+)"/g)]) {
    code = code.replace(`"${match[1]}"`, JSON.stringify(await moduleUrl(match[1].slice(2))));
  }
  const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  cache.set(name, url);
  return url;
}
const { createCanvasInteractions } = await import(await moduleUrl("canvas-interactions"));

test("canvas gestures separate drag, tap, long press and pinch", () => {
  const oldWindow = globalThis.window;
  const timers = new Map();
  let nextTimer = 0;
  globalThis.window = {
    setTimeout: (callback) => { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: (id) => timers.delete(id),
  };
  try {
    let view = { x: 0, y: 0, zoom: 1 };
    const calls = [];
    const captures = new Set();
    const canvas = {
      handlers: {}, addEventListener(event, callback) { this.handlers[event] = callback; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
      setPointerCapture: (id) => captures.add(id), hasPointerCapture: (id) => captures.has(id),
      releasePointerCapture: (id) => captures.delete(id),
    };
    const bind = createCanvasInteractions({
      store: { getState: () => ({ graph: { selectedNodeId: 7 } }), setState: () => {} },
      isEditing: () => true, getHitZones: () => [{ kind: "graph-node", nodeId: 7, cx: 50, cy: 50, radius: 15 }],
      viewport: { current: () => view, target: () => view, animate: (next) => { view = next; }, set: (next) => { view = next; }, cancel: () => {} },
      nodes: { move: (...args) => calls.push(["move", ...args]), unpin: () => calls.push(["unpin"]), finish: (id) => calls.push(["finish", id]) },
      redraw: () => {}, saveInteractionState: () => {}, openNodeDetails: (id) => calls.push(["details", id]),
      cycleSelectedNode: () => {}, selectGraphNode: (id, expanded) => calls.push(["select", id, expanded]),
      selectFamily: () => {}, selectChord: () => {}, addNode: () => {}, removeNode: () => {},
    });
    bind(canvas);
    const pointer = (id, x, y = 50) => ({ pointerId: id, clientX: x, clientY: y });
    canvas.handlers.pointerdown(pointer(1, 50));
    canvas.handlers.pointermove(pointer(1, 70));
    canvas.handlers.pointerup(pointer(1, 70));
    assert.deepEqual(calls, [["move", 7, 20, 0], ["unpin"], ["finish", 7]]);
    assert.equal(timers.size, 0);
    canvas.handlers.pointerdown(pointer(2, 50));
    canvas.handlers.pointerup(pointer(2, 50));
    assert.deepEqual(calls.at(-1), ["select", 7, true]);
    canvas.handlers.pointerdown(pointer(3, 50));
    timers.get(nextTimer)();
    assert.deepEqual(calls.at(-1), ["details", 7]);
    canvas.handlers.pointerup(pointer(3, 50));
    canvas.handlers.pointerdown(pointer(4, 50));
    canvas.handlers.pointerdown(pointer(5, 70));
    canvas.handlers.pointermove(pointer(5, 90));
    assert.equal(view.zoom, 1.85);
    assert.deepEqual(calls.at(-1), ["unpin"]);
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
});
