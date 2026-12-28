type AnimationCanvas = {
  getBoundingClientRect(): { width: number; height: number };
};

type GraphAnimationOptions<TCanvas extends AnimationCanvas, TLayout> = {
  getCanvas: () => TCanvas | null;
  buildLayout: (width: number, height: number) => TLayout;
  canSimulate: () => boolean;
  reducedMotion: () => boolean;
  stepForces: (layout: TLayout) => number;
  advanceViewport: (now: number) => boolean;
  hasActivePulses: (now: number) => boolean;
  hasActiveTransitions: (now: number) => boolean;
  paint: (canvas: TCanvas) => void;
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (id: number) => void;
  now: () => number;
};

export function createGraphAnimation<TCanvas extends AnimationCanvas, TLayout>(options: GraphAnimationOptions<TCanvas, TLayout>) {
  let frameId: number | null = null;
  let settled = false;

  function requestSceneFrame(): void {
    if (frameId === null) frameId = options.requestFrame(runFrame);
  }

  function wake(): void {
    settled = false;
    requestSceneFrame();
  }

  function runFrame(): void {
    frameId = null;
    const canvas = options.getCanvas();
    const rect = canvas?.getBoundingClientRect();
    if (!canvas || !rect || rect.width < 1 || rect.height < 1) return;

    const layout = options.buildLayout(rect.width, rect.height);
    const now = options.now();
    const reducedMotion = options.reducedMotion();
    const simulate = !settled && options.canSimulate() && !reducedMotion;
    const energy = simulate ? options.stepForces(layout) : 0;
    if (simulate && energy <= 0.05) settled = true;
    const viewportAnimating = options.advanceViewport(now);
    options.paint(canvas);
    if ((simulate && !settled) || viewportAnimating
      || (!reducedMotion && (options.hasActivePulses(now) || options.hasActiveTransitions(now)))) {
      requestSceneFrame();
    }
  }

  function dispose(): void {
    if (frameId !== null) options.cancelFrame(frameId);
    frameId = null;
  }

  return { requestSceneFrame, wake, dispose };
}
