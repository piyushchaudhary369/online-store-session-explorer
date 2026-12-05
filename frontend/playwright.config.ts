import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright End-to-End configuration for Online Store Session Explorer.
 *
 * Dual `webServer` setup:
 * 1. Launches the FastAPI backend from the repository root (`cwd: ".."`),
 *    waiting for `/health` on 127.0.0.1:8000 with a 60s timeout so the one-time
 *    `joblib.load` (~7.2s) lifespan startup completes reliably.
 * 2. Launches the Vite dev server on 127.0.0.1:5173, which proxies `/api/*`
 *    requests to the FastAPI backend.
 */
const backendCommand =
  process.platform === "win32"
    ? ".\\.venv\\Scripts\\python.exe -m uvicorn backend.api.main:app --host 127.0.0.1 --port 8000"
    : "./.venv/bin/python -m uvicorn backend.api.main:app --host 127.0.0.1 --port 8000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    headless: true,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: backendCommand,
      cwd: "..",
      url: "http://127.0.0.1:8000/health",
      timeout: 60000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5173",
      url: "http://127.0.0.1:5173",
      timeout: 30000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
