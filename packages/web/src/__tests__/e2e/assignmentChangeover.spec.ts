// A real service worker replaces an old one in Chromium. The test serves its own
// pages from 127.0.0.1, because Playwright routes cannot answer for a worker.
// From packages/web run playwright test --config src/__tests__/e2e/playwright.config.ts assignmentChangeover
import { readFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { fileURLToPath } from "node:url"
import { expect, test, type Page } from "@playwright/test"

const changeover = readFileSync(fileURLToPath(new URL("../../../public/assignment-changeover.js", import.meta.url)), "utf8")
// Takes over at once, as the generated worker does (skipWaiting, clientsClaim).
const base = (version: number) => `
  // ${version}
  self.skipWaiting()
  self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
  self.addEventListener("fetch", (event) => { if (event.request.mode === "navigate") event.respondWith(fetch(event.request)) })
`
let server: Server
let origin: string
let worker: string

test.beforeEach(async () => {
  server = createServer(({ url = "/" }, response) => {
    response.setHeader("Cache-Control", "no-store")
    if (url.endsWith(".js")) {
      response.setHeader("Content-Type", "text/javascript")
      response.end(url === "/sw.js" ? worker : changeover)
      return
    }
    response.setHeader("Content-Type", "text/html")
    response.end("<!doctype html><title>page</title><input>")
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterEach(() => new Promise((resolve) => server.close(resolve)))

/** Documents loaded in this window. The server would count more: Chromium may ask it and the worker at once. */
function countLoads(page: Page) {
  let count = 0
  page.on("load", () => { count += 1 })
  return () => count
}

const register = (page: Page) => page.evaluate(async () => {
  await navigator.serviceWorker.register("/sw.js")
  await navigator.serviceWorker.ready
  while (!navigator.serviceWorker.controller) await new Promise((resolve) => setTimeout(resolve, 20))
})

/** Fetches the new worker and waits until it is the only one. */
async function deploy(page: Page, source: string) {
  worker = source
  await page.evaluate(async () => {
    const registration = (await navigator.serviceWorker.getRegistration())!
    const before = registration.active
    await registration.update()
    while (registration.active === before || registration.active?.state !== "activated") {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  })
  await page.waitForTimeout(300)
}

const withChangeover = (version: number) => `importScripts("/assignment-changeover.js")\n${base(version)}`

test("an old assignment page reloads once when release 9 takes over", async ({ context }) => {
  worker = base(1)
  const [assignment, solo] = [await context.newPage(), await context.newPage()]
  const loads = [countLoads(assignment), countLoads(solo)]
  await assignment.goto(`${origin}/quizz/a/assignment/b`)
  await register(assignment)
  await solo.goto(`${origin}/quizz/a/solo`)
  expect(loads.map((count) => count())).toEqual([1, 1])

  await deploy(solo, withChangeover(2))
  await expect.poll(() => loads.map((count) => count())).toEqual([2, 1])

  await assignment.getByRole("textbox").fill("open attempt")
  await deploy(solo, withChangeover(3))
  expect(loads.map((count) => count())).toEqual([2, 1])
  await expect(assignment.getByRole("textbox")).toHaveValue("open attempt")
})

test("a phone without an older version is never reloaded", async ({ page }) => {
  worker = withChangeover(1)
  const loads = countLoads(page)
  await page.goto(`${origin}/quizz/a/assignment/b`)
  await register(page)
  await page.getByRole("textbox").fill("typing the PIN")
  await deploy(page, withChangeover(2))
  expect(loads()).toBe(1)
  await expect(page.getByRole("textbox")).toHaveValue("typing the PIN")
})
