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
const { createGraphKeyboard } = await import(await moduleUrl("graph-keyboard"));

test("keyboard shortcuts preserve edit gating and distinguish node movement from viewport panning", () => {
  const oldElement = globalThis.HTMLElement;
  globalThis.HTMLElement = class {};
  try {
    const state = { graph: { nodes: { 0: { id: 0, nextId: 1 }, 1: { id: 1, nextId: 0 } }, headId: 0, selectedNodeId: 0 }, expandedNodeId: 0 };
    const store = { getState: () => state, setState: (patch) => Object.assign(state, patch) };
    const calls = [];
    const canvas = {};
    let editing = true;
    let handler;
    const disclosure = {
      open: true, querySelector: () => null, querySelectorAll: () => [],
      addEventListener: (_type, callback) => { handler = callback; },
    };
    const root = { querySelector: (selector) => selector === ".webgl-stage" ? canvas : null };
    const bind = createGraphKeyboard({
      root, store, isEditing: () => editing, wrapIndex: (i, n) => (i + n) % n,
      selectGraphNode: () => {}, selectFamily: () => {}, selectChord: () => {},
      addNode: () => calls.push("add"), removeNode: () => calls.push("remove"),
      centerGraph: () => {}, revealNode: (target, id) => calls.push(["reveal", target === canvas, id]), openNodeDetails: () => {},
      zoomBy: () => {}, panBy: (...args) => calls.push(["pan", ...args]), moveNode: (...args) => calls.push(["move", ...args]),
    });
    bind({ querySelector: () => disclosure });
    const press = (key, shiftKey = false) => {
      const event = { key, shiftKey, target: null, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
      handler(event);
      return event;
    };
    assert.equal(press("Escape").stopped, true);
    assert.equal(state.expandedNodeId, null);
    press("]");
    assert.deepEqual(calls, [["reveal", true, 1]]);
    calls.length = 0;
    press("ArrowRight", true);
    press("ArrowUp");
    assert.deepEqual(calls, [["move", 0, 24, 0], ["pan", 0, -24]]);
    editing = false;
    assert.equal(press("c").prevented, undefined);
    assert.equal(press("ArrowLeft", true).prevented, undefined);
    assert.equal(calls.length, 2);
  } finally {
    if (oldElement === undefined) delete globalThis.HTMLElement;
    else globalThis.HTMLElement = oldElement;
  }
});
