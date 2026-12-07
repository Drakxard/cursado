import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Use the compiled client so dependency optimization cannot reload a live test.
export default defineConfig({
  ...base,
  testMatch: "branches.spec.ts",
  workers: 1,
  timeout: 60_000,
  retries: 0,
  use: { ...base.use, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    {
      command: "pnpm --filter @komuboard/worker dev",
      url: "http://127.0.0.1:8787/health",
      timeout: 120_000,
      reuseExistingServer: false,
      env: { WRANGLER_SEND_METRICS: "false" },
    },
    {
      command: "pnpm --filter @komuboard/client-web preview",
      url: "http://127.0.0.1:5173",
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
