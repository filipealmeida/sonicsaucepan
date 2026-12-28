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
const { buildLayout, buildSceneGeometry, buildHitZones, buildGraphNodeViews, fittedGraphViewport, nodeViewport, nodeRevealOffset, hitTest } = await import(await moduleUrl("graph-scene"));

test("scene layout uses pan, zoom and compact picker and exposes selected chord segments", () => {
  const layout = buildLayout(400, 300, { x: 10, y: -5 }, 1, true);
  assert.equal(layout.centerX, 210);
  assert.equal(layout.centerY, 145);
  const state = {
    expandedNodeId: 0, graph: { selectedNodeId: 0, nodes: { 0: { id: 0 } } }, chordFanVisible: true,
    catalog: { families: [{ name: "Group", styleId: "original", chords: [{ full_name: "C" }, { full_name: "G" }] }] },
    activeStyleId: "original", selectedFamilyIndex: 0,
  };
  const geometry = buildSceneGeometry(state, layout, 16);
  assert.equal(geometry.familySegments.length, 1);
  assert.equal(geometry.chordSegments.length, 2);
  assert.deepEqual(geometry.familyIndices, [0]);
});

test("picker hit zones are disabled outside edit mode and take precedence over nodes", () => {
  const views = [{ nodeId: 0, x: 50, y: 50, radius: 25, isSelected: true }];
  const state = { expandedNodeId: 0 };
  const geometry = { familyIndices: [3], familySegments: [{ start: -0.5, end: 0.5, inner: 10, outer: 40 }], chordSegments: [] };
  const edit = buildHitZones(views, geometry, state, true);
  assert.deepEqual(hitTest(edit, { x: 80, y: 50 }), { kind: "family", index: 3, cx: 50, cy: 50, segment: geometry.familySegments[0] });
  const audition = buildHitZones(views, geometry, state, false);
  assert.equal(audition.some((zone) => zone.kind === "family"), false);
  assert.equal(hitTest(audition, { x: 50, y: 50 }).kind, "graph-node");
});

test("node views preserve coordinates and labels across repaints", () => {
  const node = { id: 0, type: "chord-selection", chordName: "  ", nextId: 0 };
  const state = { graph: { headId: 0, selectedNodeId: 0, nodes: { 0: node } }, settings: { centralTone: "C" } };
  const layout = buildLayout(400, 300, { x: 0, y: 0 }, 1, false);
  const view = buildGraphNodeViews(state, layout, { 0: { x: 10, y: -20 } }, 2)[0];
  assert.deepEqual(view, {
    nodeId: 0, type: "chord-selection", x: 220, y: 110, radius: 56,
    isSelected: true, chordName: "  ", displayChordLabel: "I",
  });
  const repainted = buildGraphNodeViews(state, layout, { 0: { x: 10, y: -20 } }, 2)[0];
  assert.deepEqual(repainted, view);
});

test("viewport fitting accounts for expanded nodes and panning clamps its amount", () => {
  const state = { graph: { headId: 0, selectedNodeId: 0, nodes: { 0: { id: 0, nextId: 0 } } }, expandedNodeId: null };
  const offsets = { 0: { x: 100, y: -50 } };
  const normal = fittedGraphViewport(state, offsets, 400, 300);
  const expanded = fittedGraphViewport({ ...state, expandedNodeId: 0 }, offsets, 400, 300);
  assert.ok(expanded.zoom < normal.zoom);
  assert.equal(expanded.x, -100 * expanded.zoom);
  assert.equal(expanded.y, 50 * expanded.zoom);
  assert.equal(fittedGraphViewport(state, offsets, 0, 300), null);
  assert.equal(fittedGraphViewport({ graph: { headId: -1, nodes: {} } }, {}, 400, 300), null);
  assert.deepEqual(nodeViewport(offsets[0], { x: 20, y: 10 }, 2, 1), { x: -100, y: 50, zoom: 1 });
  assert.deepEqual(nodeViewport(offsets[0], { x: 20, y: 10 }, -1, 1), { x: 20, y: 10, zoom: 1 });
});

test("node selection only requests the minimum pan needed to keep the node inside the safe area", () => {
  assert.deepEqual(nodeRevealOffset({ x: 200, y: 150, radius: 30 }, 400, 300, 20), { x: 0, y: 0 });
  assert.deepEqual(nodeRevealOffset({ x: 380, y: 280, radius: 30 }, 400, 300, 20), { x: -30, y: -30 });
  assert.deepEqual(nodeRevealOffset({ x: 0, y: 0, radius: 30 }, 400, 300, 20), { x: 50, y: 50 });
});
