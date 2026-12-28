import type { AppSettings, VoicingSettings } from "./app-state";
import { DEFAULT_BASS_VOICING, DEFAULT_CHORD_VOICING, midiNoteName } from "./chord-playback";

type Part = "chord" | "bass";
const keyFor = (part: Part) => part === "chord" ? "chordVoicing" : "bassVoicing";
const defaultsFor = (part: Part) => part === "chord" ? DEFAULT_CHORD_VOICING : DEFAULT_BASS_VOICING;
const limitFor = (part: Part) => part === "chord" ? 116 : 104;
const current = (settings: AppSettings, part: Part) => settings[keyFor(part)] ?? defaultsFor(part);
const valueFor = (voicing: VoicingSettings) => voicing.mode === "note" ? voicing.pointer : voicing.octaves;
const valueText = (voicing: VoicingSettings) => voicing.mode === "note"
  ? midiNoteName(voicing.pointer)
  : `${voicing.octaves > 0 ? "+" : ""}${voicing.octaves} octaves`;

export function buildVoicingControl(part: Part, settings: AppSettings): string {
  const voicing = current(settings, part);
  const label = part === "chord" ? "Chord" : "Bass";
  const max = voicing.mode === "note" ? limitFor(part) : 10;
  const min = voicing.mode === "note" ? 0 : -10;
  return `<section class="voicing-control" data-voicing-control="${part}" aria-label="${label} voicing">
    <label class="settings-field"><span>${label} voicing</span>
      <select data-voicing-mode="${part}" data-focus-key="voicing-${part}-mode" aria-label="${label} voicing mode">
        <option value="octave" ${voicing.mode === "octave" ? "selected" : ""}>Octave shift</option>
        <option value="note" ${voicing.mode === "note" ? "selected" : ""}>Starting note</option>
      </select>
    </label>
    <div class="voicing-dial-row">
      <button type="button" class="voicing-step" data-voicing-step="${part}" data-direction="-1" data-focus-key="voicing-${part}-lower" aria-label="Lower ${label.toLowerCase()} voicing">−</button>
      <div class="voicing-dial" data-voicing-dial="${part}" data-focus-key="voicing-${part}-dial" role="slider" tabindex="0" aria-label="${label} voicing dial"
        aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${valueFor(voicing)}" aria-valuetext="${valueText(voicing)}"
        style="--dial-angle:${valueFor(voicing) * 30}deg"><span class="voicing-pointer"></span></div>
      <button type="button" class="voicing-step" data-voicing-step="${part}" data-direction="1" data-focus-key="voicing-${part}-raise" aria-label="Raise ${label.toLowerCase()} voicing">+</button>
      <output data-voicing-value="${part}">${valueText(voicing)}</output>
    </div>
    <label class="voicing-range"><span class="sr-only">${label} voicing slider</span><input type="range" min="${min}" max="${max}" step="1" value="${valueFor(voicing)}" data-voicing-range="${part}" data-focus-key="voicing-${part}-range" aria-label="${label} voicing slider" aria-valuetext="${valueText(voicing)}"></label>
    <p class="voicing-result" data-voicing-result="${part}">No ${part} notes scheduled yet.</p>
  </section>`;
}

export function patchVoicingControls(root: ParentNode, settings: AppSettings): void {
  for (const part of ["chord", "bass"] as const) {
    const voicing = current(settings, part);
    const mode = root.querySelector<HTMLSelectElement>(`[data-voicing-mode="${part}"]`);
    if (mode) mode.value = voicing.mode;
    const dial = root.querySelector<HTMLElement>(`[data-voicing-dial="${part}"]`);
    if (dial) {
      dial.setAttribute("aria-valuemin", String(voicing.mode === "note" ? 0 : -10));
      dial.setAttribute("aria-valuemax", String(voicing.mode === "note" ? limitFor(part) : 10));
      dial.setAttribute("aria-valuenow", String(valueFor(voicing)));
      dial.setAttribute("aria-valuetext", valueText(voicing));
      dial.style.setProperty("--dial-angle", `${valueFor(voicing) * 30}deg`);
    }
    const output = root.querySelector<HTMLOutputElement>(`[data-voicing-value="${part}"]`);
    if (output) output.textContent = valueText(voicing);
    const range = root.querySelector<HTMLInputElement>(`[data-voicing-range="${part}"]`);
    if (range) {
      range.min = String(voicing.mode === "note" ? 0 : -10);
      range.max = String(voicing.mode === "note" ? limitFor(part) : 10);
      range.value = String(valueFor(voicing));
      range.setAttribute("aria-valuetext", valueText(voicing));
    }
  }
}

export function bindVoicingControls(root: ParentNode, getSettings: () => AppSettings, updateSettings: (patch: Partial<AppSettings>, status?: string) => void): void {
  for (const part of ["chord", "bass"] as const) {
    const key = keyFor(part);
    const mode = root.querySelector<HTMLSelectElement>(`[data-voicing-mode="${part}"]`);
    mode?.addEventListener("change", () => {
      if (mode.value !== "note" && mode.value !== "octave") return;
      updateSettings({ [key]: { ...current(getSettings(), part), mode: mode.value } });
    });
    const setValue = (requested: number) => {
      const voicing = current(getSettings(), part);
      const value = valueFor(voicing);
      const next = Math.max(voicing.mode === "note" ? 0 : -10, Math.min(voicing.mode === "note" ? limitFor(part) : 10, requested));
      if (next === value) return;
      updateSettings({ [key]: { ...voicing, [voicing.mode === "note" ? "pointer" : "octaves"]: next } });
    };
    const change = (delta: number) => setValue(valueFor(current(getSettings(), part)) + delta);
    const range = root.querySelector<HTMLInputElement>(`[data-voicing-range="${part}"]`);
    range?.addEventListener("input", () => setValue(Number(range.value)));
    root.querySelectorAll<HTMLButtonElement>(`[data-voicing-step="${part}"]`).forEach((button) => {
      button.addEventListener("click", () => change(button.dataset.direction === "1" ? 1 : -1));
    });
    const dial = root.querySelector<HTMLElement>(`[data-voicing-dial="${part}"]`);
    dial?.addEventListener("keydown", (event) => {
      if (!["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].includes(event.key)) return;
      event.preventDefault();
      change(event.key === "ArrowUp" || event.key === "ArrowRight" ? 1 : -1);
    });
    let activePointer: number | null = null;
    let previousAngle = 0;
    let turns = 0;
    let appliedSteps = 0;
    const angle = (event: PointerEvent) => {
      const rect = dial!.getBoundingClientRect();
      return Math.atan2(event.clientX - rect.left - rect.width / 2, rect.top + rect.height / 2 - event.clientY);
    };
    dial?.addEventListener("pointerdown", (event) => {
      if (activePointer !== null || event.button !== 0) return;
      event.preventDefault();
      dial.focus({ preventScroll: true });
      activePointer = event.pointerId;
      previousAngle = angle(event);
      turns = 0;
      appliedSteps = 0;
      dial.setPointerCapture(event.pointerId);
    });
    dial?.addEventListener("pointermove", (event) => {
      if (event.pointerId !== activePointer) return;
      const nextAngle = angle(event);
      let delta = nextAngle - previousAngle;
      if (delta > Math.PI) delta -= 2 * Math.PI;
      if (delta < -Math.PI) delta += 2 * Math.PI;
      previousAngle = nextAngle;
      turns += delta / (Math.PI / 6);
      const steps = Math.round(turns);
      if (steps !== appliedSteps) {
        change(steps - appliedSteps);
        appliedSteps = steps;
      }
    });
    const end = (event: PointerEvent) => {
      if (event.pointerId === activePointer) activePointer = null;
    };
    dial?.addEventListener("pointerup", end);
    dial?.addEventListener("pointercancel", end);
    dial?.addEventListener("lostpointercapture", end);
  }
}
