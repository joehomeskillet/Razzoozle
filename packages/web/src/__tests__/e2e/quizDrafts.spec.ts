// Browser drafts in the quiz list with the real dialog, real Web Locks and two
// tabs on one storage: deleting, resuming, focus and the status line.
// playwright test --config packages/web/src/__tests__/e2e/playwright.config.ts quizDrafts
import { fileURLToPath } from "node:url"

import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

import deCommon from "../../locales/de/common.json" with { type: "json" }
import de from "../../locales/de/quizz.json" with { type: "json" }

const WEB_ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const FIXTURE = "https://quiz-drafts-fixture.invalid/"
const ENTRY = "quiz-drafts-fixture"
let js = ""
let css = ""

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: WEB_ROOT,
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": ENTRY,
        "@tanstack/react-router": ENTRY,
        "@razzoozle/web": fileURLToPath(new URL("../../", import.meta.url)),
        "@razzoozle/common": fileURLToPath(new URL("../../../../common/src", import.meta.url)),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: ENTRY,
        enforce: "pre",
        resolveId(id) {
          if (id === ENTRY) return `\0${ENTRY}`
        },
        load(id) {
          if (id !== `\0${ENTRY}`) return
          return `
            import "@razzoozle/web/index.css"
            import { createElement as h } from "react"
            import { createRoot } from "react-dom/client"
            import { Toaster } from "react-hot-toast"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import ConfigSelectQuizz from "@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz"
            import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            const socket = { connected: true, emit: () => {}, on: () => {}, off: () => {}, timeout: () => socket }
            export const getClientId = () => "fixture"
            export const useSocket = () => ({ socket, isConnected: true, reconnect: () => {} })
            export const useEvent = () => {}
            export const useRouter = () => ({ subscribe: () => () => {} })
            export const useSearch = () => ({})
            export const useBlocker = () => ({ status: "idle" })
            export const Link = () => null
            export const useNavigate = () => (target) => { globalThis.navigated = target }

            await i18n.changeLanguage("de")
            await loadRouteTranslations("/manager/config/results")
            useManagerStore.setState({ username: "ada", role: "user" })
            createRoot(document.getElementById("root")).render(
              h("main", { className: "console-shell flex h-svh flex-col overflow-y-auto p-4" },
                h(ConfigProvider, { data: { quizz: [], results: [], submissions: [], klassenEnabled: false } },
                  h(ConfigSelectQuizz)),
                h(Toaster)))
          `
        },
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: ["chrome100", "ios16.0"],
      rolldownOptions: { input: ENTRY, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") js += file.code
    else if (file.fileName.endsWith(".css")) css += String(file.source)
  }
})

const key = (tab: string) => JSON.stringify(["razzoozle:editor-draft", "ada", "quiz", null, tab])
const draft = (subject: string, savedAt: number, instance?: string) => JSON.stringify({
  savedAt,
  updatedAt: null,
  subject,
  themeId: "",
  questions: [{ question: "Q?", answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 }],
  instance,
})

const openTab = async (context: BrowserContext) => {
  const page = await context.newPage()
  await page.route("**/*", (route) => route.request().url() === FIXTURE
    ? route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div>',
      })
    : route.abort())
  await page.goto(FIXTURE)
  return page
}

const store = (page: Page, tab: string, value: string) =>
  page.evaluate(([name, entry]) => localStorage.setItem(name, entry), [key(tab), value])

const has = (page: Page, tab: string) =>
  page.evaluate((name) => localStorage.getItem(name) !== null, key(tab))

/** Stands for the open editor of another tab. */
const hold = (page: Page, tab: string) => page.evaluate((name) => new Promise<void>((held) => {
  void navigator.locks.request(name, () => {
    held()
    return new Promise(() => {})
  })
}), `razzoozle:editor:${tab}`)

const mount = async (page: Page) => {
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: js })
}

/** Tab to the control and press it, as a keyboard user does. */
const press = async (page: Page, name: string) => {
  const target = page.getByRole("button", { name, exact: true }).or(page.getByRole("menuitem", { name, exact: true }))
  await target.first().focus()
  await page.keyboard.press("Enter")
}

const menu = (page: Page) => page.locator('section button[aria-haspopup="menu"]')

const askDelete = async (page: Page) => {
  await menu(page).first().focus()
  await page.keyboard.press("Enter")
  await press(page, de.leave.remove)
  await expect(page.getByRole("alertdialog")).toBeVisible()
}

test("quiz drafts share the tab bar divider", async ({ context }) => {
  const page = await openTab(context)
  await store(page, "one", draft("Eins", 2000))
  await mount(page)
  const panel = page.getByRole("tabpanel")
  await expect(panel.getByRole("button", { name: "Eins", exact: true })).toBeVisible()
  await expect(panel.locator(":scope > div").first()).toHaveCSS("border-top-width", "0px", { timeout: 1000 })
})

test("deleting by keyboard moves the focus to the menu button or the list", async ({ context }) => {
  const page = await openTab(context)
  await store(page, "one", draft("Eins", 2000))
  await store(page, "two", draft("Zwei", 1000))
  await mount(page)
  const list = page.locator("section").first()

  await askDelete(page)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
  await expect(menu(page).first()).toBeFocused()

  await askDelete(page)
  await press(page, de.leave.removeConfirm)
  await expect(menu(page)).toHaveCount(1)
  await expect(list).toBeFocused()

  await askDelete(page)
  await press(page, de.leave.removeConfirm)
  await expect(menu(page)).toHaveCount(0)
  await expect(list).toBeFocused()
})

test("a draft open or changed in another tab is kept", async ({ context }) => {
  const page = await openTab(context)
  const other = await openTab(context)
  await store(page, "b", draft("Geografie", 1000))
  await mount(page)

  await askDelete(page)
  await store(other, "b", draft("Geografie neu", 2000))
  await press(page, de.leave.removeConfirm)
  await expect(page.getByText(de.draft.removeChanged)).toBeVisible()
  expect(await has(page, "b")).toBe(true)

  await hold(other, "b")
  await store(other, "b", draft("Geografie offen", 3000, "b"))
  await askDelete(page)
  await press(page, de.leave.removeConfirm)
  await expect(page.getByText(de.draft.removeOpen)).toBeVisible()
  expect(await has(page, "b")).toBe(true)
})

test("resuming a draft that another tab holds asks for a copy", async ({ context }) => {
  const page = await openTab(context)
  const other = await openTab(context)
  await hold(other, "b")
  await store(page, "b", draft("Geografie", 1000, "b"))
  await mount(page)
  const resume = page.getByRole("button", { name: de.draft.resume, exact: true })

  await press(page, de.draft.resume)
  await expect(page.getByRole("alertdialog")).toContainText(de.draft.copyText)
  await press(page, deCommon.cancel)
  await expect(resume).toBeFocused()
  expect(await page.evaluate(() => (globalThis as { navigated?: unknown }).navigated)).toBeUndefined()

  await press(page, de.draft.resume)
  await press(page, de.draft.openCopy)
  await expect.poll(() => page.evaluate(() => (globalThis as { navigated?: unknown }).navigated))
    .toEqual({ to: "/manager/quizz", state: { aiQuizDraftKey: key("b") } })
})

test("the row button is described by the draft status", async ({ context }) => {
  const page = await openTab(context)
  await store(page, "b", draft("Geografie", Date.UTC(2026, 11, 29, 12, 0)))
  await mount(page)
  await expect(page.getByRole("button", { name: "Geografie", exact: true }))
    .toHaveAccessibleDescription(/^Nie gespeichert · 29\.12\./)
})
