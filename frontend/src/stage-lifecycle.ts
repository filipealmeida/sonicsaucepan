export function createStageLifecycle(options: {
  root: HTMLElement;
  createObserver: (callback: () => void) => Pick<ResizeObserver, "observe" | "disconnect">;
  updatePopover: () => void;
  redraw: (canvas: HTMLCanvasElement) => void;
}) {
  let resizeObserver: Pick<ResizeObserver, "observe" | "disconnect"> | null = null;

  function mount(canvas: HTMLCanvasElement): void {
    resizeObserver?.disconnect();
    resizeObserver = options.createObserver(() => {
      options.updatePopover();
      const currentCanvas = options.root.querySelector<HTMLCanvasElement>(".webgl-stage");
      if (!currentCanvas) return;
      options.redraw(currentCanvas);
    });
    resizeObserver.observe(canvas);
    options.redraw(canvas);
  }

  return {
    mount,
    dispose: () => resizeObserver?.disconnect(),
  };
}
