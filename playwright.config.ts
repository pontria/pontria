import { defineConfig } from "@playwright/test";

const port = 31470;
const url = `http://127.0.0.1:${port}/api/v1/health/live`;

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: new URL(url).origin },
  webServer: {
    command: `pnpm --filter @ha-manager/web start --hostname 127.0.0.1 --port ${port}`,
    url,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
