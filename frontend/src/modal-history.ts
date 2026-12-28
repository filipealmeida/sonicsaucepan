import type { AppState } from "./app-state";

export type ModalHistoryEntry = {
  kind: "settings" | "app" | "sound" | "effects" | "equalizer" | "loops" | "node" | "sheet" | "voicing" | "filters";
  trigger: string | null;
  nodeId?: number;
};

const MODAL_HISTORY_KEY = "__sonicSaucepanModal";

export function appModalHistoryEntry(state: AppState, trigger: string | null): ModalHistoryEntry | null {
  if (state.settings.showPanel) return { kind: "settings", trigger };
  if (state.settings.showAppMenuPanel) return { kind: "app", trigger };
  if (state.settings.showPerformPanel) return { kind: "sound", trigger };
  if (state.settings.showEffectsPanel) return { kind: "effects", trigger };
  if (state.settings.showEqualizerPanel) return { kind: "equalizer", trigger };
  if (state.settings.showSavedLoopsPanel) return { kind: "loops", trigger };
  if (state.settings.showNodeTimingPanel && state.nodeTimingModalNodeId !== null) {
    return { kind: "node", trigger, nodeId: state.nodeTimingModalNodeId };
  }
  return null;
}

export function createModalHistory(options: {
  history: History;
  session: string;
  current: () => ModalHistoryEntry | null;
  close: (entry: ModalHistoryEntry) => void;
  restore: (entry: ModalHistoryEntry) => boolean;
}) {
  const { history, session } = options;
  let applying = false;
  let closePending = false;

  function current(): ModalHistoryEntry | null {
    const marker = history.state?.[MODAL_HISTORY_KEY];
    return marker?.session === session ? marker.entry : null;
  }

  function replace(entry: ModalHistoryEntry | null): void {
    const state = { ...history.state };
    if (entry) state[MODAL_HISTORY_KEY] = { session, entry };
    else delete state[MODAL_HISTORY_KEY];
    history.replaceState(state, "");
  }

  function push(entry: ModalHistoryEntry): void {
    if (applying || closePending) return;
    history.pushState({ ...history.state, [MODAL_HISTORY_KEY]: { session, entry } }, "");
  }

  function close(kind: ModalHistoryEntry["kind"]): void {
    if (applying || closePending || current()?.kind !== kind) return;
    closePending = true;
    history.back();
  }

  function onPopState(): void {
    const target = current();
    const active = options.current();
    if (closePending) {
      closePending = false;
      if (active) {
        push(active);
        return;
      }
    }
    applying = true;
    try {
      if (active) options.close(active);
      if (target && !options.restore(target)) replace(null);
    } finally {
      applying = false;
    }
  }

  function sync(before: ModalHistoryEntry | null, after: ModalHistoryEntry | null): void {
    if (applying) return;
    if (!before && after) push(after);
    else if (before && !after) close(before.kind);
    else if (before?.kind === "node" && after?.kind === "node"
      && before.nodeId !== after.nodeId && current()?.kind === "node") replace(after);
  }

  function initialize(): void {
    if (history.state?.[MODAL_HISTORY_KEY]) {
      replace(null);
      closePending = true;
      history.back();
    }
  }

  return { push, close, sync, initialize, onPopState };
}
