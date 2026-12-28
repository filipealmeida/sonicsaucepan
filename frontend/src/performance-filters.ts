import { PERFORMANCE_FILTER_TYPES, type PerformanceFilter } from "./synth-audio";

export function bindPerformanceFilters(
  panel: HTMLElement,
  setFilter: (type: PerformanceFilter, active: boolean, cutoff: number, resonance: number) => void,
  updateSummary: (active: string[]) => void,
): () => void {
  const activeFilters = new Map<PerformanceFilter, string>();
  const releases: Array<() => void> = [];
  const labels: Record<PerformanceFilter, string> = {
    lowpass: "Low-pass", highpass: "High-pass", bandpass: "Band-pass", notch: "Notch",
  };
  panel.querySelectorAll<HTMLDetailsElement>("[data-performance-filter]").forEach((section) => {
    const type = PERFORMANCE_FILTER_TYPES.find((filter) => filter === section.dataset.performanceFilter);
    const pad = section.querySelector<HTMLButtonElement>("[data-effect-pad]");
    const slider = section.querySelector<HTMLInputElement>("[data-filter-cutoff]");
    const latch = section.querySelector<HTMLInputElement>("[data-filter-latch]");
    if (!type || !pad || !slider || !latch) throw new Error("Incomplete performance filter controls");
    const resonanceSlider = section.querySelector<HTMLInputElement>("[data-filter-resonance]");
    const valueLabel = section.querySelector<HTMLElement>("[data-filter-value]");
    const resonanceLabel = section.querySelector<HTMLElement>("[data-filter-resonance-value]");
    const status = section.querySelector<HTMLElement>("[data-filter-status]");
    let activePointer: number | null = null;
    let activeKeyboard = false;
    const apply = (active: boolean) => {
      const value = Math.round(100 * Math.pow(120, Number(slider.value) / 100));
      const resonance = Number(resonanceSlider?.value ?? 1);
      if (valueLabel) valueLabel.textContent = String(value);
      if (resonanceLabel) resonanceLabel.textContent = String(resonance);
      if (status) status.textContent = `· ${active ? "On" : "Off"}`;
      slider.setAttribute("aria-valuetext", `${value} Hz`);
      if (active) activeFilters.set(type, labels[type]);
      else activeFilters.delete(type);
      updateSummary(PERFORMANCE_FILTER_TYPES.flatMap((filter) => {
        const label = activeFilters.get(filter);
        return label ? [label] : [];
      }));
      setFilter(type, active, value, resonance);
    };
    const release = () => {
      const pointer = activePointer;
      activePointer = null;
      activeKeyboard = false;
      latch.checked = false;
      if (pointer !== null && pad.hasPointerCapture(pointer)) pad.releasePointerCapture(pointer);
      apply(false);
    };
    releases.push(release);
    const move = (event: PointerEvent) => {
      const rect = pad.getBoundingClientRect();
      if (rect.width <= 0) return;
      slider.value = String(Math.round(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * 100));
      apply(true);
    };
    pad.addEventListener("pointerdown", (event) => {
      if (activePointer !== null || event.button !== 0) return;
      event.preventDefault();
      activePointer = event.pointerId;
      pad.setPointerCapture(event.pointerId);
      move(event);
    });
    pad.addEventListener("pointermove", (event) => {
      if (event.pointerId === activePointer) move(event);
    });
    const endPointer = (event: PointerEvent) => {
      if (event.pointerId !== activePointer) return;
      activePointer = null;
      if (event.type !== "pointerup") latch.checked = false;
      apply(activeKeyboard || latch.checked);
    };
    pad.addEventListener("pointerup", endPointer);
    pad.addEventListener("pointercancel", endPointer);
    pad.addEventListener("lostpointercapture", endPointer);
    pad.addEventListener("keydown", (event) => {
      if ((event.key !== " " && event.key !== "Enter") || event.repeat) return;
      event.preventDefault();
      activeKeyboard = true;
      apply(true);
    });
    pad.addEventListener("keyup", (event) => {
      if ((event.key !== " " && event.key !== "Enter") || !activeKeyboard) return;
      event.preventDefault();
      activeKeyboard = false;
      apply(activePointer !== null || latch.checked);
    });
    pad.addEventListener("blur", () => {
      if (activeKeyboard) release();
    });
    slider.addEventListener("input", () => apply(activePointer !== null || activeKeyboard || latch.checked));
    resonanceSlider?.addEventListener("input", () => apply(activePointer !== null || activeKeyboard || latch.checked));
    latch.addEventListener("change", () => apply(activePointer !== null || activeKeyboard || latch.checked));
    section.addEventListener("toggle", () => {
      if (!section.open && (activePointer !== null || activeKeyboard)) release();
    });
  });
  return () => releases.forEach((release) => release());
}
