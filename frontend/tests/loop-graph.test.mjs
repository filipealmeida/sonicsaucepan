import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/loop-graph.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { createInitialGraph, addAfterSelected, removeSelected, setNodeAsGraphHead, graphHeadIds, graphSequence, progressionGroups } =
  await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("insertion and removal preserve the cycle and inherited overrides", () => {
  const initial = createInitialGraph("C");
  initial.nodes[0].muted = true;
  const inserted = addAfterSelected(initial, "G");
  assert.deepEqual(graphSequence(inserted).map((node) => node.chordName), ["C", "G"]);
  assert.equal(inserted.nodes[1].muted, true);
  assert.equal(initial.nodes[0].nextId, 0);
  const removed = removeSelected(inserted);
  assert.equal(removed.nodes[0].nextId, 0);
  assert.equal(removed.selectedNodeId, 0);
});

test("changing a head keeps parallel cycles separate", () => {
  const first = addAfterSelected(createInitialGraph("C"), "G");
  const graph = {
    ...first, headIds: [0, 2], nextNodeId: 3,
    nodes: { ...first.nodes, 2: { ...first.nodes[0], id: 2, nextId: 2, chordName: "D" } },
  };
  const updated = setNodeAsGraphHead(graph, 1);
  assert.deepEqual(graphHeadIds(updated), [1, 2]);
  assert.deepEqual(progressionGroups(updated).map((group) => group.map((node) => node.id)), [[1, 0], [2]]);
  assert.equal(setNodeAsGraphHead(updated, 99), updated);
});
