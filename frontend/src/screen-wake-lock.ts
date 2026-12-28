export function createScreenWakeLock(wakeLock: WakeLock | undefined) {
  let sentinel: WakeLockSentinel | null = null;
  let generation = 0;

  function release(lock: WakeLockSentinel): void {
    void lock.release().catch((error: unknown) => console.warn("[screen wake lock] Release failed:", error));
  }

  function start(): void {
    const requestGeneration = ++generation;
    if (!wakeLock) return;
    void wakeLock.request("screen").then((lock) => {
      if (requestGeneration !== generation) {
        release(lock);
        return;
      }
      sentinel = lock;
      lock.addEventListener("release", () => {
        if (sentinel === lock) sentinel = null;
      });
    }).catch((error: unknown) => console.warn("[screen wake lock] Request failed:", error));
  }

  function stop(): void {
    generation += 1;
    if (sentinel) {
      release(sentinel);
      sentinel = null;
    }
  }

  return { start, stop };
}
