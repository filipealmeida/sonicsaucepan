import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/node-controls.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { nodeControls } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("node controls stay inside the node without overlapping at all zoom levels", () => {
  for (const radius of [8.4, 28, 60, 120]) {
    const node = { x: 200, y: 100, radius };
    const { add, remove } = nodeControls(node);
    for (const control of [add, remove]) {
      assert.ok(Math.hypot(control.x - node.x, control.y - node.y) + control.radius <= radius);
    }
    assert.ok(add.x - add.radius > remove.x + remove.radius);
    assert.equal(add.y, remove.y);
  }
});
