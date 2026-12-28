import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";

test("production and opt-in Play builds emit distinct channel markers", async () => {
  for (const [mode, channel] of [["production", "self-built"], ["play-android", "android-play"]]) {
    const result = await build({
      mode,
      logLevel: "silent",
      build: { write: false },
    });
    const outputs = Array.isArray(result) ? result.flatMap((item) => item.output) : result.output;
    const marker = outputs.find((item) => item.type === "asset" && item.fileName === "build-channel.json");
    assert.ok(marker, `missing build channel for ${mode}`);
    assert.deepEqual(JSON.parse(marker.source.toString()), { channel });
  }
});
