import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/midi-ports.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { collectWebMidiPorts, normalizeMidiPortName, resolveMidiOutput } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("MIDI discovery normalizes names and resolves map-backed outputs", () => {
  const output = { id: "a", name: "  Keys  ", send() {} };
  const access = { outputs: new Map([["a", output]]) };
  assert.deepEqual(collectWebMidiPorts(access), [{ id: "a", name: "Keys" }]);
  assert.equal(resolveMidiOutput(access, "a"), output);
  assert.equal(resolveMidiOutput(access, "missing"), null);
  assert.equal(normalizeMidiPortName("  ", "b"), "MIDI b");
});

test("MIDI discovery supports values-only and forEach-only output collections", () => {
  const output = { id: "b", name: null, send() {} };
  const values = { outputs: { values: () => [output].values() } };
  const each = { outputs: { forEach: (callback) => callback(output) } };
  for (const access of [values, each]) {
    assert.deepEqual(collectWebMidiPorts(access), [{ id: "b", name: "MIDI b" }]);
    assert.equal(resolveMidiOutput(access, "b"), output);
  }
  assert.equal(resolveMidiOutput(null, "b"), null);
});
