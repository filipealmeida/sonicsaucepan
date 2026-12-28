import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/screen-wake-lock.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { createScreenWakeLock } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

function makeLock() {
  const lock = new EventTarget();
  lock.releases = 0;
  lock.release = async () => { lock.releases++; lock.dispatchEvent(new Event("release")); };
  return lock;
}

test("playback requests a screen lock and releases it on stop", async () => {
  const lock = makeLock();
  const requests = [];
  const controller = createScreenWakeLock({ request: async (type) => { requests.push(type); return lock; } });
  controller.start();
  await Promise.resolve();
  assert.deepEqual(requests, ["screen"]);
  controller.stop();
  controller.stop();
  assert.equal(lock.releases, 1);
});

test("late requests are released without disturbing a newer playback session", async () => {
  const pending = [];
  const controller = createScreenWakeLock({ request: () => new Promise((resolve) => pending.push(resolve)) });
  controller.start();
  controller.stop();
  controller.start();
  const oldLock = makeLock();
  const newLock = makeLock();
  pending[1](newLock);
  await Promise.resolve();
  pending[0](oldLock);
  await Promise.resolve();
  assert.equal(oldLock.releases, 1);
  assert.equal(newLock.releases, 0);
  controller.stop();
  assert.equal(newLock.releases, 1);
});

test("a system-released lock is not released again on stop", async () => {
  const lock = makeLock();
  const controller = createScreenWakeLock({ request: async () => lock });
  controller.start();
  await Promise.resolve();
  await lock.release();
  controller.stop();
  assert.equal(lock.releases, 1);
});

test("unsupported and rejected wake locks do not interrupt playback", async () => {
  const unsupported = createScreenWakeLock(undefined);
  unsupported.start();
  unsupported.stop();

  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  try {
    const denied = createScreenWakeLock({ request: async () => { throw new Error("denied"); } });
    denied.start();
    await new Promise((resolve) => setImmediate(resolve));
    denied.stop();
    assert.match(warnings[0][0], /Request failed/);
  } finally {
    console.warn = originalWarn;
  }
});
