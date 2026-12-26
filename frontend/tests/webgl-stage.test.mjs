import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const graph = await readFile(new URL("../src/loop-graph.ts", import.meta.url), "utf8");
const source = await readFile(new URL("../src/webgl-stage.ts", import.meta.url), "utf8");
const javascript = compile(source).replace('"./loop-graph"', JSON.stringify(dataUrl(compile(graph))));
const { WebGlStage } = await import(dataUrl(javascript));

test("WebGL renderer reports missing contexts", () => {
  assert.throws(() => new WebGlStage({ getContext: () => null }, {}, 16), /WebGL is not supported/);
});

test("WebGL renderer uploads scene geometry using the configured segment limit", () => {
  const uploaded = {};
  const gl = {
    createShader: () => ({}), shaderSource() {}, compileShader() {}, getShaderParameter: () => true,
    createProgram: () => ({}), attachShader() {}, linkProgram() {}, getProgramParameter: () => true, useProgram() {},
    getUniformLocation: (_, name) => name, createBuffer: () => ({}), bindBuffer() {}, bufferData() {},
    getAttribLocation: () => 0, enableVertexAttribArray() {}, vertexAttribPointer() {}, viewport() {},
    uniform2f() {}, uniform1f: (name, value) => { uploaded[name] = value; }, uniform4f() {},
    uniform1i: (name, value) => { uploaded[name] = value; },
    uniform4fv: (name, value) => { uploaded[name] = [...value]; }, uniform3f() {}, drawArrays() {},
  };
  const canvas = { getContext: () => gl, getBoundingClientRect: () => ({ width: 100, height: 100 }) };
  const layout = { width: 100, height: 100, centerX: 50, centerY: 50, centerRadius: 10, addX: 0, addY: 0, removeX: 0, removeY: 0, actionRadius: 2 };
  const geometry = { chordSegments: [{ start: 0, end: 1, inner: 2, outer: 3 }], familySegments: [], selectedFamilySegmentIndex: -1, majorBand: { start: 0, end: 0, inner: 0, outer: 0 } };
  const previousWindow = globalThis.window;
  globalThis.window = { devicePixelRatio: 2 };
  try {
    const stage = new WebGlStage(canvas, layout, 4);
    stage.setScene({ selectedChordIndex: 5, graph: { nodes: {}, headId: -1 } }, layout, geometry);
    stage.draw(1000);
    assert.equal(uploaded.u_chordCount, 1);
    assert.equal(uploaded.u_chordActive, 0);
    assert.equal(uploaded.u_removeDisabled, 1);
    assert.deepEqual(uploaded.u_chordSegments.slice(0, 4), [0, 1, 4, 6]);
    assert.equal(uploaded.u_chordSegments.length, 16);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
