// Focus after a delete dialog, in the real lists with the real Radix dialog:
// "Cancel" returns to the button that opened it, a deletion moves on to the tick
// box above the list, whether the server answers before or after the dialog is gone.
// The fixture plays the server. Run from the worktree:
// playwright test --config packages/web/src/__tests__/e2e/playwright.config.ts deleteFocus
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

import deCommon from "../../locales/de/common.json" with { type: "json" }
import de from "../../locales/de/manager.json" with { type: "json" }

const WEB_ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const FIXTURE = "https://delete-focus-fixture.invalid/"
const ENTRY = "delete-focus-fixture"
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
            import { createElement as h, useEffect } from "react"
            import { createRoot } from "react-dom/client"
            import { EVENTS } from "@razzoozle/common/constants"
            import ConfigCatalog from "@razzoozle/web/features/manager/components/configurations/ConfigCatalog"
            import ConfigKlassen from "@razzoozle/web/features/manager/components/configurations/klassen"
            import ConfigMedia from "@razzoozle/web/features/manager/components/configurations/ConfigMedia"
            import ConfigSchueler from "@razzoozle/web/features/manager/components/configurations/schueler"
            import ConfigUsers from "@razzoozle/web/features/manager/components/configurations/ConfigUsers"
            import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            const { CATALOG, CLASS, MEDIA } = EVENTS
            const createdAt = "2026-12-24T10:15:00Z"
            const names = ["Anna", "Ben", "Cleo"]
            let catalog = names.map((question, index) => ({
              id: "c" + index, addedAt: createdAt,
              question: { question, answers: ["1", "2"], solutions: [1], cooldown: 5, time: 20 },
            }))
            let media = names.map((name, index) => ({
              id: "m" + index, filename: name + ".webp", url: "/" + name + ".webp", size: 2048,
              type: "image", category: "questions", source: "upload", uploadedAt: createdAt,
            }))
            let users = names.map((username, index) =>
              ({ id: index + 1, username, role: "user", active: true, created_at: createdAt }))
            let classes = names.map((name, index) => ({ id: index + 1, name, createdAt, studentCount: 3, active: true }))
            let students = names.map((displayName, index) => ({ id: index + 1, displayName, classes: [], active: true }))
            const without = (list, ids) => list.filter(({ id }) => !ids.includes(id))

            const handlers = new Map()
            const on = (event, handler) => {
              if (!handlers.has(event)) handlers.set(event, new Set())
              handlers.get(event).add(handler)
            }
            const off = (event, handler) => handlers.get(event)?.delete(handler)
            const send = (event, ...args) => { for (const handler of [...(handlers.get(event) ?? [])]) handler(...args) }
            const server = {
              [CATALOG.LIST]: () => send(CATALOG.DATA, catalog),
              [CATALOG.DELETE]: ({ id }) => { catalog = without(catalog, [id]); send(CATALOG.DATA, catalog, id) },
              [MEDIA.LIST]: (_scope, answer) => answer(null, media),
              [MEDIA.DELETE]: ({ id }, answer) => { media = without(media, [id]); answer(null, true) },
              [CLASS.LIST]: () => send(CLASS.DATA, classes),
              [CLASS.LIST_ALL_STUDENTS]: () => send(CLASS.ALL_STUDENTS_DATA, { students }),
              [CLASS.GET_STUDENTS]: (classId) => send(CLASS.STUDENTS_DATA, { classId, students }),
              [CLASS.DELETE]: (id) => { classes = without(classes, [id]); send(CLASS.DELETE_SUCCESS, { id }) },
              [CLASS.BULK_DELETE]: ({ ids }) => { classes = without(classes, ids); send(CLASS.BULK_DELETED, { succeeded: ids, failed: [] }) },
              [CLASS.REMOVE_FROM_CLASS]: (payload) => send(CLASS.REMOVED_FROM_CLASS, payload),
              [CLASS.REMOVE_STUDENT]: (studentId) => { students = without(students, [studentId]); send(CLASS.STUDENT_REMOVED, { studentId }) },
              [CLASS.BULK_DELETE_STUDENT]: ({ studentIds }) => {
                students = without(students, studentIds)
                send(CLASS.BULK_STUDENT_DELETED, { succeeded: studentIds, failed: [] })
              },
            }
            const answerAfter = () => new Promise((resolve) => setTimeout(resolve, globalThis.serverDelay))
            const emit = (event, ...args) => { void answerAfter().then(() => server[event]?.(...args)) }
            const socket = { connected: true, emit, on, off, timeout: () => socket }
            globalThis.fetch = async (url, { method = "GET", body } = {}) => {
              await answerAfter()
              if (method === "DELETE") users = without(users, [Number(String(url).split("/").at(-1))])
              if (method !== "POST") return Response.json(users)
              const { ids } = JSON.parse(body)
              users = without(users, ids)
              return Response.json({ succeeded: ids, skipped: [], failed: [] })
            }

            export const getClientId = () => "fixture"
            const reconnect = () => {}
            export const useSocket = () => ({ socket, isConnected: true, reconnect })
            export const useEvent = (event, handler) => useEffect(() => {
              on(event, handler)
              return () => off(event, handler)
            }, [event, handler])

            await i18n.changeLanguage("de")
            await loadRouteTranslations("/manager/config/results")
            const pages = {
              catalog: ConfigCatalog, media: ConfigMedia, users: ConfigUsers, classes: ConfigKlassen, students: ConfigSchueler,
            }
            createRoot(document.getElementById("root")).render(
              h("main", { className: "console-shell flex h-svh flex-col overflow-y-auto p-4" },
                h(ConfigProvider, { data: { quizz: [], results: [], submissions: [], klassenEnabled: true } },
                  h(pages[globalThis.pageName]))))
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
  // With --fully-parallel one worker can come here again.
  js = ""
  css = ""
  for (const file of bundle.output) {
    if (file.type === "chunk") js += file.code
    else if (file.fileName.endsWith(".css")) css += String(file.source)
  }
})

const open = async (page: Page, pageName: string, width: number, serverDelay: number) => {
  await page.setViewportSize({ width, height: 768 })
  await page.route("**/*", (route) => route.request().url() === FIXTURE
    ? route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div>',
      })
    : route.abort())
  await page.goto(FIXTURE)
  await page.evaluate((globals) => Object.assign(globalThis, globals), { pageName, serverDelay })
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: js })
}

const more = de.quizz.moreActions
const lists = {
  catalog: { tickBox: "catalog-select-all", remove: de.catalog.delete, inMenu: () => false },
  media: { tickBox: "media-select-all", remove: de.media.delete, inMenu: () => false },
  users: { tickBox: "users-select-all", remove: de.users.delete, inMenu: () => false },
  classes: { tickBox: "classes-select-all", remove: de.classes.deleteClass, inMenu: (width: number) => width < 600 },
  students: { tickBox: "schueler-select-all", remove: de.schueler.deleteTitle, inMenu: () => true },
}

for (const [name, { tickBox, remove, inMenu }] of Object.entries(lists)) {
  for (const [width, serverDelay] of [[1366, 0], [390, 700]] as const) {
    test(`${name}: focus after deleting one entry at ${width}px, server after ${serverDelay}ms`, async ({ page }) => {
      await open(page, name, width, serverDelay)
      const menu = inMenu(width)
      const openers = page.getByRole("button", { name: menu ? more : remove, exact: true })
      const rows = name === "catalog" ? page.getByTestId(/^catalog-row-/)
        : name === "users" ? page.locator(".workspace-row")
        : name === "media" ? page.getByRole("article") : openers
      await expect(rows).toHaveCount(3)
      if (name === "catalog" || name === "media") await rows.first().getByRole("button").click()
      if (name === "users") await page.getByTestId("user-select-1").click()
      const opener = openers.first()
      const dialog = page.getByRole("alertdialog")
      const ask = async () => {
        await opener.click()
        if (menu) await page.getByRole("menuitem", { name: remove, exact: true }).click()
        await expect(dialog).toBeVisible()
      }

      await ask()
      await dialog.getByRole("button", { name: deCommon.cancel }).click()
      await expect(dialog).toHaveCount(0)
      await expect(opener).toBeFocused()

      await ask()
      await dialog.getByRole("button").last().click()
      await expect(dialog).toHaveCount(0)
      await expect(rows).toHaveCount(2)
      if (name === "users") {
        // The sheet never moves on to the next account by itself.
        await expect(page.getByRole("dialog")).toHaveCount(0)
        await expect(page.locator("#users-heading:focus, .workspace-row button:focus")).toHaveCount(1)
      } else {
        const target = name !== "catalog" && name !== "media" ? page.locator(`#${tickBox}`)
          : width === 390 && name === "catalog" ? rows.first().getByRole("button") : page.locator(`#${name}-heading`)
        await expect(target).toBeFocused()
      }
    })

    test(`${name}: focus after deleting a selection at ${width}px, server after ${serverDelay}ms`, async ({ page }) => {
      await open(page, name, width, serverDelay)
      if (name === "catalog" || name === "users" || name === "media") {
        await page.getByRole("button", { name: de[name].select, exact: true }).click()
      }
      const ticks = page.getByRole("checkbox")
      await expect(ticks).toHaveCount(4)
      await ticks.nth(1).click()
      const bar = page.getByRole("toolbar")
      const word = bar.getByRole("button", { name: de.bulk.deleteSelected, exact: true })
      const inBarMenu = !(await word.isVisible())
      const opener = inBarMenu ? bar.getByRole("button", { name: more, exact: true }) : word
      const dialog = page.getByRole("alertdialog")
      const ask = async () => {
        await opener.click()
        if (inBarMenu) await page.getByRole("menuitem", { name: de.bulk.deleteSelected, exact: true }).click()
        await expect(dialog).toBeVisible()
      }

      await ask()
      await dialog.getByRole("button", { name: deCommon.cancel }).click()
      await expect(dialog).toHaveCount(0)
      await expect(opener).toBeFocused()

      await ask()
      await dialog.getByRole("button").last().click()
      await expect(dialog).toHaveCount(0)
      await expect(ticks).toHaveCount(3)
      await expect(page.locator(`#${tickBox}`)).toBeFocused()
    })
  }
}

test("classes: focus after removing a learner from an open class", async ({ page }) => {
  await open(page, "classes", 1366, 700)
  await page.getByRole("button", { name: deCommon.expand, exact: true }).first().click()
  const openers = page.getByRole("button", { name: de.classes.deleteStudent, exact: true })
  await expect(openers).toHaveCount(3)
  await openers.first().click()
  const dialog = page.getByRole("alertdialog")
  await dialog.getByRole("button", { name: deCommon.cancel }).click()
  await expect(openers.first()).toBeFocused()

  await openers.first().click()
  await dialog.getByRole("button").last().click()
  await expect(openers).toHaveCount(2)
  await expect(page.locator("#classes-select-all")).toBeFocused()
})
