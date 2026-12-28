import type { StoreApi } from "zustand/vanilla";
import type { AppState } from "./app-state";

const SCROLL_SELECTOR = ".workspace, .composer-panel, .steps-scroll, .chords-scroll, .settings-panel, .tone-popover, .graph-keyboard, .graph-keyboard-content";

type RenderSnapshot = {
  graphKeyboardOpen: boolean | undefined;
  rhythmOpen: boolean;
  toneControlSetting: string | undefined;
  toneControlAction: string | undefined;
  toneInputDraft: string | null;
  focusKey: string | undefined;
  focusWasInModal: boolean;
  scrollPositions: { left: number; top: number }[];
};

export function captureRenderState(root: HTMLElement): RenderSnapshot {
  const activeToneControl = document.activeElement instanceof HTMLElement && document.activeElement.closest(".tone-popover")
    ? document.activeElement
    : null;
  return {
    graphKeyboardOpen: root.querySelector<HTMLDetailsElement>(".graph-keyboard")?.open,
    rhythmOpen: root.querySelector<HTMLDetailsElement>(".rhythm-section")?.open ?? false,
    toneControlSetting: activeToneControl?.dataset.toneSetting,
    toneControlAction: activeToneControl?.dataset.toneAction,
    toneInputDraft: activeToneControl instanceof HTMLInputElement ? activeToneControl.value : null,
    focusKey: document.activeElement instanceof HTMLElement || (typeof SVGElement !== "undefined" && document.activeElement instanceof SVGElement)
      ? document.activeElement.dataset.focusKey : undefined,
    focusWasInModal: document.activeElement instanceof HTMLElement && !!document.activeElement.closest(".settings-modal.open"),
    scrollPositions: Array.from(root.querySelectorAll<HTMLElement>(SCROLL_SELECTOR)).map((element) => ({
      left: element.scrollLeft,
      top: element.scrollTop,
    })),
  };
}

export function updateTonePopoverHeight(root: HTMLElement): void {
  const popover = root.querySelector<HTMLElement>(".tone-popover");
  const panel = root.querySelector<HTMLElement>(".graph-panel");
  if (!popover || !panel) return;
  if (window.matchMedia("(max-width: 700px), (max-height: 500px)").matches) {
    const scale = popover.getBoundingClientRect().width / popover.offsetWidth || 1;
    const viewport = window.visualViewport;
    const visibleBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const transport = root.querySelector<HTMLElement>(".transport");
    const transportTop = transport?.getClientRects().length ? transport.getBoundingClientRect().top : visibleBottom;
    const bottom = Math.max(12, window.innerHeight - Math.min(visibleBottom, transportTop) + 8);
    popover.style.bottom = `${bottom / scale}px`;
    popover.style.maxHeight = `${Math.max(0, Math.min(visibleBottom, transportTop) - 20) / scale}px`;
    return;
  }
  popover.style.removeProperty("bottom");
  const available = panel.getBoundingClientRect().bottom - popover.getBoundingClientRect().top - 8;
  popover.style.maxHeight = `${Math.max(44, available)}px`;
}

export function prepareRenderedShell(root: HTMLElement, rhythmOpen: boolean, anyModalOpen: boolean): void {
  const rhythmSection = root.querySelector<HTMLDetailsElement>(".rhythm-section");
  if (rhythmSection) rhythmSection.open = rhythmOpen;
  updateTonePopoverHeight(root);
  const bgElements = [
    root.querySelector<HTMLElement>(".webgl-stage"),
    root.querySelector<HTMLElement>(".overlay"),
    root.querySelector<HTMLElement>(".corner-controls"),
    root.querySelector<HTMLElement>(".debug-footer"),
    root.querySelector<HTMLElement>(".app-header"),
    root.querySelector<HTMLElement>(".workspace"),
    root.querySelector<HTMLElement>(".voicing-panel"),
    root.querySelector<HTMLElement>(".transport"),
  ];
  for (const element of bgElements) {
    if (!element) continue;
    if (anyModalOpen) element.setAttribute("inert", "");
    else element.removeAttribute("inert");
  }
  if (anyModalOpen) {
    const openPanel = root.querySelector<HTMLElement>(".settings-modal.open .settings-panel");
    if (openPanel && !openPanel.contains(document.activeElement)) {
      const first = openPanel.querySelector<HTMLElement>("button,input,select,[tabindex]");
      (first ?? openPanel).focus();
    }
  }
}

export function restoreRenderState(root: HTMLElement, snapshot: RenderSnapshot, options: {
  anyModalOpen: boolean;
  closingModal: boolean;
  modalTriggerKey: string | null;
  onModalClosed: () => void;
  tonePopoverOpen: boolean;
  selectedNodeId: number;
}): void {
  root.querySelectorAll<HTMLElement>(SCROLL_SELECTOR).forEach((element, index) => {
    element.scrollLeft = snapshot.scrollPositions[index]?.left ?? 0;
    element.scrollTop = snapshot.scrollPositions[index]?.top ?? 0;
  });
  if (options.anyModalOpen && snapshot.focusWasInModal && snapshot.focusKey) {
    root.querySelector<HTMLElement>(`.settings-modal.open [data-focus-key="${snapshot.focusKey}"]`)?.focus({ preventScroll: true });
  } else if (!options.anyModalOpen) {
    const key = options.closingModal ? options.modalTriggerKey : snapshot.focusKey;
    if (key) {
      const target = Array.from(root.querySelectorAll<HTMLElement>("[data-focus-key]"))
        .find((element) => element.dataset.focusKey === key);
      if (key === "graph-remove" && target instanceof HTMLButtonElement && target.disabled) {
        root.querySelector<HTMLElement>("[data-focus-key='graph-add']")?.focus({ preventScroll: true });
      } else if (target instanceof HTMLButtonElement && target.disabled && (key === "graph-undo" || key === "graph-redo")) {
        root.querySelector<HTMLElement>(`[data-focus-key='${key === "graph-undo" ? "graph-redo" : "graph-undo"}']:not(:disabled)`)?.focus({ preventScroll: true });
      } else if (!target && (key.startsWith("graph-node-") || key.startsWith("graph-family-") || key.startsWith("graph-chord-") || key === "graph-picker")) {
        const fallback = root.querySelector<HTMLElement>(`[data-focus-key="graph-node-${options.selectedNodeId}"]`)
          ?? root.querySelector<HTMLElement>("[data-focus-key='graph-keyboard']");
        fallback?.focus({ preventScroll: true });
      } else if (!target && key === "style-recovery") {
        root.querySelector<HTMLElement>("[data-focus-key='graph-keyboard']")?.focus({ preventScroll: true });
      } else {
        target?.focus({ preventScroll: true });
      }


    }
    if (options.closingModal) options.onModalClosed();
    if (options.tonePopoverOpen && (snapshot.toneControlSetting || snapshot.toneControlAction)) {
      const selector = snapshot.toneControlSetting
        ? `[data-tone-setting="${snapshot.toneControlSetting}"]`
        : `[data-tone-action="${snapshot.toneControlAction}"]`;
      const control = root.querySelector<HTMLElement>(selector);
      if (control instanceof HTMLInputElement && snapshot.toneInputDraft !== null) control.value = snapshot.toneInputDraft;
      control?.focus({ preventScroll: true });
    }
  }
}


export function bindStageKeyboard(
  shell: HTMLElement,
  store: Pick<StoreApi<AppState>, "getState" | "setState">,
  cancelAdd: () => void,
): void {
  shell.addEventListener("keydown", (event) => {
    const modal = shell.querySelector<HTMLElement>(".settings-modal.open");
    const panel = modal?.querySelector<HTMLElement>(".settings-panel");
    if (!panel) {
      if (event.key === "Escape") {
        if (shell.querySelector(".tone-popover")) return;
        const state = store.getState();
        if (state.graphFullView) {
          event.preventDefault();
          store.setState({
            graphFullView: false,
            graphLoopOnly: false,
            expandedNodeId: null,
            chordFanVisible: false,
            chordPickerMode: "change",
          });
        } else if (state.chordPickerMode !== "change") {
          event.preventDefault();
          cancelAdd();
        }
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      panel.querySelector<HTMLButtonElement>(".settings-close")?.click();
      return;
    }
    if (event.key !== "Tab") return;
    const controls = Array.from(panel.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex='-1'])"))
      .filter((element) => element.getClientRects().length > 0
        && (element.matches("summary") || !element.closest("details:not([open])")));
    if (!controls.length) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}
