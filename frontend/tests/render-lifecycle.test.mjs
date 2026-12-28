import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const source = await readFile(new URL("../src/render-lifecycle.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { bindStageKeyboard, captureRenderState, prepareRenderedShell, restoreRenderState } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

test("render preserves modal focus, scroll and background inert state", () => {
  const saved = { HTMLElement: globalThis.HTMLElement, HTMLInputElement: globalThis.HTMLInputElement, HTMLButtonElement: globalThis.HTMLButtonElement, document: globalThis.document };
  class Element {
    constructor() { this.dataset = {}; this.attributes = new Set(); }
    closest(selector) { return selector === ".settings-modal.open" ? this : null; }
    focus() { this.focused = true; }
    setAttribute(name) { this.attributes.add(name); }
    removeAttribute(name) { this.attributes.delete(name); }
  }
  class Input extends Element {}
  class Button extends Element {}
  Object.assign(globalThis, { HTMLElement: Element, HTMLInputElement: Input, HTMLButtonElement: Button });
  try {
    const active = new Element();
    active.dataset.focusKey = "midi";
    globalThis.document = { activeElement: active };
    const oldScroll = { scrollLeft: 21, scrollTop: 33 };
    const newScroll = { scrollLeft: 0, scrollTop: 0 };
    const background = new Element();
    const restored = new Element();
    const first = new Element();
    const panel = { contains: () => false, querySelector: () => first };
    let replaced = false;
    const root = {
      querySelector(selector) {
        return {
          ".graph-keyboard": { open: true }, ".rhythm-section": { open: true },
          ".workspace": background, ".settings-modal.open .settings-panel": panel,
          '.settings-modal.open [data-focus-key="midi"]': restored,
        }[selector] ?? null;
      },
      querySelectorAll: () => [replaced ? newScroll : oldScroll],
    };
    const snapshot = captureRenderState(root);
    assert.equal(snapshot.graphKeyboardOpen, true);
    replaced = true;
    prepareRenderedShell(root, snapshot.rhythmOpen, true);
    assert.ok(background.attributes.has("inert"));
    assert.equal(first.focused, true);
    restoreRenderState(root, snapshot, { anyModalOpen: true, closingModal: false, modalTriggerKey: null, onModalClosed: () => assert.fail(), tonePopoverOpen: false, selectedNodeId: 0 });
    assert.equal(restored.focused, true);
    assert.deepEqual(newScroll, { scrollLeft: 21, scrollTop: 33 });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test("render restores a fallback when a focused graph node disappears", () => {
  const oldButton = globalThis.HTMLButtonElement;
  const oldInput = globalThis.HTMLInputElement;
  globalThis.HTMLButtonElement = class {};
  globalThis.HTMLInputElement = class {};
  try {
    let focused = false;
    const root = {
      querySelectorAll: () => [],
      querySelector: (selector) => selector === '[data-focus-key="graph-node-2"]' ? { focus: () => { focused = true; } } : null,
    };
    const snapshot = { focusKey: "graph-node-1", focusWasInModal: false, scrollPositions: [], toneControlSetting: undefined, toneControlAction: undefined, toneInputDraft: null };
    restoreRenderState(root, snapshot, { anyModalOpen: false, closingModal: false, modalTriggerKey: null, onModalClosed: () => assert.fail(), tonePopoverOpen: false, selectedNodeId: 2 });
    assert.equal(focused, true);
  } finally {
    if (oldButton === undefined) delete globalThis.HTMLButtonElement; else globalThis.HTMLButtonElement = oldButton;
    if (oldInput === undefined) delete globalThis.HTMLInputElement; else globalThis.HTMLInputElement = oldInput;
  }
});

test("stage keyboard traps modal focus and closes the modal on Escape", () => {
  const previousDocument = globalThis.document;
  let handler;
  let closed = false;
  const first = { getClientRects: () => [1], matches: () => false, closest: () => null, focus: () => { globalThis.document.activeElement = first; } };
  const last = { getClientRects: () => [1], matches: () => false, closest: () => null, focus: () => { globalThis.document.activeElement = last; } };
  const panel = { querySelector: () => ({ click: () => { closed = true; } }), querySelectorAll: () => [first, last] };
  const shell = { addEventListener: (_, listener) => { handler = listener; }, querySelector: () => ({ querySelector: () => panel }) };
  globalThis.document = { activeElement: last };
  try {
    bindStageKeyboard(shell, { getState: () => assert.fail(), setState: () => assert.fail() }, () => assert.fail());
    let prevented = false;
    handler({ key: "Tab", shiftKey: false, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(globalThis.document.activeElement, first);
    handler({ key: "Tab", shiftKey: true, preventDefault: () => {} });
    assert.equal(globalThis.document.activeElement, last);
    handler({ key: "Escape", preventDefault: () => {} });
    assert.equal(closed, true);
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});

test("stage Escape exits full view or cancels adding without a modal", () => {
  let handler;
  let state = { graphFullView: true, chordPickerMode: "add" };
  let cancelled = false;
  const shell = { addEventListener: (_, listener) => { handler = listener; }, querySelector: () => null };
  bindStageKeyboard(shell, { getState: () => state, setState: (update) => { state = { ...state, ...update }; } }, () => { cancelled = true; });
  handler({ key: "Escape", preventDefault: () => {} });
  assert.equal(state.graphFullView, false);
  assert.equal(state.chordPickerMode, "change");
  state.chordPickerMode = "add";
  handler({ key: "Escape", preventDefault: () => {} });
  assert.equal(cancelled, true);
});
