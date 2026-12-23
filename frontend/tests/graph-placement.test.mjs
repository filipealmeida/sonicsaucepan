import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/graph-placement.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const placementUrl = `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`;
const { insertionPositions, layoutInterference } = await import(placementUrl);
const forceSource = await readFile(new URL("../src/graph-forces.ts", import.meta.url), "utf8");
const forceJavascript = ts.transpileModule(forceSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText
  .replace('"./graph-placement"', JSON.stringify(placementUrl));
const { stepGraphForces } = await import(`data:text/javascript;base64,${Buffer.from(forceJavascript).toString("base64")}`);

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function crossing(a, b, c, d) {
  const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function assertClear(nodes, offsets, spacing) {
  for (const [index, node] of nodes.entries()) {
    const a = offsets[node.id];
    const b = offsets[node.nextId];
    for (const other of nodes.slice(index + 1)) {
      assert.ok(Math.hypot(a.x - offsets[other.id].x, a.y - offsets[other.id].y) >= spacing * 0.9);
    }
    if (node.id === node.nextId) continue;
    for (const other of nodes) {
      if (other.id !== node.id && other.id !== node.nextId) {
        const clearance = distanceToSegment(offsets[other.id], a, b);
        assert.ok(clearance >= spacing * 0.5, `node ${other.id} is ${clearance} from edge ${node.id}->${node.nextId}`);
      }
      if (other.id !== other.nextId && ![node.id, node.nextId].includes(other.id)
        && ![node.id, node.nextId].includes(other.nextId)) {
        assert.ok(!crossing(a, b, offsets[other.id], offsets[other.nextId]));
      }
    }
  }
}

test("ten consecutive insertions keep the loop separated without force simulation", () => {
  const spacing = 160;
  const nodes = [{ id: 0, nextId: 0 }];
  const offsets = { 0: { x: 0, y: 0 } };
  for (let id = 1; id <= 10; id++) {
    const source = nodes[id - 1];
    Object.assign(offsets, insertionPositions(nodes, offsets, source.id, id, spacing));
    nodes.push({ id, nextId: source.nextId });
    source.nextId = id;
    assertClear(nodes, offsets, spacing);
  }
});

test("insertion avoids unrelated loops and leaves existing positions untouched", () => {
  const nodes = [
    { id: 0, nextId: 1 }, { id: 1, nextId: 0 },
    { id: 2, nextId: 3 }, { id: 3, nextId: 2 },
  ];
  const offsets = { 0: { x: 0, y: 0 }, 1: { x: 240, y: 0 }, 2: { x: 120, y: 120 }, 3: { x: 120, y: 280 } };
  const before = structuredClone(offsets);
  Object.assign(offsets, insertionPositions(nodes, offsets, 0, 4, 120));
  nodes.push({ id: 4, nextId: 1 });
  nodes[0].nextId = 4;
  assert.deepEqual(Object.fromEntries(Object.entries(offsets).filter(([id]) => id !== "4")), before);
  assertClear(nodes, offsets, 120);
});

test("a crowded loop can spread without moving a parallel loop", () => {
  const spacing = 160;
  const nodes = [{ id: 0, nextId: 0 }, { id: 20, nextId: 20 }];
  const offsets = { 0: { x: 0, y: 0 }, 20: { x: 600, y: 0 } };
  const parallelPosition = { ...offsets[20] };
  for (let id = 1; id <= 10; id++) {
    const source = nodes.find((node) => node.id === id - 1);
    Object.assign(offsets, insertionPositions(nodes, offsets, source.id, id, spacing));
    nodes.push({ id, nextId: source.nextId });
    source.nextId = id;
    assert.deepEqual(offsets[20], parallelPosition);
    assertClear(nodes, offsets, spacing);
  }
});

test("inserting into an already tangled loop repairs its existing crossings", () => {
  const nodes = [
    { id: 0, nextId: 1 }, { id: 1, nextId: 2 },
    { id: 2, nextId: 3 }, { id: 3, nextId: 0 },
  ];
  const offsets = {
    0: { x: -120, y: 120 }, 1: { x: 0, y: -160 },
    2: { x: 0, y: 160 }, 3: { x: 160, y: -40 },
  };
  Object.assign(offsets, insertionPositions(nodes, offsets, 1, 4, 160));
  nodes.push({ id: 4, nextId: 2 });
  nodes[1].nextId = 4;
  assertClear(nodes, offsets, 160);
});

test("force animation cannot create node overlaps", () => {
  const nodes = [{ id: 0, nextId: 1 }, { id: 1, nextId: 2 }, { id: 2, nextId: 3 }, { id: 3, nextId: 0 }];
  const offsets = { 0: { x: -100, y: -100 }, 1: { x: 100, y: -100 }, 2: { x: 100, y: 100 }, 3: { x: -100, y: 100 } };
  const velocities = { 0: { vx: 300, vy: 300 } };
  const radii = { 0: 70, 1: 70, 2: 70, 3: 70 };
  stepGraphForces(nodes, offsets, velocities, 200, radii, null);
  const { crossings, penetration } = layoutInterference(nodes, offsets, radii);
  assert.equal(crossings, 0);
  assert.equal(penetration, 0);
  assert.ok(offsets[0].x > -100 && offsets[0].x < 100, "the obstructed node takes a shorter safe step");
  assert.ok(offsets[1].x > 100, "unobstructed nodes keep moving");
});

test("force animation cannot cross connections even without overlapping nodes", () => {
  const nodes = [{ id: 0, nextId: 1 }, { id: 1, nextId: 2 }, { id: 2, nextId: 3 }, { id: 3, nextId: 0 }];
  const offsets = { 0: { x: -100, y: -100 }, 1: { x: 100, y: -100 }, 2: { x: 100, y: 100 }, 3: { x: -100, y: 100 } };
  const velocities = { 0: { vx: 375, vy: 125 } };
  const radii = { 0: 10, 1: 10, 2: 10, 3: 10 };
  stepGraphForces(nodes, offsets, velocities, 200, radii, null);
  assert.equal(layoutInterference(nodes, offsets, radii).crossings, 0);
  assert.ok(offsets[0].x > -100 && offsets[0].x < 100);
  assert.ok(offsets[1].x > 100);
});

test("dragging across a ten-chord loop does not freeze the other nodes", () => {
  const nodes = Array.from({ length: 10 }, (_, id) => ({ id, nextId: (id + 1) % 10 }));
  const offsets = Object.fromEntries(nodes.map(({ id }) => [id, {
    x: 300 * Math.cos(Math.PI + id * Math.PI / 5),
    y: 300 * Math.sin(Math.PI + id * Math.PI / 5),
  }]));
  const velocities = {};
  const radii = Object.fromEntries(nodes.map(({ id }) => [id, 55]));
  for (let frame = 0; frame < 120; frame++) {
    const pointer = { x: -300 + frame * 5, y: 0 };
    offsets[0] = { ...pointer };
    const energy = stepGraphForces(nodes, offsets, velocities, 190, radii, 0);
    assert.deepEqual(offsets[0], pointer, "the grabbed node stays at the pointer");
    assert.ok(energy > 0.05, `the rest of the graph froze at drag frame ${frame}`);
  }
  for (let frame = 0; frame < 180; frame++) {
    stepGraphForces(nodes, offsets, velocities, 190, radii, null);
  }
  const { crossings, penetration } = layoutInterference(nodes, offsets, radii);
  assert.equal(crossings, 0);
  assert.ok(penetration < 1e-6, "the graph clears drag overlaps after release");
});

test("a node flung across a ten-chord loop does not get stuck after release", () => {
  const nodes = Array.from({ length: 10 }, (_, id) => ({ id, nextId: (id + 1) % 10 }));
  const offsets = Object.fromEntries(nodes.map(({ id }) => [id, {
    x: 300 * Math.cos(Math.PI + id * Math.PI / 5),
    y: 300 * Math.sin(Math.PI + id * Math.PI / 5),
  }]));
  const velocities = {};
  const radii = Object.fromEntries(nodes.map(({ id }) => [id, 55]));
  const drop = { x: 0, y: 300 };
  offsets[0] = { ...drop };
  stepGraphForces(nodes, offsets, velocities, 190, radii, 0);
  assert.deepEqual(offsets[0], drop);
  for (let frame = 0; frame < 60; frame++) {
    stepGraphForces(nodes, offsets, velocities, 190, radii, null);
  }
  assert.ok(Math.hypot(offsets[0].x - drop.x, offsets[0].y - drop.y) > 50,
    "the released node must relax, not just the surrounding nodes");
});

test("dropping a node directly on another separates them without an explosive step", () => {
  const nodes = [{ id: 0, nextId: 1 }, { id: 1, nextId: 0 }];
  const offsets = { 0: { x: 0, y: 0 }, 1: { x: 0, y: 0 } };
  const velocities = {};
  const radii = { 0: 55, 1: 55 };
  stepGraphForces(nodes, offsets, velocities, 190, radii, 0);
  assert.deepEqual(offsets[0], { x: 0, y: 0 });
  assert.ok(Math.hypot(offsets[1].x, offsets[1].y) > 0);
  assert.ok(Math.hypot(offsets[1].x, offsets[1].y) < 55);
  for (let frame = 0; frame < 60; frame++) {
    stepGraphForces(nodes, offsets, velocities, 190, radii, null);
  }
  assert.ok(Math.hypot(offsets[1].x - offsets[0].x, offsets[1].y - offsets[0].y) >= 110);
});

test("ten additions stay clear throughout force animation", () => {
  const spacing = 160;
  const nodes = [{ id: 0, nextId: 0 }];
  const offsets = { 0: { x: 0, y: 0 } };
  const velocities = {};
  for (let id = 1; id <= 10; id++) {
    const source = nodes[id - 1];
    Object.assign(offsets, insertionPositions(nodes, offsets, source.id, id, spacing));
    nodes.push({ id, nextId: source.nextId });
    source.nextId = id;
    for (const node of nodes) velocities[node.id] = { vx: 0, vy: 0 };
    const radii = Object.fromEntries(nodes.map((node) => [node.id, node.id === id ? 65 : 56]));
    for (let frame = 0; frame < 180; frame++) {
      stepGraphForces(nodes, offsets, velocities, 190, radii, null);
      const { crossings, penetration } = layoutInterference(nodes, offsets, radii);
      assert.equal(crossings, 0, `crossing after insertion ${id}, frame ${frame}`);
      assert.ok(penetration < 1e-6, `overlap after insertion ${id}, frame ${frame}`);
    }
  }
});
