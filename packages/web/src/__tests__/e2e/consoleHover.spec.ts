import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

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
            const noop = () => {}
            export const socketClient = { connected: true, emit: noop, on: noop, off: noop }
            export const useSocket = () => ({ socket: socketClient, isConnected: true })
            export const useEvent = noop
            export const useClockSync = noop
            export const getClientId = () => "fixture-client"
            export const revokeSession = async () => true
          `
          if (id !== `\0${ENTRY}`) return
          return `
            import "@razzoozle/web/index.css"
            import { createElement as h, Fragment } from "react"
            import { createRoot } from "react-dom/client"
            import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router"
            import { Image, Pencil, Trash2 } from "lucide-react"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
            import Button from "@razzoozle/web/components/Button"
            import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
            import { IconBarButton } from "@razzoozle/web/components/ui/ActionFooter.primitives"
            import ListRow from "@razzoozle/web/features/manager/components/console/ListRow"
            import NavItem from "@razzoozle/web/features/manager/components/console/NavItem"
            import SelectableRow from "@razzoozle/web/features/manager/components/console/SelectableRow"
            import Configurations from "@razzoozle/web/features/manager/components/configurations"
            import MediaCard from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/MediaCard"
            import { QuestionTypeSelector } from "@razzoozle/web/features/quizz/components/QuestionTypeSelector"
            import QuizzEditorCard from "@razzoozle/web/features/quizz/components/QuizzEditorCard"

            const noop = () => {}
            const action = (key, icon, destructive) => ({ key, label: key, icon, onClick: noop, destructive })
            const dock = (key, intent, disabled) => h(IconBarButton, {
              action: { key, label: key, intent, disabled, disabledReason: "Quiz fehlt", iconName: "Play", onClick: noop },
              hintOpen: false,
            })
            const media = h(MediaCard, {
              item: { id: "demo", filename: "Beispiel.png", url: "/thumbnail.svg", size: 100, type: "image", category: "questions", source: "upload", uploadedAt: "2026-12-25T00:00:00Z" },
              isSelected: false, handleCardSelect: () => noop, handleDelete: noop,
            })
            const panels = {
              media,
              rows: h(Fragment, null,
                h(SelectableRow, { title: "Gewählt", selected: true }),
                h(SelectableRow, { title: "Andere Wahl" }),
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
                  index: 0, canDelete: true, onClick: noop, onDuplicate: noop, onDelete: noop, onMove: noop,
                }),
              ),
              stage: h(Fragment, null, h(LanguageSwitcher), h(Button, { disabled: true }, "Bühne gesperrt")),
            }
            window.renderConsoleHover = async (panel) => {
              await i18n.changeLanguage("de")
              await loadRouteTranslations("/manager/config/results")
              const root = createRoot(document.getElementById("root"))
              if (panel === "logo") {
                const rootRoute = createRootRoute()
                const route = createRoute({ getParentRoute: () => rootRoute, path: "/manager/config/$tab",
                  component: () => h(Configurations, { data: { quizz: [], results: [], submissions: [], klassenEnabled: false } }),
                })
                const router = createRouter({ routeTree: rootRoute.addChildren([route]), history: createMemoryHistory({ initialEntries: ["/manager/config/results"] }) })
                root.render(h(RouterProvider, { router }))
              } else {
                root.render(h("main", { className: panel === "stage" ? "cream-field" : "console-shell", style: { width: 280 } }, panels[panel]))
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

async function open(page: Page, panel: string) {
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
  await page.evaluate((name) => (window as unknown as {
    renderConsoleHover: (panel: string) => Promise<void>
  }).renderConsoleHover(name), panel)
}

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

test("H02/H03/H04: only the hovered row body or action responds", async ({ page }) => {
  await open(page, "rows")
  const selected = page.getByRole("radio", { checked: true })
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
  await expect(remove).toHaveCSS("color", await token(remove, "--status-offline-text"))
  await hoverSurface(remove, "--danger-hover")
  await expect(resultRow).toHaveCSS("background-color", resultFill)

  const trigger = page.getByTestId("question-type-trigger")
  await hoverSurface(trigger, "--surface-2")
  await trigger.click()
  await expect(trigger).toHaveCSS("background-color", await token(trigger, "--accent-tint"))
  await hoverSurface(page.getByTestId("question-type-option-boolean"), "--surface-2")
  const choice = page.getByRole("option", { selected: true })
  await expect(choice).toHaveCSS("background-color", await token(choice, "--accent-tint"))
})

test("H04/H05/H06/H07/H09/H30: control states and hover channels stay distinct", async ({ page }) => {
  await open(page, "controls")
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
  for (const name of ["Dock löschen", deQuizz.question.deleteQuestion]) {
    const remove = page.getByRole("button", { name })
    await expect(remove).toHaveCSS("color", await token(remove, "--status-offline-text"))
    await hoverSurface(remove, "--danger-hover")
  }
  await hoverSurface(page.getByRole("combobox"), "--surface-2")

  const tab = page.getByRole("tab", { name: /Medien/ })
  const icon = tab.locator("svg")
  const badge = tab.getByText("2")
  const iconColor = await cssValue(icon, "color")
  const badgeFill = await background(badge)
  await hoverSurface(tab, "--surface-2")
  await expect(icon).toHaveCSS("color", iconColor)
  await expect(badge).toHaveCSS("background-color", badgeFill)
  const active = page.getByRole("tab", { selected: true })
  await active.hover()
  await expect(active).toHaveCSS("background-color", await token(active, "--accent-tint"))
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

test("H26: the console logo responds when it leads to Play", async ({ page }) => {
  await open(page, "logo")
  const brand = page.getByRole("button", { name: deManager.tabs.play, exact: true })
  await hoverSurface(brand, "--surface-2")
  await brand.click()
  await expect(page.getByRole("tab", { name: deManager.tabs.play })).toHaveAttribute("aria-selected", "true")
})

test("H08: passive media metadata leaves the card and its actions stable", async ({ page }) => {
  await open(page, "media")
  const card = page.getByRole("article", { name: "Beispiel.png" })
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
  const detailsFill = await background(details)
  await card.getByText("Beispiel.png", { exact: false }).hover()
  await image.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))
  expect(await image.boundingBox()).toEqual(imageBounds)
  await expect(details).toHaveCSS("background-color", detailsFill)
  await hoverSurface(details, "--surface-3")
  await hoverSurface(remove, "--danger-hover")
  expect(await card.boundingBox()).toEqual(bounds)
  expect(await image.boundingBox()).toEqual(imageBounds)
})

for (const [width, height, deviceScaleFactor] of [[375, 667, 2], [390, 844, 3], [440, 956, 3]] as const) {
  test.describe(`Touch ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor })

    test("H01: media controls are visible, separate and at least 44px", async ({ page }) => {
      await open(page, "media")
      expect(await page.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(false)
      const card = page.getByRole("article", { name: "Beispiel.png" })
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
      const fill = await background(remove)
      await remove.tap()
      const confirm = page.getByRole("alertdialog")
      await expect(confirm).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(confirm).toBeHidden()
      await expect(remove).toBeFocused()
      await expect(remove).toHaveCSS("background-color", fill)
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
