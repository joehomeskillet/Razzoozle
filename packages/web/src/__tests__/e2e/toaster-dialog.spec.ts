import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const entry = "toaster-dialog-fixture"
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const ORIGIN = "https://toaster-console.invalid"

type Served = { contentType: string; body: string | Buffer }
type Box = { x: number; y: number; width: number; height: number }

const files = new Map<string, Served>()

declare global {
  interface Window {
    __showNotice: () => void
    __hit: string
  }
}

const SOCKET_STUB = `
import { createContext, useContext, useEffect } from "react"
export const SocketContext = createContext(undefined)
export function useSocket() { return useContext(SocketContext) }
export function useEvent(event, handler) {
  const value = useSocket()
  const socket = value && value.socket
  useEffect(() => {
    if (!socket || typeof socket.on !== "function") return undefined
    socket.on(event, handler)
    return () => {
      if (typeof socket.off === "function") socket.off(event, handler)
    }
  }, [socket, event, handler])
}
export function useClockSync() {}
export function getClientId() { return "e2e" }
export function getGameBackend() { return "rust" }
export function revokeSession() { return Promise.resolve(false) }
export function SocketProvider({ children }) { return children }
export const socketClient = {
  connected: true,
  on() { return this },
  off() { return this },
  emit() { return this },
  timeout() { return { emit() {} } },
}
`

function isSocketModule(id: string) {
  const normalized = id.split("?")[0] ?? id
  return (
    normalized === "@razzoozle/web/features/game/contexts/socket-context" ||
    normalized.endsWith("/features/game/contexts/socket-context") ||
    normalized.endsWith("/features/game/contexts/socket-context.tsx")
  )
}

test.describe("real manager routes", () => {
  test.describe.configure({ timeout: 60_000 })

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    const bundle = await build({
      root: at("../../../"),
      configFile: false,
      envDir: false,
      logLevel: "error",
      resolve: {
        alias: {
          "@razzoozle/web": at("../.."),
          "@razzoozle/common": at("../../../../common/src"),
        },
      },
      plugins: [
        tailwindcss(),
        {
          name: "stub-socket",
          enforce: "pre",
          resolveId(id) {
            if (isSocketModule(id)) return "\0stub-socket"
          },
          load(id) {
            if (id === "\0stub-socket") return SOCKET_STUB
          },
        },
      ],
      build: {
        write: false,
        target: "esnext",
        cssTarget: ["chrome100", "ios16.0"],
        cssCodeSplit: false,
        rolldownOptions: { input: at("toaster-console.entry.tsx") },
      },
    })
    if (!("output" in bundle)) throw new Error("Expected one in-memory build")
    const tags: string[] = []
    for (const file of bundle.output) {
      const css = file.fileName.endsWith(".css")
      if (file.type === "chunk" && file.isEntry) {
        tags.push(`<script type="module" src="/${file.fileName}"></script>`)
      }
      if (css) tags.push(`<link rel="stylesheet" href="/${file.fileName}">`)
      const source = file.type === "chunk" ? file.code : file.source
      files.set(`/${file.fileName}`, {
        contentType: file.type === "chunk" ? "text/javascript" : css ? "text/css" : "application/octet-stream",
        body: typeof source === "string" ? source : Buffer.from(source),
      })
    }
    files.set("/", {
      contentType: "text/html",
      body: `<!doctype html><html lang="de" data-surface="console"><head><meta name="viewport" content="width=device-width">${tags.join("")}</head><body><div id="root"></div></body></html>`,
    })
  })

  async function openRoute(page: Page, path: string, viewport: { width: number; height: number }) {
    await page.setViewportSize(viewport)
    page.on("pageerror", (error) => {
      console.error("PAGEERROR:", error)
    })
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== ORIGIN) return route.abort()
      if (url.pathname.startsWith("/api/")) {
        const body = url.pathname === "/api/users" ? "[]" : "{}"
        return route.fulfill({ contentType: "application/json", body })
      }
      const file = url.pathname.startsWith("/manager/") ? files.get("/") : files.get(url.pathname)
      return file ? route.fulfill(file) : route.fulfill({ status: 404, body: url.pathname })
    })
    await page.goto(`${ORIGIN}${path}`)
    await page.waitForFunction(() => typeof window.__showNotice === "function")
  }

  async function showNotice(page: Page): Promise<Box> {
    await page.evaluate(() => window.__showNotice())
    const first = page.getByText("Erste Zeile der kurzen Meldung", { exact: true })
    const second = page.getByText("Zweite Zeile der kurzen Meldung", { exact: true })
    await expect(first).toBeVisible()
    await expect(second).toBeVisible()

    const bar = page.locator("#console-toast").locator("xpath=../..")
    await expect.poll(async () => {
      const box = await bar.boundingBox()
      const viewport = page.viewportSize()
      if (!box || !viewport) return -1
      return Math.round(viewport.height - box.y - box.height)
    }).toBe(85)
    const box = await bar.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.height).toBeGreaterThanOrEqual(48)
    const firstBox = await first.boundingBox()
    const secondBox = await second.boundingBox()
    expect(firstBox).not.toBeNull()
    expect(secondBox).not.toBeNull()
    if (!firstBox || !secondBox) return box!
    expect(secondBox.y).toBeGreaterThanOrEqual(firstBox.y + firstBox.height / 2)
    return box!
  }

  async function clickUnderNotice(page: Page) {
    const box = await page.locator("#console-toast").locator("xpath=../..").boundingBox()
    expect(box).not.toBeNull()
    if (!box) return
    await page.evaluate(() => {
      window.__hit = ""
      document.addEventListener(
        "click",
        (event) => {
          const toast = document.getElementById("console-toast")
          const live = toast?.closest("[aria-live]")
          const target = event.target
          window.__hit = target instanceof Node && live?.contains(target) ? "toast" : "page"
        },
        { capture: true, once: true },
      )
    })
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(() => page.evaluate(() => window.__hit)).toBe("page")
  }

  function overlaps(a: Box, b: Box) {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  }

  async function boxOf(page: Page, locator: Locator): Promise<Box> {
    const box = await locator.boundingBox()
    const viewport = page.viewportSize()
    expect(box).not.toBeNull()
    expect(viewport).not.toBeNull()
    if (!box || !viewport) throw new Error("missing box")
    expect(box.x).toBeGreaterThanOrEqual(-0.5)
    expect(box.y).toBeGreaterThanOrEqual(-0.5)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5)
    return box
  }

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1366, height: 768 },
  ]) {
    test(`users workspace keeps the notice and the M dialog row at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await openRoute(page, "/manager/config/users", viewport)
      await expect(page.getByTestId("users-create-btn")).toBeVisible()
      const notice = await showNotice(page)
      await expect(page.getByTestId("console-action-footer-host")).toBeHidden()
      expect(overlaps(notice, await boxOf(page, page.getByTestId("users-create-btn")))).toBe(false)
      await clickUnderNotice(page)

      await page.getByTestId("users-create-btn").click()
      const dialog = page.getByRole("dialog", { name: "Neuen Benutzer anlegen" })
      await expect(dialog).toBeVisible()
      await expect(dialog).toHaveClass(/dialog-m/)
      const overDialog = await showNotice(page)
      const cancel = await boxOf(page, dialog.getByRole("button", { name: "Abbrechen" }))
      const create = await boxOf(page, dialog.getByRole("button", { name: "Erstellen" }))
      expect(cancel.y).toBeLessThan(create.y + create.height)
      expect(create.y).toBeLessThan(cancel.y + cancel.height)
      expect(overlaps(overDialog, cancel)).toBe(false)
      expect(overlaps(overDialog, create)).toBe(false)
      await expect(dialog).toHaveCSS("transform", "none")
      await dialog.getByRole("button", { name: "Abbrechen" }).click()
      await expect(dialog).toBeHidden()
    })

    test(`empty results route keeps the notice tappable at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await openRoute(page, "/manager/config/results", viewport)
      await expect(page.getByRole("heading", { name: "Ergebnisse" })).toBeVisible()
      await expect(page.getByTestId("console-action-footer-host")).toBeHidden()
      await showNotice(page)
      await clickUnderNotice(page)
    })
  }
})

// The app's Toaster next to a real Radix dialog: opening it hides the rest of
// the page from assistive technology.
test("announces a toast once while a dialog is open", async ({ page }) => {
  const bundle = await build({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
      },
    },
    plugins: [
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry) return `\0${entry}`
        },
        load(id) {
          if (id !== `\0${entry}`) return
          return `
          import { createElement, Fragment, useState } from "react"
          import { createRoot } from "react-dom/client"
          import toast from "react-hot-toast"
          import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
          import Toaster from "@razzoozle/web/components/Toaster"

          const App = () => {
            const [open, setOpen] = useState(false)
            return createElement(Fragment, null,
              createElement("button", { onClick: () => setOpen(true) }, "Open"),
              createElement(DialogPanel, { open, onOpenChange: setOpen, titleId: "title", title: "Dialog" },
                createElement("button", { onClick: () => toast.error("Save failed") }, "Save")),
              createElement(Toaster))
          }
          createRoot(document.getElementById("root")).render(createElement(App))
        `
        },
      },
    ],
    build: {
      write: false,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle) || bundle.output[0]?.type !== "chunk") {
    throw new Error("Expected a JavaScript bundle for the toaster fixture")
  }

  await page.route("https://toaster-fixture.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  )
  await page.goto("https://toaster-fixture.invalid/")
  await page.addScriptTag({ type: "module", content: bundle.output[0].code })
  const open = page.getByText("Open", { exact: true })
  await open.click()
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click()

  const message = page.getByText("Save failed", { exact: true })
  await expect(message).toBeVisible()
  // The page behind the dialog is hidden, the toast is not.
  await expect(open.and(page.locator("[aria-hidden=true] *, [aria-hidden=true]"))).toHaveCount(1)
  expect(
    await message.evaluate((element) => {
      const regions = []
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (node.getAttribute("aria-hidden") === "true") return "hidden"
        if (node.hasAttribute("aria-live") || node.role === "status") {
          regions.push(node.getAttribute("aria-live"))
        }
      }
      return regions
    }),
  ).toEqual(["polite"])
})
