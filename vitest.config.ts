import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [cloudflareTest({
    wrangler: { configPath: "./wrangler.jsonc" },
    miniflare: { bindings: { STATS_KEY: "test key" } },
  })],
  // The browser tests in e2e/ run with Playwright instead.
  test: { include: ["test/**/*.test.ts"] },
});
