import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

// Run from the repo root: npx vitest run --config web/vitest.config.ts
export default defineConfig({
  root: "web",
  plugins: [vue()],
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    restoreMocks: true,
    unstubGlobals: true,
  },
});
