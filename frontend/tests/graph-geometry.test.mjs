import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/graph-geometry.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { makeSegments, pointInRingSegment } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("segments divide an arc with gaps and handle an empty picker", () => {
  assert.deepEqual(makeSegments(0, -90, 270, 10, 20, 2), []);
  const segments = makeSegments(2, -90, 270, 10, 20, 2);
  assert.equal(segments.length, 2);
  assert.ok(Math.abs(segments[0].start - (-89 * Math.PI / 180)) < 1e-12);
  assert.ok(segments[0].end < segments[1].start);
});

test("ring hit testing wraps angles and respects inner and outer boundaries", () => {
  const zone = { cx: 5, cy: 5, segment: { inner: 2, outer: 4, start: 7 * Math.PI / 4, end: Math.PI / 4 } };
  assert.equal(pointInRingSegment({ x: 8, y: 5 }, zone), true);
  assert.equal(pointInRingSegment({ x: 4, y: 5 }, zone), false);
  assert.equal(pointInRingSegment({ x: 10, y: 5 }, zone), false);
  assert.equal(pointInRingSegment({ x: 2, y: 5 }, zone), false);
});
