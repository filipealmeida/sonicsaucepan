import type { AppSettings } from "./app-state";

export function createDebugFooter({ getSettings, updateSettings, appendDebugLog }: {
  getSettings: () => AppSettings;
  updateSettings: (patch: Partial<AppSettings>, status?: string) => void;
  appendDebugLog: (message: string) => void;
}) {
  let debugFooterDraft = "";
  let restoreDebugInputFocus = false;

  function bindDebugFooter(shell: HTMLElement): void {
    shell.querySelector<HTMLButtonElement>("button[data-debug-action='enable']")?.addEventListener("click", () => {
      updateSettings({ debugFooterEnabled: true, debugFooterCollapsed: false }, "Debug console enabled");
    });
    shell.querySelector<HTMLButtonElement>("button[data-debug-action='disable']")?.addEventListener("click", () => {
      updateSettings({ debugFooterEnabled: false }, "Debug console disabled");
    });
    shell.querySelector<HTMLButtonElement>("button[data-debug-action='collapse']")?.addEventListener("click", () => {
      const collapsed = !getSettings().debugFooterCollapsed;
      updateSettings({ debugFooterCollapsed: collapsed }, collapsed ? "Debug console collapsed" : "Debug console expanded");
    });

    const debugLog = shell.querySelector<HTMLElement>("[data-debug-log]");
    if (debugLog) {
      debugLog.scrollTop = debugLog.scrollHeight;
    }

    const input = shell.querySelector<HTMLInputElement>("input[data-debug-input]");
    if (input) {
      input.addEventListener("input", () => {
        debugFooterDraft = input.value;
      });

      input.addEventListener("focus", () => {
        restoreDebugInputFocus = true;
      });

      input.addEventListener("blur", () => {
        restoreDebugInputFocus = false;
        debugFooterDraft = input.value;
      });

      if (restoreDebugInputFocus) {
        input.focus();
        const cursor = input.value.length;
        input.setSelectionRange(cursor, cursor);
        restoreDebugInputFocus = false;
      }
    }

    const form = shell.querySelector<HTMLFormElement>("form[data-debug-form]");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = (input?.value ?? "").trim();
      if (!value) {
        return;
      }

      restoreDebugInputFocus = true;
      debugFooterDraft = "";
      appendDebugLog(`[input] ${value}`);
      if (input) {
        input.value = "";
      }
    });
  }

  function captureInput(input: HTMLInputElement): void {
    debugFooterDraft = input.value;
    restoreDebugInputFocus = true;
  }

  return { get draft() { return debugFooterDraft; }, bind: bindDebugFooter, captureInput };
}
