import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/graph-edges.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { edgePath, edgePoint } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test("reciprocal edges bend to opposite sides and meet their nodes", () => {
  const first = { x: 10, y: 20, radius: 25 };
  const second = { x: 210, y: 120, radius: 35 };
  const forward = edgePath(first, second, true, 1);
  const backward = edgePath(second, first, true, 1);
  const midpoint = { x: 110, y: 70 };
  const normal = { x: -100, y: 200 };
  const signedDistance = (point) => (point.x - midpoint.x) * normal.x + (point.y - midpoint.y) * normal.y;

  assert.ok(signedDistance(edgePoint(forward, 0.5)) > 0);
  assert.ok(signedDistance(edgePoint(backward, 0.5)) < 0);
  close(Math.hypot(forward.start.x - first.x, forward.start.y - first.y), first.radius);
  close(Math.hypot(forward.end.x - second.x, forward.end.y - second.y), second.radius);
  assert.deepEqual(edgePoint(forward, 0), forward.start);
  assert.deepEqual(edgePoint(forward, 1), forward.end);
});

test("ordinary edges and their transition points remain straight", () => {
  const path = edgePath({ x: 0, y: 0, radius: 20 }, { x: 100, y: 0, radius: 10 }, false, 1);
  assert.deepEqual(path, { start: { x: 20, y: 0 }, end: { x: 90, y: 0 }, control: null });
  assert.deepEqual(edgePoint(path, 0.5), { x: 55, y: 0 });
});

test("curves remain visible when nodes overlap", () => {
  const first = { x: 0, y: 0, radius: 80 };
  const second = { x: 100, y: 0, radius: 90 };
  const midpoint = edgePoint(edgePath(first, second, true, 1), 0.5);
  assert.ok(Math.hypot(midpoint.x - first.x, midpoint.y - first.y) > first.radius);
  assert.ok(Math.hypot(midpoint.x - second.x, midpoint.y - second.y) > second.radius);
});

test("coincident nodes do not produce invalid edge geometry", () => {
  assert.equal(edgePath({ x: 0, y: 0, radius: 20 }, { x: 0, y: 0, radius: 20 }, true, 1), null);
});
