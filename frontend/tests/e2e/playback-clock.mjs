export async function installPlaybackClock(page, bufferName) {
  await page.addInitScript((name) => {
    window[name] = [];
    Object.defineProperty(BaseAudioContext.prototype, "currentTime", {
      configurable: true,
      get: () => performance.now() / 1000,
    });
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({
        outputs: new Map([["keys", {
          id: "keys",
          name: "Test keys",
          send(data, timestamp) {
            const delay = Math.max(0, (timestamp ?? performance.now()) - performance.now());
            if (delay > 0) setTimeout(() => window[name].push(data), delay);
            else window[name].push(data);
          },
        }]]),
        onstatechange: null,
      }),
    });
  }, bufferName);
}
