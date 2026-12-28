import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/debug-footer.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { createDebugFooter } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

test("debug input retains draft and focus, submits once, and ignores empty input", () => {
  const logs = [];
  const controller = createDebugFooter({ getSettings: () => ({}), updateSettings: () => {}, appendDebugLog: (value) => logs.push(value) });
  const input = {
    value: "  hello  ", handlers: {},
    addEventListener(event, handler) { this.handlers[event] = handler; },
    focus() { this.focused = true; },
    setSelectionRange(start, end) { this.range = [start, end]; },
  };
  const form = { addEventListener(_event, handler) { this.submit = handler; } };
  const log = { scrollHeight: 40, scrollTop: 0 };
  const shell = {
    querySelector(selector) {
      return { "input[data-debug-input]": input, "form[data-debug-form]": form, "[data-debug-log]": log }[selector] ?? null;
    },
  };
  controller.captureInput(input);
  controller.bind(shell);
  assert.equal(controller.draft, "  hello  ");
  assert.equal(input.focused, true);
  assert.deepEqual(input.range, [9, 9]);
  assert.equal(log.scrollTop, 40);
  form.submit({ preventDefault() {} });
  assert.deepEqual(logs, ["[input] hello"]);
  assert.equal(controller.draft, "");
  assert.equal(input.value, "");
  form.submit({ preventDefault() {} });
  assert.equal(logs.length, 1);
});
