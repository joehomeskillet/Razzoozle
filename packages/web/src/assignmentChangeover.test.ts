// Runs the script that vite.config.ts imports into the service worker.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import { expect, it, vi } from "vitest"

const script = readFileSync(join(__dirname, "../public/assignment-changeover.js"), "utf8")

/** One browser: its caches and windows outlive the workers. */
function browser(paths: string[]) {
  const cacheNames = new Set<string>()
  const windows = paths.map((path) => ({
    url: `https://example.test${path}`,
    // Never settles: a reloaded page waits until its worker is active.
    navigate: vi.fn(() => new Promise(() => {})),
  }))
  let active: object | null = null
  const caches = {
    has: async (name: string) => cacheNames.has(name),
    open: async (name: string) => void cacheNames.add(name),
  }
  /** Installs and activates a worker as the browser does, including waitUntil. */
  async function deploy(source = script) {
    const listeners: Record<string, ((event: object) => void)[]> = {}
    const worker = {
      registration: { get active() { return active } },
      clients: { matchAll: async ({ type }: { type: string }) => (type === "window" ? windows : []) },
      addEventListener: (type: string, listener: (event: object) => void) => (listeners[type] ??= []).push(listener),
    }
    runInNewContext(source, { self: worker, caches, URL })
    for (const type of ["install", "activate"]) {
      const pending: unknown[] = []
      for (const listener of listeners[type] ?? []) listener({ waitUntil: (work: unknown) => pending.push(work) })
      await Promise.all(pending)
      if (type === "install") active = worker
    }
  }
  return { deploy, reloads: () => windows.map(({ navigate }) => navigate.mock.calls.length) }
}

const PAGES = ["/quizz/a/assignment/b", "/quizz/a/solo", "/party/1", "/", "/quizz/a/assignment/c?x=1"]

it("reloads the assignment pages of an old version once", async () => {
  const { deploy, reloads } = browser(PAGES)
  await deploy("") // 8.x
  expect(reloads()).toEqual([0, 0, 0, 0, 0])
  await deploy()
  expect(reloads()).toEqual([1, 0, 0, 0, 1])

  // From now on the page decides itself, so an open attempt is safe.
  await deploy()
  await deploy()
  expect(reloads()).toEqual([1, 0, 0, 0, 1])
})

it("never interrupts a child on a phone that had no version before", async () => {
  const { deploy, reloads } = browser(PAGES)
  await deploy()
  await deploy()
  expect(reloads()).toEqual([0, 0, 0, 0, 0])
})
