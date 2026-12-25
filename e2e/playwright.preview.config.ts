// e2e/playwright.preview.config.ts — specs that render a dev-only preview page
// (packages/web/*-preview.html). Only the Vite dev server serves those pages, so
// they run here and not against the built twins of playwright.config.ts.
// Run: pnpm exec playwright test --config e2e/playwright.preview.config.ts
import { defineConfig, devices } from "@playwright/test"

const baseURL = "http://127.0.0.1:5199"

export default defineConfig({
  testDir: ".",
  testMatch: ["result-modal.spec.ts", "drop-pin-editor.spec.ts"],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  webServer: {
    command: "pnpm exec vite --host 127.0.0.1 --port 5199 --strictPort",
    cwd: "../packages/web",
    url: `${baseURL}/result-modal-preview.html`,
    // Never reuse: another worktree could be serving its own code there.
    reuseExistingServer: false,
    timeout: 120_000,
  },
  use: {
    baseURL,
    actionTimeout: 15_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
})
