import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/modal-history.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { appModalHistoryEntry, createModalHistory } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

function fakeHistory(state = { other: 1 }) {
  return {
    state, backs: 0, pushes: 0,
    pushState(next) { this.state = next; this.pushes += 1; },
    replaceState(next) { this.state = next; },
    back() { this.backs += 1; },
  };
}

test("modal history handles close races and changing node details", () => {
  const history = fakeHistory();
  let active = null;
  const closed = [];
  const restored = [];
  const controller = createModalHistory({
    history, session: "test", current: () => active,
    close: (entry) => { closed.push(entry); controller.sync(entry, null); },
    restore: (entry) => { restored.push(entry); return true; },
  });
  const first = { kind: "node", trigger: "node", nodeId: 1 };
  const second = { ...first, nodeId: 2 };
  controller.sync(null, first);
  controller.sync(first, second);
  assert.equal(history.pushes, 1);
  assert.equal(history.state.__sonicSaucepanModal.entry.nodeId, 2);
  controller.sync(second, null);
  controller.sync(second, null);
  assert.equal(history.backs, 1);
  active = { kind: "settings", trigger: "midi" };
  history.state = { other: 1 };
  controller.onPopState();
  assert.equal(history.pushes, 2);
  assert.deepEqual(history.state.__sonicSaucepanModal.entry, active);
  history.state = { __sonicSaucepanModal: { session: "test", entry: second } };
  controller.onPopState();
  assert.deepEqual(closed, [active]);
  assert.deepEqual(restored, [second]);
  assert.equal(history.backs, 1);
});

test("reload discards stale modal marker; invalid restored entries are removed", () => {
  const history = fakeHistory({ other: 1, __sonicSaucepanModal: { session: "old", entry: { kind: "sheet" } } });
  const controller = createModalHistory({
    history, session: "new", current: () => null, close: () => assert.fail(),
    restore: () => false,
  });
  controller.initialize();
  assert.deepEqual(history.state, { other: 1 });
  assert.equal(history.backs, 1);
  controller.onPopState();
  history.state = { other: 2, __sonicSaucepanModal: { session: "new", entry: { kind: "node", nodeId: 4 } } };
  controller.onPopState();
  assert.deepEqual(history.state, { other: 2 });
  assert.deepEqual(appModalHistoryEntry({ settings: { showNodeTimingPanel: true }, nodeTimingModalNodeId: 7 }, "edit"), { kind: "node", trigger: "edit", nodeId: 7 });
});
