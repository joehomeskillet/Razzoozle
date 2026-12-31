import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

import { contrastRatio } from "../../features/manager/components/console/contrast"
import deManager from "../../locales/de/manager.json" with { type: "json" }
import deQuizz from "../../locales/de/quizz.json" with { type: "json" }

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://console-hover-fixture.invalid/"
const ENTRY = "console-hover-fixture"
const SOCKET = "console-hover-socket"
let js = ""
let css = ""

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: join(SRC, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": SOCKET,
        "@razzoozle/web": SRC.replace(/\/$/, ""),
        "@razzoozle/common": join(SRC, "../../common/src"),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: ENTRY,
        resolveId(id) {
          if (id === ENTRY || id === SOCKET) return `\0${id}`
        },
        load(id) {
          if (id === `\0${SOCKET}`) return `
            import { useEffect } from "react"
            import { EVENTS } from "@razzoozle/common/constants"
            const noop = () => {}
            const listeners = new Map()
            const replyEvent = (event, data) => listeners.get(event)?.(data)
            let media = []
            export const seedMedia = (item) => { media = [item] }
            export const socketClient = {
              connected: true, on: noop, off: noop,
              emit: (event, payload) => {
                if (event === EVENTS.CLASS.LIST_ALL_STUDENTS) queueMicrotask(() => {
                  replyEvent(EVENTS.CLASS.ALL_STUDENTS_DATA, {
                    students: [{ id: 1, displayName: "Mia", active: true, classes: [{ id: 2, name: "7a" }] }],
                  })
                })
                if (event === EVENTS.CLASS.REMOVE_FROM_CLASS) window.replyClassAction = () =>
                  replyEvent(EVENTS.CLASS.REMOVED_FROM_CLASS, { ...payload, studentDeleted: false })
                if (event === EVENTS.CLASS.SET_STUDENT_ACTIVE) window.replyClassAction = () =>
                  replyEvent(EVENTS.CLASS.STUDENT_ACTIVE_SET, payload)
              },
              timeout: () => ({ emit: (event, payload, reply) => {
                if (event === "media:list") queueMicrotask(() => reply(null, media))
                if (event === "media:delete") window.replyMediaDelete = () => {
                  media = []
                  reply(null, true)
                }
              } }),
            }
            export const useSocket = () => ({ socket: socketClient, isConnected: true })
            export const useEvent = (event, handler) => useEffect(() => {
              listeners.set(event, handler)
              return () => { listeners.delete(event) }
            }, [event, handler])
            export const useClockSync = noop
            export const getClientId = () => "fixture-client"
            export const revokeSession = async () => true
          `
          if (id !== `\0${ENTRY}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement as h, Fragment } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
            import { Image, Pencil, Trash2 } from "lucide-react"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import AlertDialog from "@razzoozle/web/components/AlertDialog"
            import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
            import Badge from "@razzoozle/web/components/manager/Badge"
            import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
            import QuizzList from "@razzoozle/web/features/manager/components/configurations/quizzes/QuizzList"
            import { SettingRowDescription, SettingRowStatusMessage } from "@razzoozle/web/components/ui/SettingRowMeta"
            import Input from "@razzoozle/web/components/Input"
            import DateInput from "@razzoozle/web/components/DateInput"
            import NumberInput from "@razzoozle/web/components/NumberInput"
            import Select from "@razzoozle/web/components/Select"
            import Button from "@razzoozle/web/components/Button"
            import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
            import { IconBarButton } from "@razzoozle/web/components/ui/ActionFooter.primitives"
            import ListRow from "@razzoozle/web/features/manager/components/console/ListRow"
            import NavItem from "@razzoozle/web/features/manager/components/console/NavItem"
            import SelectableRow from "@razzoozle/web/features/manager/components/console/SelectableRow"
            import Configurations from "@razzoozle/web/features/manager/components/configurations"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import MediaCard from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/MediaCard"
            import { QuestionTypeSelector } from "@razzoozle/web/features/quizz/components/QuestionTypeSelector"
            import QuizzEditorCard from "@razzoozle/web/features/quizz/components/QuizzEditorCard"
            import { seedMedia } from "@razzoozle/web/features/game/contexts/socket-context"

            const noop = () => {}
            const action = (key, icon, destructive) => ({ key, label: key, icon, onClick: noop, destructive })
            const dock = (key, intent, disabled) => h(IconBarButton, {
              action: { key, label: key, intent, disabled, disabledReason: "Quiz fehlt", iconName: "Play", onClick: noop },
              hintOpen: false,
            })
            const mediaItem = { id: "demo", filename: "Beispiel.png", url: "/thumbnail.svg", size: 100, type: "image", category: "questions", source: "upload", uploadedAt: "2026-12-25T00:00:00Z" }
            const media = h(MediaCard, {
              item: mediaItem,
              isSelected: false, handleCardSelect: () => noop, handleDelete: noop,
            })
            const quizz = [{ id: "quiz", subject: "Die Alpen", questionCount: 10, labelIds: [1] }]
            const compound = "Geschwindigkeitsbegrenzungsüberschreitung"
            const panels = {
              media,
              longword: h(Fragment, null,
                h(Button, { className: "w-full" }, compound),
                h(Button, { className: "w-full" }, h(Pencil), compound),
                h(Button, { className: "w-full" }, false, compound),
              ),
              language: h(LanguageSwitcher, { consoleTheme: true }),
              labels: h(ConfigProvider, { data: { klassenEnabled: true } },
                h(QuizzList, {
                  quizz, activeQuizz: quizz, archivedQuizz: [], hasMatches: true, selected: new Set(),
                  labels: [{ id: 1, name: "Geografie", color: "blue" }, { id: 2, name: "Deutsch", color: "green" }],
                }),
              ),
              contrast: h("div", { className: "bg-surface-3" },
                h(SettingRowDescription, { description: "Hinweis" }),
                ...["error", "success", "pending"].map((tone) =>
                  h(SettingRowStatusMessage, { key: tone, statusMessage: { text: tone, tone } })),
                ...["neutral", "primary", "success", "danger", "warning"].map((tone) =>
                  h(Badge, { key: "badge-" + tone, tone }, tone)),
              ),
              alert: h(AlertDialog, {
                open: true, title: "Löschen", description: "Geografie".repeat(80),
                confirmLabel: "Ausgewählte löschen", onConfirm: noop,
              }),
              form: h(DialogPanel, {
                open: true, onOpenChange: noop, title: "Bearbeiten", titleId: "edit",
                footer: h(Fragment, null, h(Button, { variant: "secondary" }, "Abbrechen"), h(Button, null, "Änderungen speichern")),
              }, h(Input, { variant: "sm" }), h(NumberInput), h(DateInput), h(Select)),
              rows: h(Fragment, null,
                h(SelectableRow, { title: "Gewählt", selected: true, meta: h(Badge, null, "2") }),
                h(SelectableRow, { title: "Andere Wahl", meta: h(Badge, null, "3") }),
                h(ListRow, { title: "Metadaten", className: "fixture-passive-row", actions: [action("Bearbeiten", Pencil)] }),
                h(ListRow, { title: "Ergebnis", bodyLabel: "Ergebnis öffnen", onClick: noop, actions: [action("Ergebnis löschen", Trash2, true)] }),
                h(QuestionTypeSelector, { currentType: "choice", onTypeChange: noop }),
              ),
              controls: h(Fragment, null,
                h(Button, null, "Primär"),
                ...["primary", "secondary", "stage", "ghost", "danger"].map((variant) =>
                  h(Button, { key: variant, variant, disabled: true, className: "hover:bg-surface-5" }, variant)),
                h(Button, { "aria-disabled": true }, "ARIA-gesperrt"),
                h("fieldset", { disabled: true }, h(Button, null, "Fieldset-gesperrt")),
                dock("Dock gesperrt", "primary", true),
                dock("Dock primär", "primary", false),
                dock("Dock löschen", "danger", false),
                h(LanguageSwitcher, { consoleTheme: true }),
                h(NavItem, { label: "Medien", icon: Image, count: 2 }),
                h(NavItem, { label: "Aktiv", icon: Image, active: true }),
                h(QuizzEditorCard, {
                  question: { id: "demo", type: "choice", question: "Frage", answers: ["A", "B"], correctAnswers: [0] },
                  index: 0, isActive: true, canDelete: true, onClick: noop, onDuplicate: noop, onDelete: noop, onMove: noop,
                }),
              ),
              stage: h(Fragment, null, h(LanguageSwitcher), h(Button, { disabled: true }, "Bühne gesperrt")),
            }
            window.renderConsoleHover = async (panel, language) => {
              await i18n.changeLanguage(language)
              await loadRouteTranslations("/manager/config/results")
              const root = createRoot(document.getElementById("root"))
              if (["navigation", "media-delete", "student-focus"].includes(panel)) {
                document.body.className = "font-display touch-none overscroll-none"
                useManagerStore.setState({ role: "admin" })
                if (panel === "media-delete") seedMedia(mediaItem)
                const submissions = [{ id: "demo", status: "pending", submittedBy: "Ada", submittedAt: "2026-12-25T00:00:00Z", question: "Beispiel" }]
                const rootRoute = createRootRoute()
                const route = createRoute({ getParentRoute: () => rootRoute, path: "/manager/config/$tab",
                  component: () => h("div", { className: "relative flex h-svh flex-col overflow-hidden" },
                    h(Configurations, { data: { quizz: [], results: [], submissions, klassenEnabled: true } })),
                })
                const tab = { "media-delete": "media", "student-focus": "students" }[panel] ?? "results"
                const router = createRouter({ routeTree: rootRoute.addChildren([route]), history: createMemoryHistory({ initialEntries: ["/manager/config/" + tab] }) })
                root.render(h(RouterProvider, { router }))
              } else {
                root.render(h("main", { className: panel === "stage" ? "" : "console-shell", style: { width: 280 } }, panels[panel]))
              }
            }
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

async function open(page: Page, panel: string, language = "de") {
  await page.route("**/*", (route) => {
    if (route.request().url() === FIXTURE_URL) return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div>',
    })
    if (route.request().url() === `${FIXTURE_URL}thumbnail.svg`) return route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>',
    })
    return route.abort()
  })
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ type: "module", content: js })
  await page.waitForFunction(() => "renderConsoleHover" in window)
  await page.evaluate(([name, locale]) => (window as unknown as {
    renderConsoleHover: (panel: string, language: string) => Promise<void>
  }).renderConsoleHover(name, locale), [panel, language] as const)
}

test("focus survives deleting the last media item with a delayed server reply", async ({ page }) => {
  await open(page, "media-delete")
  const remove = page.getByRole("button", { name: deManager.media.delete, exact: true })
  const dialog = page.getByRole("alertdialog")
  await remove.click()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(remove).toBeFocused()

  await remove.click()
  await dialog.getByRole("button", { name: "Löschen", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId("media-select-all")).toBeFocused()
  await page.evaluate(() => (window as unknown as { replyMediaDelete: () => void }).replyMediaDelete())
  await expect(remove).toHaveCount(0)
  await expect(page.getByRole("heading", { name: deManager.tabs.media })).toBeFocused()
})

test("student focus survives removing a class and filtering out a deactivated student", async ({ page }) => {
  await open(page, "student-focus")
  const chip = page.getByRole("button", { name: "7a entfernen" })
  const dialog = page.getByRole("alertdialog", { name: deManager.schueler.removeFromClassTitle })
  const selectAll = page.getByTestId("schueler-select-all")
  const reply = () => page.evaluate(() => (window as unknown as { replyClassAction: () => void }).replyClassAction())

  await chip.click()
  await page.keyboard.press("Escape")
  await expect(chip).toBeFocused()
  await chip.click()
  await dialog.getByRole("button", { name: deManager.classes.removeStudent }).click()
  await expect(dialog).toBeVisible()
  await reply()
  await expect(chip).toHaveCount(0)
  await expect(selectAll).toBeFocused()

  const filter = page.getByTestId("filter-pill").and(page.getByRole("button", { name: deManager.schueler.filterActive, exact: true }))
  await expect(filter).toHaveCSS("border-radius", "4px")
  await expect(filter).toHaveCSS("border-top-width", "2px")
  await expect(filter).toHaveCSS("border-color", await token(filter, "--ink-subtle"))
  await filter.click()
  await expect(filter).toHaveCSS("border-color", await token(filter, "--ink"))
  await page.getByRole("button", { name: deManager.quizz.moreActions }).click()
  await page.getByRole("menuitem", { name: deManager.bulk.deactivate }).click()
  await expect(selectAll).toBeFocused()
  await reply()
  await expect(selectAll).toHaveCount(0)
  await expect(page.getByRole("heading", { name: deManager.tabs.schueler })).toBeFocused()
})

const background = (target: Locator) => target.evaluate((el) => getComputedStyle(el).backgroundColor)
const cssValue = (target: Locator, property: string) =>
  target.evaluate((el, key) => getComputedStyle(el).getPropertyValue(key), property)

async function token(target: Locator, name: string) {
  return target.evaluate((el, variable) => {
    const probe = document.createElement("span")
    probe.style.color = `var(${variable})`
    el.appendChild(probe)
    const value = getComputedStyle(probe).color
    probe.remove()
    return value
  }, name)
}

async function hoverSurface(target: Locator, name: string) {
  const rest = await background(target)
  const box = await target.boundingBox()
  const text = await cssValue(target, "color")
  const outline = await cssValue(target, "outline-color")
  await target.hover()
  await expect(target).toHaveCSS("background-color", await token(target, name))
  expect(await background(target)).not.toBe(rest)
  expect(await target.boundingBox()).toEqual(box)
  await expect(target).toHaveCSS("color", text)
  await expect(target).toHaveCSS("outline-color", outline)
}

test("a long compound word still wraps within its button", async ({ page }) => {
  await open(page, "longword")
  const buttons = page.getByRole("button")
  await expect(buttons).toHaveCount(3)
  await page.evaluate(() => document.fonts.ready)
  expect(await buttons.evaluateAll(nodes => nodes.map(el => el.scrollWidth - el.clientWidth))).toEqual([0, 0, 0])
})

test("removing and assigning labels have separate 44px targets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, "labels")
  const remove = page.getByRole("button", { name: "Geografie entfernen" })
  const assign = page.getByRole("combobox", { name: deManager.labels.assignLabel })
  const row = assign.locator("..")
  await expect(row).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect((await row.boundingBox())!.height).toBe((await remove.locator("..").boundingBox())!.height)
  for (const action of [remove, assign]) {
    expect(await action.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return [-21, 21].every(dx => [-21, 21].every(dy =>
        document.elementFromPoint(x + width / 2 + dx, y + height / 2 + dy)?.closest("button") === button))
    })).toBe(true)
  }
  expect(await row.evaluate(el => {
    el.style.width = "160px"
    const chip = el.firstElementChild!
    const trigger = el.querySelector("button[role=combobox]")!
    return trigger.getBoundingClientRect().top - chip.getBoundingClientRect().bottom
  })).toBeCloseTo(24)
})

test("keyboard focus is visible on the language switch", async ({ page }) => {
  await open(page, "language")
  const target = page.getByRole("combobox")
  await expect(target).toBeVisible()
  await page.keyboard.press("Tab")
  await expect(target).toBeFocused()
  await expect(target).toHaveCSS("outline-style", "solid")
  await expect(target).toHaveCSS("outline-width", "2px")
  await expect(target).toHaveCSS("outline-offset", "2px")
  await expect(target).toHaveCSS("outline-color", await token(target, "--color-primary"))
})

test("setting hints, statuses and badges have readable contrast", async ({ page }) => {
  await open(page, "contrast")
  const badge = page.getByTestId("badge").first()
  await expect(badge).toHaveCSS("border-radius", "4px")
  await expect(badge).toHaveCSS("height", "24px")
  await expect(badge).toHaveCSS("padding-left", "8px")
  const samples = page.locator("main > div > *")
  await expect(samples).toHaveCount(9)
  const colours = await samples.evaluateAll((nodes) => {
    const ctx = document.createElement("canvas").getContext("2d")!
    const hex = (css: string) => {
      ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
      return "#" + Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3),
        (v) => v.toString(16).padStart(2, "0")).join("")
    }
    return nodes.map((node) => {
      const surface = node.matches("p") ? node.parentElement! : node
      return [hex(getComputedStyle(node).color), hex(getComputedStyle(surface).backgroundColor)]
    })
  })
  for (const [ink, surface] of colours) expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5)
})

for (const panel of ["alert", "form"]) {
  test(`${panel} stays scrollable with wrapped actions on a short phone`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 240 })
    await open(page, panel)
    const dialog = page.getByRole(panel === "alert" ? "alertdialog" : "dialog")
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveCSS("overflow-y", "auto")
    await expect(dialog).toHaveCSS("border-top-width", "2px")
    await expect(dialog).toHaveCSS("border-radius", "4px")
    expect(await dialog.evaluate((node) => {
      const box = node.getBoundingClientRect()
      return box.left >= 16 && box.right <= innerWidth - 16 && box.top >= 0 &&
        box.bottom <= innerHeight && node.scrollWidth <= node.clientWidth && node.scrollHeight > node.clientHeight
    })).toBe(true)
    const last = dialog.getByRole("button").last()
    const cancel = dialog.getByRole("button", { name: "Abbrechen", exact: true })
    await expect(last).toHaveCSS("white-space", "nowrap")
    await expect(cancel).toHaveCSS("white-space", "nowrap")
    const [primary, secondary] = await Promise.all([last.boundingBox(), cancel.boundingBox()])
    expect(primary!.y + primary!.height).toBeLessThanOrEqual(secondary!.y)
    await expect(last).toHaveCSS("box-shadow", "none")
    await last.focus()
    await expect(last).toBeInViewport({ ratio: 1 })
  })
}

test("fields share one focus outline and keep their metrics in forced colours", async ({ page }) => {
  await open(page, "form")
  const fields = page.getByRole("dialog").locator("input, select")
  await expect(fields).toHaveCount(4)
  for (const forcedColors of ["none", "active"] as const) {
    await page.emulateMedia({ forcedColors })
    await page.keyboard.press("Tab")
    for (const field of await fields.all()) {
      await expect(field).toHaveCSS("height", "44px")
      await expect(field).toHaveCSS("border-radius", "4px")
      await expect(field).toHaveCSS("border-top-width", "2px")
      await expect(field).toHaveCSS("font-size", "16px")
      await expect(field).toHaveCSS("font-weight", "600")
    }
    for (const field of await page.getByRole("dialog").locator("input, select, button").all()) {
      await field.focus()
      await expect(field).toHaveCSS("box-shadow", "none")
      await expect(field).toHaveCSS("outline-width", "2px")
      await expect(field).toHaveCSS("outline-offset", "2px")
      await expect(field).toHaveCSS("outline-style", "solid")
    }
  }
})

test("H02/H03/H04: only the hovered row body or action responds", async ({ page }) => {
  await open(page, "rows")
  const selected = page.getByRole("radio", { checked: true })
  const check = selected.locator("svg")
  await expect(check).toHaveCSS("stroke-linecap", "square")
  await expect(check).toHaveCSS("stroke-linejoin", "miter")
  await expect(check).toHaveCSS("stroke-width", "4px")
  await expect(check).toHaveCSS("color", await token(selected, "--ink"))
  await expect(selected.getByTestId("badge")).toHaveCSS("background-color", await token(selected, "--surface"))
  await expect(page.getByRole("radio", { checked: false }).getByTestId("badge")).toHaveCSS("background-color", await token(selected, "--surface-3"))
  const selectedFill = await background(selected)
  await hoverSurface(page.getByRole("radio", { checked: false }), "--surface-2")
  await expect(selected).toHaveCSS("background-color", selectedFill)

  const passiveRow = page.locator(".fixture-passive-row")
  const result = page.getByRole("button", { name: "Ergebnis öffnen" })
  const resultRow = result.locator("../..")
  const rowFill = await background(passiveRow)
  const resultFill = await background(resultRow)
  await hoverSurface(page.getByRole("button", { name: "Bearbeiten" }), "--surface-3")
  await expect(passiveRow).toHaveCSS("background-color", rowFill)
  await hoverSurface(result, "--surface-2")
  await expect(resultRow).toHaveCSS("background-color", resultFill)
  const remove = page.getByRole("button", { name: "Ergebnis löschen" })
  await expect(remove).toHaveCSS("color", await token(remove, "--ink-muted"))
  await expect(remove).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  await remove.hover()
  await expect(remove).toHaveCSS("color", await token(remove, "--status-offline-text"))
  await expect(remove).toHaveCSS("background-color", await token(remove, "--status-offline-bg"))
  await expect(resultRow).toHaveCSS("background-color", resultFill)

  const trigger = page.getByTestId("question-type-trigger")
  await hoverSurface(trigger, "--surface-2")
  await trigger.click()
  await expect(trigger).toHaveCSS("background-color", await token(trigger, "--accent-tint"))
  const otherType = page.getByTestId("question-type-option-boolean")
  await expect(otherType).toHaveCSS("outline-width", "1px")
  await hoverSurface(otherType, "--surface-2")
  const choice = page.getByRole("option", { selected: true })
  await expect(choice).toHaveCSS("background-color", await token(choice, "--accent-tint"))
})

test("H04/H05/H06/H07/H09/H30: control states and hover channels stay distinct", async ({ page }) => {
  await open(page, "controls")
  const action = page.getByRole("button", { name: "ghost", exact: true })
  await expect(action).toHaveCSS("text-decoration-line", "underline")
  await expect(action).toHaveCSS("text-decoration-thickness", "2px")
  await expect(action).toHaveCSS("text-underline-offset", "4px")
  const dockDisabled = page.getByRole("button", { name: "Dock gesperrt" })
  await expect(dockDisabled).toHaveCSS("cursor", "not-allowed")
  for (const button of await page.getByRole("button", {
    disabled: true,
    name: /^(primary|secondary|stage|ghost|danger|.*gesperrt)$/,
  }).all()) {
    const rest = await background(button)
    await button.hover()
    await button.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))
    await expect(button).toHaveCSS("background-color", rest)
  }
  await hoverSurface(page.getByRole("button", { name: "Primär", exact: true }), "--primary-hover")
  const dockPrimary = page.getByRole("button", { name: "Dock primär" })
  await hoverSurface(dockPrimary, "--primary-hover")
  await expect(dockPrimary).toHaveCSS("filter", "none")
  const dockRemove = page.getByRole("button", { name: "Dock löschen" })
  await expect(dockRemove).toHaveCSS("color", await token(dockRemove, "--status-offline-text"))
  await hoverSurface(dockRemove, "--danger-hover")
  // A question is deleted from its menu, where the entry looks like that of every other row menu.
  await page.getByRole("button", { name: deQuizz.list.actionsFor.replace("{{index}}", "1") }).click()
  for (const [name, ink, surface] of [
    [deQuizz.list.move, "--ink", "--surface-3"],
    [deQuizz.list.remove, "--status-offline-text", "--status-offline-bg"],
  ] as const) {
    const item = page.getByRole("menuitem", { name })
    const color = await token(item, ink)
    const box = await item.boundingBox()
    await expect(item).toHaveCSS("color", color)
    await expect(item).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
    await item.hover()
    await expect(item).toHaveCSS("background-color", await token(item, surface))
    await expect(item).toHaveCSS("color", color)
    expect(await item.boundingBox()).toEqual(box)
  }
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await hoverSurface(page.getByRole("combobox"), "--surface-2")

  const tab = page.getByRole("tab", { name: /Medien/ })
  const icon = tab.locator("svg")
  const badge = tab.getByText("2")
  const badgeFill = await background(badge)
  await tab.hover()
  await expectNav(tab, "hover")
  await expect(icon).toHaveCSS("color", await token(tab, "--ink-medium"))
  await expect(badge).toHaveCSS("background-color", badgeFill)
  const active = page.getByRole("tab", { selected: true })
  await active.hover()
  await expectNav(active, "selected", "surface")
})

test("disabled primary actions are quiet grey in the console and unchanged on the stage", async ({ page }) => {
  await open(page, "controls")
  for (const name of ["primary", "Fieldset-gesperrt", "Dock gesperrt"]) {
    const button = page.getByRole("button", { name, exact: true })
    await expect(button).toHaveCSS("background-color", await token(button, "--surface-3"))
    await expect(button).toHaveCSS("color", await token(button, "--ink-medium"))
    await expect(button).toHaveCSS("opacity", "1")
    await expect(button).toHaveCSS("border-top-width", "0px")
  }
  await open(page, "stage")
  const stage = page.getByRole("button", { name: "Bühne gesperrt" })
  await expect(stage).toHaveCSS("background-color", await token(stage, "--color-primary"))
  await expect(stage).toHaveCSS("opacity", "0.6")
})

test("H06: the stage language switch uses its own hover surface", async ({ page }) => {
  await open(page, "stage")
  await hoverSurface(page.getByRole("combobox"), "--color-field-cream")
})

// The header marks its current entry with a yellow bar, the drawer with a surface.
async function expectNav(target: Locator, state: "rest" | "hover" | "selected", marker: "bar" | "surface" = "bar") {
  const selected = state === "selected"
  const bar = selected && marker === "bar"
  const surface = state === "hover" ? "--surface-2" : selected && !bar ? "--surface-4" : undefined
  const fill = surface ? await token(target, surface) : "rgba(0, 0, 0, 0)"
  await expect(target).toHaveCSS("color", await token(target, selected ? "--ink" : "--ink-medium"))
  await expect(target).toHaveCSS("background-color", fill)
  await expect(target).toHaveCSS("box-shadow", "none")
  await expect(target).toHaveCSS("outline-style", "none")
  await expect(target).toHaveCSS("transform", "none")
  await expect(target).toHaveCSS("text-decoration-line", "none")
  await expect(target.locator("span[aria-hidden]")).toHaveCount(0)
  expect(await target.evaluate(el => {
    const after = getComputedStyle(el, "::after")
    return [
      getComputedStyle(el).borderWidth, getComputedStyle(el, "::before").content,
      after.content !== "none" && [after.height, after.backgroundColor],
    ]
  })).toEqual(["0px", "none", bar && ["4px", await token(target, "--color-accent")]])
}

async function expectMenuItem(target: Locator, current: boolean) {
  await expect(target).toHaveCSS("background-color", await token(target, current ? "--surface-4" : "--surface-3"))
  await expect(target).toHaveCSS("color", await token(target, current ? "--ink" : "--ink-muted"))
  await expect(target).toHaveCSS("outline-style", "none")
}

test("main navigation keeps one yellow bar and stable tab geometry", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, "navigation")
  const tabs = page.getByRole("navigation").getByRole("tab")
  const results = tabs.filter({ hasText: deManager.tabs.results })
  const catalog = tabs.filter({ hasText: deManager.tabs.catalog })
  const proposals = tabs.filter({ hasText: deManager.tabs.submissions })
  const badge = proposals.getByText("1")
  await expectNav(results, "selected")
  await expectNav(catalog, "rest")
  for (const [ink, surface] of [
    ["--ink-medium", "--surface"], ["--ink-medium", "--surface-2"],
    ["--ink", "--surface"], ["--ink", "--surface-4"], ["--ink-muted", "--surface-3"],
  ] as const) {
    const ratio = contrastRatio(await cssValue(results, ink), await cssValue(results, surface))
    expect(ratio, `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5)
  }
  await page.evaluate(() => document.fonts.ready)
  const geometry = () => tabs.evaluateAll(items => items.map(el => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return [x, y, width, height, getComputedStyle(el).fontWeight]
  }))
  const initial = await geometry()
  const badgeColors = () => Promise.all([background(badge), cssValue(badge, "color")])
  const colors = await badgeColors()
  expect(colors).toEqual([await token(badge, "--surface-3"), await token(badge, "--ink-muted")])
  await catalog.hover()
  await expectNav(catalog, "hover")
  await expectNav(results, "selected")
  expect(await geometry()).toEqual(initial)
  await results.hover()
  await expectNav(results, "selected")
  await expectNav(catalog, "rest")
  expect(await geometry()).toEqual(initial)
  await proposals.click()
  await expectNav(proposals, "selected")
  await expectNav(results, "rest")
  expect(await badgeColors()).toEqual(colors)
  expect(await geometry()).toEqual(initial)
  await page.keyboard.press("ArrowRight")
  const selected = page.getByRole("navigation").getByRole("tab", { selected: true })
  await expect(selected).toBeFocused()
  await expect(selected).toHaveCSS("outline-style", "solid")
  await expect(selected).toHaveCSS("outline-width", "2px")
  await page.emulateMedia({ forcedColors: "active" })
  await expect.poll(() => background(selected)).not.toBe(await background(results))
  await expect(selected).toHaveCSS("outline-style", "solid")
})

for (const language of ["de", "en", "es", "fr", "it", "zh"]) {
  test(`every tab fits beside the header actions in ${language} at 920px and 1024px`, async ({ page }) => {
    await page.setViewportSize({ width: 920, height: 768 })
    await open(page, "navigation", language)
    const navigation = page.getByRole("navigation")
    await expect(navigation.getByRole("tab")).toHaveCount(6)
    await expect(page.locator("html")).toHaveAttribute("lang", language)
    await page.evaluate(() => document.fonts.ready)
    for (const width of [920, 1024]) {
      await page.setViewportSize({ width, height: 768 })
      await expect.poll(() => navigation.evaluate((el) => el.scrollWidth - el.clientWidth), {
        message: `${language} at ${width}px`,
      }).toBe(0)
      // Nobody logs out by a near miss: 24px on both sides, and the button says what it does.
      const actions = page.locator("header button")
      const [profile, logout, gear] = await actions.evaluateAll((all) => (all as HTMLElement[]).slice(-3).map((el) => {
        const { left, right } = el.getBoundingClientRect()
        return { left, right, word: el.innerText.trim() }
      }))
      expect(logout.word, `${language} at ${width}px`).not.toBe("")
      expect(logout.left - profile.right, `${language} at ${width}px`).toBeCloseTo(24, 1)
      expect(gear.left - logout.right, `${language} at ${width}px`).toBeCloseTo(24, 1)
    }
  })
}

test("gear and profile share the main navigation states, menu items those of the other menus", async ({ page }) => {
  await open(page, "navigation")
  const gear = page.getByRole("button", { name: deManager.tabs.adminMenu.label })
  const profile = page.getByRole("button", { name: deManager.tabs.profile })
  const quiz = page.getByRole("menuitem", { name: deManager.tabs.quizz, exact: true })
  await expectNav(gear, "rest")
  await gear.hover()
  await expectNav(gear, "hover")
  await gear.click()
  await quiz.hover()
  await expectMenuItem(quiz, false)
  await quiz.click()
  await expectNav(gear, "selected")
  await gear.hover()
  await expectNav(gear, "selected")
  await gear.click()
  await expect(quiz).toHaveAttribute("aria-current", "page")
  await quiz.hover()
  await expectMenuItem(quiz, true)
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("menuitem", { name: deManager.tabs.klassen })).toHaveCSS("outline-style", "solid")
  await page.keyboard.press("Escape")
  await expect(gear).toHaveCSS("outline-style", "solid")
  await profile.hover()
  await expectNav(profile, "hover")
  await profile.click()
  await expectNav(profile, "selected")
  await expectNav(gear, "rest")
})

test.describe("mobile navigation", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test("drawer preserves selection and never latches hover on touch", async ({ page }) => {
    await open(page, "navigation")
    await page.getByRole("button", { name: deManager.aria.openNav }).tap()
    expect(await page.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(false)
    const drawer = page.getByRole("dialog")
    const active = drawer.getByRole("tab", { selected: true })
    const other = drawer.getByRole("tab", { name: deManager.tabs.catalog })
    await expectNav(active, "selected", "surface")
    await other.hover()
    await other.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
    await expectNav(other, "rest")
    await expectNav(active, "selected", "surface")
  })
})

test("H26: the console logo responds when it leads to Play", async ({ page }) => {
  await open(page, "navigation")
  const brand = page.getByRole("button", { name: deManager.tabs.play, exact: true })
  await hoverSurface(brand, "--surface-2")
  await brand.click()
  await expect(page.getByRole("tab", { name: deManager.tabs.play })).toHaveAttribute("aria-selected", "true")
})

test("empty media library keeps one upload action and puts all scopes first", async ({ page }) => {
  await open(page, "navigation")
  await page.getByRole("tab", { name: deManager.tabs.media }).click()
  await expect(page.getByText(deManager.media.emptyHeadline)).toBeVisible()
  await expect.soft(page.getByRole("button", { name: deManager.media.upload, exact: true })).toHaveCount(1)
  await expect(page.getByTestId("media-upload-btn")).toBeVisible()
  const scopes = page.getByRole("group", { name: deManager.media.scope.label })
  await expect(scopes.getByRole("button").first()).toHaveText(deManager.media.scope.all)
})

test("H08: passive media metadata leaves the card and its actions stable", async ({ page }) => {
  await open(page, "media")
  const card = page.getByRole("article", { name: "Beispiel" })
  const image = card.locator("img")
  const remove = card.getByRole("button", { name: deManager.media.delete })
  const details = card.getByRole("button", { name: deManager.media.details })
  const bounds = await card.boundingBox()
  const imageBounds = await image.boundingBox()
  // The border surrounds the whole tile, and the picture is never cropped.
  await expect(card).toHaveCSS("border-top-width", "2px")
  expect(imageBounds!.x).toBeGreaterThanOrEqual(bounds!.x + 2)
  expect(imageBounds!.y).toBeGreaterThanOrEqual(bounds!.y + 2)
  await expect(image).toHaveCSS("object-fit", "contain")
  // Only the preview has a surface, the info icon below it has none.
  const preview = image.locator("..")
  await expect(details).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  await card.getByText("Beispiel", { exact: true }).hover()
  await image.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))
  expect(await image.boundingBox()).toEqual(imageBounds)
  await details.hover()
  await expect(details).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  await expect(preview).toHaveCSS("background-color", await token(preview, "--surface-3"))
  // The bin is a quiet icon and turns red only under the pointer or the keyboard focus.
  await expect(remove).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  await remove.hover()
  await expect(remove).toHaveCSS("background-color", await token(remove, "--status-offline-bg"))
  await expect(remove).toHaveCSS("color", await token(remove, "--status-offline-text"))
  expect(await card.boundingBox()).toEqual(bounds)
  expect(await image.boundingBox()).toEqual(imageBounds)
})

for (const [width, height, deviceScaleFactor] of [[375, 667, 2], [390, 844, 3], [440, 956, 3]] as const) {
  test.describe(`Touch ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor })

    test("H01: media controls are visible, separate and at least 44px", async ({ page }) => {
      await open(page, "media")
      expect(await page.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(false)
      const card = page.getByRole("article", { name: "Beispiel" })
      const remove = card.getByRole("button", { name: deManager.media.delete })
      const details = card.getByRole("button", { name: deManager.media.details })
      for (const button of [details, remove]) {
        await expect(button).toBeVisible()
        const box = await button.boundingBox()
        expect(box?.width).toBeGreaterThanOrEqual(44)
        expect(box?.height).toBeGreaterThanOrEqual(44)
        expect(await button.evaluate((el) => {
          for (let current: Element | null = el; current; current = current.parentElement) {
            if (getComputedStyle(current).opacity !== "1") return false
          }
          return true
        })).toBe(true)
      }
      await expect(remove).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
      await remove.tap()
      const confirm = page.getByRole("alertdialog")
      await expect(confirm).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(confirm).toBeHidden()
      await expect(remove).toBeFocused()
      // The focus is back by keyboard, so the bin is red.
      await expect(remove).toHaveCSS("background-color", await token(remove, "--status-offline-bg"))
      await card.locator("img").tap()
      const info = page.getByRole("dialog")
      await expect(info).toBeVisible()
      await expect(confirm).toBeHidden()
      await page.keyboard.press("Escape")
      await expect(info).toBeHidden()
      await expect(details).toBeFocused()
    })
  })
}
