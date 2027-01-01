// Focus after a delete dialog, in the real lists with the real Radix dialog:
// "Cancel" returns to the button that opened it, a deletion moves on to the tick
// box above the list, whether the server answers before or after the dialog is gone.
// The fixture plays the server. Run from the worktree:
// playwright test --config packages/web/src/__tests__/e2e/playwright.config.ts deleteFocus
import { fileURLToPath } from "node:url"

import { EVENTS } from "../../../../common/src/constants"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

import deCommon from "../../locales/de/common.json" with { type: "json" }
import deErrors from "../../locales/de/errors.json" with { type: "json" }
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
            import { ActionFooterHostProvider, ActionFooterHostSlot } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"
            import ConfigCatalog from "@razzoozle/web/features/manager/components/configurations/ConfigCatalog"
            import ConfigLabels from "@razzoozle/web/features/manager/components/configurations/labels/ConfigLabels"
            import ConfigKlassen from "@razzoozle/web/features/manager/components/configurations/klassen"
            import ConfigMedia from "@razzoozle/web/features/manager/components/configurations/ConfigMedia"
            import ConfigSchueler from "@razzoozle/web/features/manager/components/configurations/schueler"
            import ConfigUsers from "@razzoozle/web/features/manager/components/configurations/ConfigUsers"
            import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            const { CATALOG, CLASS, LABEL, MEDIA } = EVENTS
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
            let labels = ["Deutsch", "Mathe"].map((name, index) => ({ id: index + 1, name, color: "gray" }))

            const handlers = new Map()
            const on = (event, handler) => {
              if (!handlers.has(event)) handlers.set(event, new Set())
              handlers.get(event).add(handler)
            }
            const off = (event, handler) => handlers.get(event)?.delete(handler)
            const send = (event, ...args) => { for (const handler of [...(handlers.get(event) ?? [])]) handler(...args) }
            const server = {
              [LABEL.LIST]: () => send(LABEL.DATA, { labels }),
              [LABEL.UPDATE]: ({ id, name, color }) => {
                if (labels.some((label) => label.id !== id && label.name === name)) {
                  send(LABEL.ERROR, { message: "name_exists" })
                  return
                }
                labels = labels.map((label) => label.id === id ? { id, name, color } : label)
                send(LABEL.DATA, { labels })
              },
              [LABEL.DELETE]: ({ id }) => { labels = without(labels, [id]); send(LABEL.DATA, { labels }) },
              [CLASS.STUDENT_PIN]: ({ studentId }) =>
                send(CLASS.STUDENT_PIN_DATA, { studentId, pin: "🐶🐱🐭🐹", labels: ["a", "b", "c", "d"] }),
              [CLASS.REGEN_PIN]: ({ studentId }) =>
                send(CLASS.PIN_REGENERATED, { studentId, pin: "🐶🐱🐭🐰", labels: ["a", "b", "c", "e"] }),
              [CLASS.CREATE_STUDENT]: ({ firstName }) => send(CLASS.STUDENT_CREATED, {
                id: 9, displayName: firstName, firstName, classes: [], pin: "🐶🐱🐭🐹", labels: ["a", "b", "c", "d"],
              }),
              [CLASS.ERROR]: (message) => send(CLASS.ERROR, message),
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
            const emit = (event, ...args) => {
              if (globalThis.silent?.includes(event)) return
              void answerAfter().then(() => server[event]?.(...args))
            }
            // A test lets the server answer by itself, for example with an error.
            globalThis.fromServer = send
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
              catalog: ConfigCatalog, labels: ConfigLabels, media: ConfigMedia, users: ConfigUsers, classes: ConfigKlassen, students: ConfigSchueler,
            }
            createRoot(document.getElementById("root")).render(
              h("main", { className: "console-shell flex h-svh flex-col overflow-y-auto p-4" },
                h(ConfigProvider, { data: { quizz: [], results: [], submissions: [], klassenEnabled: true } },
                  h(ActionFooterHostProvider, { variant: "compact" },
                    h(pages[globalThis.pageName]), h(ActionFooterHostSlot)))))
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

const open = async (
  page: Page, pageName: string, width: number, serverDelay: number, silent: string[] = [],
) => {
  await page.setViewportSize({ width, height: 768 })
  await page.route("**/*", (route) => route.request().url() === FIXTURE
    ? route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div>',
      })
    : route.abort())
  await page.goto(FIXTURE)
  await page.evaluate((globals) => Object.assign(globalThis, globals), { pageName, serverDelay, silent })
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

const expandFirstClass = (page: Page) => page.getByRole("button", { name: deCommon.expand, exact: true }).first().click()
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first()

// Windows without a trigger and without a rule of their own for the focus.
const windows: Record<string, { pageName: string; opener: (page: Page) => Promise<Locator> }> = {
  "rename class": { pageName: "classes", opener: async (page) => button(page, de.classes.editClass) },
  "edit learner": {
    pageName: "classes",
    opener: async (page) => { await expandFirstClass(page); return button(page, de.classes.editStudent) },
  },
  "add learner": {
    pageName: "classes",
    opener: async (page) => { await expandFirstClass(page); return button(page, de.classes.addStudent) },
  },
  "create learner": { pageName: "students", opener: async (page) => page.getByTestId("schueler-create-btn") },
  "show code": { pageName: "students", opener: async (page) => button(page, de.schueler.showPin) },
  "edit subject": { pageName: "labels", opener: async (page) => button(page, de.labels.editLabel) },
  "delete subject": { pageName: "labels", opener: async (page) => button(page, de.labels.deleteLabel) },
  "reset password": {
    pageName: "users",
    opener: async (page) => { await page.getByTestId("user-select-1").click(); return button(page, de.users.resetPassword) },
  },
}

for (const [name, { pageName, opener }] of Object.entries(windows)) {
  test(`${name}: Escape gives the focus back to the button`, async ({ page }) => {
    await open(page, pageName, 1366, 0)
    const target = await opener(page)
    await target.focus()
    await page.keyboard.press("Enter")
    const dialog = page.locator("[role=dialog], [role=alertdialog]")
    await expect(dialog.last()).toBeVisible()
    const windowsOpen = await dialog.count()
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(windowsOpen - 1)
    await expect(target).toBeFocused()
  })
}

test("regenerate code returns focus on cancel, Escape and confirmation", async ({ page }) => {
  await open(page, "students", 1366, 0)
  const opener = button(page, de.schueler.showPin)
  await opener.focus()
  await page.keyboard.press("Enter")
  const code = page.getByRole("dialog")
  const regenerate = code.getByRole("button", { name: de.schueler.regenPin, exact: true })
  const confirmation = page.getByRole("alertdialog")
  for (const action of [deCommon.cancel, "Escape", de.schueler.regenPin]) {
    // Safari can click a button without giving it focus first.
    await code.getByRole("button", { name: deCommon.close, exact: true }).last().focus()
    await regenerate.evaluate((button: HTMLButtonElement) => button.click())
    await expect(confirmation).toBeVisible()
    if (action === "Escape") await page.keyboard.press("Escape")
    else await confirmation.getByRole("button", { name: action, exact: true }).click()
    await expect(confirmation).toHaveCount(0)
    await expect(regenerate, action).toBeFocused()
  }
  await expect(code.getByText("🐰")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(code).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test("create learner: the code window keeps the focus after the form has closed", async ({ page }) => {
  await open(page, "students", 1366, 100)
  await page.getByTestId("schueler-create-btn").click()
  await page.locator("#schueler-create-first-name").fill("Dora")
  await page.keyboard.press("Enter")
  const code = page.getByRole("dialog").filter({ hasText: de.schueler.pinTitle })
  await expect(code).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(1)
  await expect(code.locator(":focus")).toHaveCount(1)
})

test("delete subject: after the deletion the heading takes the focus", async ({ page }) => {
  await open(page, "labels", 1366, 300)
  await button(page, de.labels.deleteLabel).click()
  await page.getByRole("alertdialog").getByRole("button").last().click()
  await expect(page.getByRole("button", { name: de.labels.deleteLabel, exact: true })).toHaveCount(1)
  await expect(page.locator("#labels-heading")).toBeFocused()
})

test("edit subject: the window closes on the confirmation and keeps the input on an error", async ({ page }) => {
  await open(page, "labels", 1366, 300)
  const opener = button(page, de.labels.editLabel)
  await opener.click()
  const dialog = page.getByRole("dialog")
  const name = dialog.locator("#label-name-edit")
  const save = dialog.getByRole("button", { name: de.labels.update, exact: true })
  await name.fill("Mathe")
  await save.click()
  await expect(save).toBeDisabled()
  await expect(save).toBeEnabled()
  await expect(name).toHaveValue("Mathe")

  await name.fill("Französisch")
  await save.click()
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText("Französisch")).toBeVisible()
  await expect(opener).toBeFocused()
})

for (const [pageName, search, second] of [
  ["classes", "#classes-search", "Ben"],
  ["students", "#schueler-search", "Ben"],
]) {
  test(`${pageName}: the bar and the delete window name the hidden selection`, async ({ page }) => {
    await open(page, pageName, 1366, 0)
    const ticks = page.getByRole("checkbox")
    await expect(ticks).toHaveCount(4)
    await ticks.nth(1).click()
    await page.locator(search).fill(second)
    await expect(ticks).toHaveCount(2)
    await ticks.nth(1).click()
    const hidden = de.bulk.hiddenSelected.replace("{{count}}", "1")
    const bar = page.getByRole("toolbar")
    await expect(bar).toContainText(hidden)
    await bar.getByRole("button", { name: de.bulk.deleteSelected, exact: true }).click()
    await expect(page.getByRole("alertdialog")).toContainText(hidden)
  })
}

for (const [pageName, list, empty] of [
  ["classes", EVENTS.CLASS.LIST, de.classes.none],
  ["students", EVENTS.CLASS.LIST_ALL_STUDENTS, de.schueler.empty],
]) {
  test(`${pageName}: loading, then a failure, is not an empty list`, async ({ page }) => {
    await page.clock.install()
    await open(page, pageName, 1366, 0, [list])
    await expect(page.getByRole("status").filter({ hasText: deCommon.loading })).toBeVisible()
    await expect(page.getByText(empty)).toHaveCount(0)
    if (pageName === "students") {
      await page.evaluate(([event]) => (globalThis as unknown as { fromServer: (...args: string[]) => void })
        .fromServer(event, "errors:class.listAllStudentsFailed"), [EVENTS.CLASS.ERROR])
    } else {
      await page.clock.fastForward(11_000)
    }
    await expect(page.getByRole("alert").filter({
      hasText: pageName === "students" ? deErrors.class.listAllStudentsFailed : de.classes.loadFailed,
    })).toBeVisible()
    await expect(page.getByText(empty)).toHaveCount(0)
  })
}

test("create many: a typed list survives closing until it is discarded", async ({ page }) => {
  await open(page, "students", 1366, 0)
  const opener = page.getByTestId("schueler-create-many-btn")
  const names = page.getByTestId("schueler-create-many-names")
  await opener.click()
  await names.fill("Mia Muster\nTim Test")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await opener.click()
  await expect(names).toHaveValue("Mia Muster\nTim Test")
  await page.getByTestId("schueler-create-many-discard").click()
  await page.getByRole("alertdialog").getByRole("button").last().click()
  await expect(names).toHaveValue("")
})
