import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const names = ["chord-catalog", "catalog-selection", "graph-edges", "loop-graph", "node-controls", "canvas-rendering"];
const sources = await Promise.all(names.map((name) => readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8")));
let renderer = compile(sources[5]);
for (let index = 0; index < 5; index += 1) {
  renderer = renderer.replace(`"./${names[index]}"`, JSON.stringify(dataUrl(compile(sources[index]))));
}
const { drawCanvasFrame } = await import(dataUrl(renderer));
const layout = { width: 100, height: 100, centerX: 50, centerY: 50, centerRadius: 20 };
const geometry = { familySegments: [], chordSegments: [], familyIndices: [], selectedFamilySegmentIndex: -1 };
const node = { id: 0, type: "chord-selection", chordName: "C", nextId: 0 };
const state = { graph: { headId: 0, nodes: { 0: node } }, catalog: { families: [] } };
const frame = {
  nodeViews: [{ nodeId: 0, type: "chord-selection", x: 50, y: 50, radius: 20, isSelected: true, displayChordLabel: "C" }],
  performTracks: { 0: { cursorNodeId: 0, transition: null } }, sceneZoom: 1,
  reducedMotion: false, loopModeEdit: true, pulseNow: 1000,
  activeNodePulses: [{ nodeId: 0, colorIndex: 0, startMs: 900 }, { nodeId: 0, colorIndex: 0, startMs: 100 }],
};

for (const reducedMotion of [false, true]) {
  test(`canvas rendering preserves selection and playing markers with reduced motion ${reducedMotion}`, () => {
    const arcs = [];
    const moves = [];
    const gradient = { addColorStop() {} };
    const context = {
      createRadialGradient: () => gradient,
      setTransform() {}, fillRect() {}, beginPath() {}, arc: (...args) => arcs.push(args),
      stroke() {}, fill() {}, moveTo: (...args) => moves.push(args),
      lineTo() {}, closePath() {}, fillText() {}, save() {}, restore() {},
    };
    const canvas = { width: 0, height: 0, getContext: (type) => { assert.equal(type, "2d"); return context; } };
    const previous = globalThis.window;
    globalThis.window = { devicePixelRatio: 2 };
    try {
      const active = drawCanvasFrame(canvas, layout, geometry, state, { ...frame, reducedMotion });
      assert.equal(canvas.width, 200);
      assert.equal(active.length, reducedMotion ? 0 : 1);
      assert.ok(arcs.some(([, , radius]) => radius === 25), "selected node has an outer ring");
      assert.ok(moves.some(([x, y]) => x === 58 && y === 32), "playing node has a triangle marker");
    } finally {
      if (previous === undefined) delete globalThis.window;
      else globalThis.window = previous;
    }
  });
}

test("missing canvas context leaves the caller's pulse state untouched", () => {
  assert.equal(drawCanvasFrame({ getContext: () => null }, layout, geometry, state, frame), null);
  assert.equal(frame.activeNodePulses.length, 2);
});
