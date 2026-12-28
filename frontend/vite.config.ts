import { defineConfig } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

export default defineConfig(({ mode }) => ({
  base: process.env.VITE_BASE ?? "./",
  plugins: [{
    name: "sonic-build-channel",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "build-channel.json",
        source: JSON.stringify({ channel: mode === "play-android" ? "android-play" : "self-built" }) + "\n",
      });
    },
  }],
  server: {
    fs: {
      allow: [repoRoot],
    },
  },
}));