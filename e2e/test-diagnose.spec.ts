import { test, expect } from "@playwright/test"

test("diagnose login issue", async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  
  // Add request/response logging
  page.on("response", (resp) => {
    if (resp.url().includes("login")) {
      console.log(`[RESPONSE] ${resp.url()} → ${resp.status()}`)
    }
  })
  
  console.log(`[ENV] E2E_BASE_URL: ${process.env.E2E_BASE_URL}`)
  console.log(`[ENV] E2E_USER: ${process.env.E2E_USER}`)
  console.log(`[ENV] E2E_PW: ${process.env.E2E_PW?.slice(0,5)}***`)
  
  // playwright.config.ts refuses to start without it.
  const baseUrl = process.env.E2E_BASE_URL!
  await page.goto(baseUrl + "/manager")
  
  const username = await page.getByTestId("login-username").inputValue()
  console.log(`[FORM] Initial username field value: "${username}"`)
  
  await page.getByTestId("login-username").fill("e2e-runner")
  await page.getByTestId("login-password").fill(process.env.E2E_PW!)
  
  const usernameBeforeSubmit = await page.getByTestId("login-username").inputValue()
  console.log(`[FORM] Before submit: username="${usernameBeforeSubmit}"`)
  
  await page.getByTestId("login-submit").click()
  
  // Wait a bit and check state
  await page.waitForTimeout(2000)
  
  const isVisible = await page.getByTestId("login-username").isVisible().catch(() => false)
  const inputValue = await page.getByTestId("login-username").inputValue().catch(() => "N/A")
  const url = page.url()
  
  console.log(`[AFTER-SUBMIT] URL: ${url}`)
  console.log(`[AFTER-SUBMIT] login-username visible: ${isVisible}`)
  console.log(`[AFTER-SUBMIT] login-username value: "${inputValue}"`)
  
  // Try waiting for detach with more logging
  try {
    await page.getByTestId("login-username").waitFor({ state: "detached", timeout: 5000 })
    console.log("[SUCCESS] Input detached!")
  } catch (e) {
    console.log(`[FAILED] Timeout waiting for detach: ${String(e).slice(0, 100)}`)
    await page.screenshot({ path: "/tmp/diag-login-error.png" })
  }
  
  await ctx.close()
})
