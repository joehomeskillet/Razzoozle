// e2e/playwright.config.ts — Playwright E2E harness for answer-flow / twins.
// Twins (node/rust) run externally — no webServer. baseURL via E2E_BASE_URL.
import { defineConfig, devices } from "@playwright/test"

// No default: the specs sign in as admin and change data.
const baseURL = process.env.E2E_BASE_URL
if (!baseURL) {
  throw new Error("E2E_BASE_URL is required: the address of the test server, e.g. http://localhost:3012")
}

export default defineConfig({
  // Config lives in e2e/; specs are siblings of this file.
  testDir: ".",
  // Needs a Vite dev server instead of a twin: playwright.preview.config.ts.
  testIgnore: ["result-modal.spec.ts", "drop-pin-editor.spec.ts"],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  // No webServer: Orchestrator / ops start node|rust twins externally.
  use: {
    baseURL,
    // Playwright's default actionTimeout is 0 = INFINITE: a click on an
    // unmounting element (e.g. deadline-race answer vs question end) retries
    // forever and .catch() never fires. Bound it so races reject fast.
    actionTimeout: 15_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
})
