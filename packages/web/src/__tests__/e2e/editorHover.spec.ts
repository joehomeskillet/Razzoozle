// Real-browser hover of the question editor controls (H27 to H29): locked
// controls stay still, active ones react once, removing shows the danger pair
// at rest, text keeps its contrast on light themes, and touch leaves no hover behind. Needs no server.
// Run from packages/web: playwright test --config src/__tests__/e2e/playwright.config.ts editorHover
// Set HOVER_SHOTS_DIR to keep screenshots.
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

const SRC = fileURLToPath(new URL("../../", import.meta.url))
const FIXTURE_URL = "https://editor-hover-fixture.invalid/"
const ENTRY = "editor-hover-fixture"
const SOCKET = "editor-hover-socket"

const fixture = { js: "", css: "" }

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
        enforce: "pre",
        resolveId(id) {
          if (id === ENTRY || id === SOCKET) return `\0${id}`
        },
        load(id) {
          if (id === `\0${SOCKET}`) return `
            const noop = () => {}
            const socket = { connected: true, emit: noop, on: noop, off: noop, onAny: noop, offAny: noop }
            export const socketClient = socket
            export const getClientId = () => "client-0"
            export const useSocket = () => ({ socket, isConnected: true, clientId: "client-0", reconnect: noop })
            export const useEvent = noop
          `
          if (id !== `\0${ENTRY}`) return
          return `
          import "@razzoozle/web/index.css"
          import { createElement as el } from "react"
          import { createRoot } from "react-dom/client"
          import Select from "@razzoozle/web/components/Select"
          import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
          import QuizzEditorSidebar from "@razzoozle/web/features/quizz/components/QuizzEditorSidebar"
          import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
          import { applyTheme } from "@razzoozle/web/features/theme/apply"
          import { useThemeStore } from "@razzoozle/web/features/theme/store"
          import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
          import i18n from "@razzoozle/web/i18n"

          window.renderEditor = async (questions, { colorPrimary, backgroundImage }) => {
            await i18n.changeLanguage("en")
            if (backgroundImage) {
              useThemeStore.getState().setTheme({
                ...DEFAULT_THEME,
                backgrounds: { ...DEFAULT_THEME.backgrounds, managerGame: backgroundImage },
              })
            }
            if (colorPrimary) {
              // The public submit form uses the game theme, not the console scope.
              document.getElementById("root").className = ""
              applyTheme({ ...DEFAULT_THEME, colorPrimary })
            }
            createRoot(document.getElementById("root")).render(
              el(QuizzEditorProvider, { initialData: { id: "quiz-1", subject: "Animals", questions } },
                el(Select, { "data-testid": "select" }, el("option", null, "One")),
                el(Select, { "data-testid": "select-locked", disabled: true }, el("option", null, "One")),
                el(QuizzEditorSidebar),
                el("main", null, el(QuestionEditor)),
              ),
            )
          }
        `
        },
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: ENTRY, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

type Question = Record<string, unknown>

const openEditor = (page: Page, ...questions: Question[]) => open(page, questions)

/** With a theme colour, the editor renders as on the public submit form. */
const open = async (
  page: Page,
  questions: Question[],
  theme: { colorPrimary?: string; backgroundImage?: string } = {},
) => {
  await page.route("**/*", (route) =>
    route.request().url() === FIXTURE_URL
      ? route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"></head><body><div id="root" class="console-shell"></div></body></html>',
        })
      : route.abort(),
  )
  await page.goto(FIXTURE_URL)
  await page.addStyleTag({ content: fixture.css })
  // End colours at once; the duration is Tailwind's default.
  await page.addStyleTag({ content: "*, ::before, ::after { transition: none !important; animation: none !important }" })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "renderEditor" in window)
  await page.evaluate(
    ([list, options]) =>
      (window as unknown as { renderEditor: (..._: unknown[]) => Promise<void> }).renderEditor(list, options),
    [questions.map((question) => ({ question: "Which one?", cooldown: 5, time: 20, ...question })), theme] as const,
  )
  await expect(page.locator("main")).toBeVisible()
}

/** Exercise the shipped @supports fallbacks in Chromium. */
const disableColorMix = (page: Page) =>
  page.evaluate(() => {
    function changeSupport(rules: CSSStyleSheet | CSSGroupingRule) {
      for (const [index, rule] of Array.from(rules.cssRules).entries()) {
        if (rule instanceof CSSSupportsRule && rule.conditionText.includes("color-mix(")) {
          const condition = rule.conditionText.startsWith("not ") ? "(color: black)" : "(color: invalid)"
          const body = Array.from(rule.cssRules, (child) => child.cssText).join("\n")
          rules.deleteRule(index)
          rules.insertRule(`@supports ${condition} { ${body} }`, index)
        } else if (rule instanceof CSSGroupingRule) {
          changeSupport(rule)
        }
      }
    }
    for (const sheet of document.styleSheets) changeSupport(sheet)
  })

const shoot = async (target: Locator, name: string) => {
  const dir = process.env.HOVER_SHOTS_DIR
  if (dir) await target.screenshot({ path: join(dir, `${name}.png`) })
}

const look = (locator: Locator) =>
  locator.evaluate((element) => {
    const { backgroundColor, color, boxShadow, opacity, filter, cursor } = getComputedStyle(element)
    const { x, y, width, height } = element.getBoundingClientRect()
    return { backgroundColor, color, boxShadow, opacity, filter, cursor, box: [x, y, width, height] }
  })

/** WCAG contrast of the text on the backgrounds painted behind it. */
const contrast = (locator: Locator) =>
  locator.evaluate((element) => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
    const luminance = (...layers: (string | HTMLImageElement)[]) => {
      for (const layer of ["white", ...layers]) {
        if (layer instanceof HTMLImageElement) {
          context.globalAlpha = Number(getComputedStyle(layer).opacity)
          context.drawImage(layer, 0, 0, 1, 1)
          context.globalAlpha = 1
        } else {
          context.fillStyle = layer
          context.fillRect(0, 0, 1, 1)
        }
      }
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const behind: (string | HTMLImageElement)[] = []
    for (let node: Element | null = element; node; node = node.parentElement) {
      const image = node.querySelector<HTMLImageElement>(":scope > img[aria-hidden]")
      if (image?.naturalWidth) behind.unshift(image)
      behind.unshift(getComputedStyle(node).backgroundColor)
    }
    const [dark, light] = [luminance(...behind), luminance(...behind, getComputedStyle(element).color)].sort(
      (a, b) => a - b,
    )
    return (light + 0.05) / (dark + 0.05)
  })

/** Style at rest and with the mouse on the centre, plus whether the mouse really hit it. */
const hover = async (page: Page, target: Locator, shown = target) => {
  await target.scrollIntoViewIfNeeded()
  await page.mouse.move(0, 0)
  const rest = await look(shown)
  const { x, y, width, height } = (await target.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  expect(await target.evaluate((element) => element.matches(":hover"))).toBe(true)
  return { rest, over: await look(shown) }
}

const REMOVE = { backgroundColor: "rgb(254, 226, 226)", color: "rgb(153, 27, 27)" }

const expectLocked = async (page: Page, target: Locator) => {
  await expect(target).toBeDisabled()
  const { rest, over } = await hover(page, target)
  expect(over).toEqual(rest)
  expect(over.cursor).toBe("not-allowed")
}

/** The danger pair shows at rest; hovering only darkens its surface. */
const expectRemoves = async (page: Page, target: Locator, pair: Partial<typeof REMOVE> = REMOVE) => {
  await expect(target).toBeEnabled()
  const { rest, over } = await hover(page, target)
  expect(rest).toMatchObject(pair)
  expect(over.backgroundColor).not.toBe(rest.backgroundColor)
  expect(over).toEqual({ ...rest, backgroundColor: over.backgroundColor })
  expect(await contrast(target)).toBeGreaterThanOrEqual(4.5)
  await page.mouse.move(0, 0)
  expect(await contrast(target)).toBeGreaterThanOrEqual(4.5)
}

/** Only the surface changes, and not to the danger colour. */
const expectNeutral = async (page: Page, target: Locator) => {
  await expect(target).toBeEnabled()
  const { rest, over } = await hover(page, target)
  expect(over.backgroundColor).not.toBe(rest.backgroundColor)
  expect(over.backgroundColor).not.toBe(REMOVE.backgroundColor)
  expect(over).toEqual({ ...rest, backgroundColor: over.backgroundColor })
}

const PIXEL = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='90'/%3E"
const DARK_BACKGROUND = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='90'%3E%3Crect width='160' height='90' fill='black'/%3E%3C/svg%3E"
const choice = (count: number) => ({
  type: "choice",
  answers: ["Basel", "Bern", "Genf", "Lugano"].slice(0, count),
  solutions: [0],
})
const slot = (count: number) => ({ options: ["a", "b", "c"].slice(0, count), correctIndex: 0 })
const items = (count: number) => {
  const list = ["1", "2", "3"].slice(0, count).map((id) => ({ id, label: id }))
  return { type: "sequencing", items: list, correctOrder: list.map(({ id }) => id), sequencingDraft: "4" }
}
const zone = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }

// Removing is offered only above the minimum.
const removals: { type: string; least: Question; more: Question }[] = [
  {
    type: "type-answer",
    least: { type: "type-answer", acceptedAnswers: ["a"] },
    more: { type: "type-answer", acceptedAnswers: ["a", "b"] },
  },
  {
    type: "sentence-builder",
    least: { type: "sentence-builder", chunks: ["a", "b"] },
    more: { type: "sentence-builder", chunks: ["a", "b", "c"] },
  },
  { type: "sequencing", least: items(2), more: items(3) },
  {
    type: "fill-blank",
    least: { type: "fill-blank", slots: [slot(2)], segments: ["", ""] },
    more: { type: "fill-blank", slots: [slot(3), slot(3)], segments: ["", "", ""] },
  },
  {
    type: "matching",
    least: { type: "matching", leftItems: [{ label: "l", ...slot(2) }] },
    more: { type: "matching", leftItems: [{ label: "l", ...slot(3) }, { label: "r", ...slot(3) }] },
  },
  {
    type: "drop-pin",
    least: { type: "drop-pin", media: { type: "image", url: PIXEL }, hotspotSpace: "image", hotspots: [zone] },
    more: { type: "drop-pin", media: { type: "image", url: PIXEL }, hotspotSpace: "image", hotspots: [zone, zone] },
  },
]
const removers = (page: Page) => page.locator("main button:has(svg.lucide-x)")

for (const { type, least, more } of removals) {
  test(`${type}: removing shows danger, darkens on hover and is gone at the minimum`, async ({ page }) => {
    await openEditor(page, least)
    await expect(removers(page)).toHaveCount(0)
    await openEditor(page, more)
    const active = await removers(page).all()
    expect(active.length).toBeGreaterThan(0)
    for (const button of active) await expectRemoves(page, button)
    await shoot(page.locator("main"), `${type}-remove`)
  })

  test(`${type}: adding hovers with a neutral surface`, async ({ page }) => {
    await openEditor(page, more)
    const plus = type === "type-answer"
      ? await page.getByRole("button", { name: "Add another spelling" }).all()
      : await page.locator("main button:has(svg.lucide-plus)").all()
    expect(plus.length).toBeGreaterThan(0)
    for (const button of plus) await expectNeutral(page, button)
    await shoot(page.locator("main"), `${type}-add`)
  })
}

test("a full answer list offers no more adding", async ({ page }) => {
  await openEditor(page, choice(4))
  await expect(page.locator("main button:has(svg.lucide-plus)")).toHaveCount(0)
})

test("removing a tile stays quiet on its colour and readable", async ({ page }) => {
  await openEditor(page, choice(2))
  await expect(removers(page)).toHaveCount(0)
  await openEditor(page, choice(4))
  await expect(removers(page)).toHaveCount(4)
  for (const button of await removers(page).all()) {
    await expectNeutral(page, button)
    expect(await contrast(button)).toBeGreaterThanOrEqual(4.5)
    await page.mouse.move(0, 0)
    expect(await contrast(button)).toBeGreaterThanOrEqual(4.5)
  }
  await shoot(page.locator("main"), "choice-remove")
})

for (const question of [items(3), { type: "sentence-builder", chunks: ["a", "b", "c"] }]) {
  test(`${question.type}: move buttons react only when they can move`, async ({ page }) => {
    await openEditor(page, question)
    const up = page.locator("main button:has(svg.lucide-arrow-up)")
    const down = page.locator("main button:has(svg.lucide-arrow-down)")
    await expectLocked(page, up.first())
    await expectNeutral(page, up.last())
    await expectNeutral(page, down.first())
    await expectLocked(page, down.last())
  })
}

test("primary editor actions hover only while they can run", async ({ page }) => {
  await openEditor(page, { type: "sentence-builder", chunks: ["a", "b"] })
  const generate = page.getByRole("button", { name: "Split into blocks" })
  await expectNeutral(page, generate)
  await page.getByTestId("sentence-builder-sentence").fill("")
  await expectLocked(page, generate)

  await openEditor(page, { type: "vokabelliste" })
  const create = page.getByRole("button", { name: "Create Questions" })
  await expectLocked(page, create)
  await expect(removers(page)).toHaveCount(0)
  await page.getByPlaceholder("Word", { exact: true }).fill("Hund")
  await expectNeutral(page, create)
  await page.locator("main button:has(svg.lucide-plus)").click()
  await expectRemoves(page, removers(page).first())
})

for (const [colorPrimary, colorMix] of [
  ["#ffffff", true],
  ["#7c3aed", true],
  ["#777777", true],
  ["#777777", false],
] as const) {
  test(`primary editor actions stay readable with ${colorPrimary} (color-mix: ${colorMix})`, async ({ page }) => {
    const expectReadable = async (target: Locator) => {
      if (!colorMix) await disableColorMix(page)
      await expectNeutral(page, target)
      expect((await look(target)).backgroundColor).toBe("rgb(249, 250, 251)")
      expect(await contrast(target)).toBeGreaterThanOrEqual(4.5)
      await page.mouse.move(0, 0)
      expect(await contrast(target)).toBeGreaterThanOrEqual(4.5)
    }
    await open(page, [{ type: "sentence-builder", chunks: ["a", "b"] }], { colorPrimary })
    await expectReadable(page.getByRole("button", { name: "Split into blocks" }))
    await shoot(page.locator("main"), `primary-${colorPrimary.slice(1)}-${colorMix}`)
    await open(page, [{ type: "vokabelliste" }], { colorPrimary })
    await page.getByPlaceholder("Word", { exact: true }).fill("Hund")
    await expectReadable(page.getByRole("button", { name: "Create Questions" }))
  })
}

test("removing stays readable on the public form", async ({ page }) => {
  // Of these forms, the public page has the first two.
  for (const { type, more } of removals.slice(0, 2)) {
    await open(page, [more], { colorPrimary: "#ffffff" })
    const active = await removers(page).all()
    expect(active.length).toBeGreaterThan(0)
    for (const button of active) await expectRemoves(page, button)
    await shoot(page.locator("main"), `public-${type}-remove`)
  }
})

test("the correct-answer switch lifts its mark and keeps its surface", async ({ page }) => {
  await openEditor(page, choice(2))
  const toggle = page.locator("main button[aria-pressed]").nth(1)
  const mark = toggle.locator("span")
  for (const pressed of ["false", "true"]) {
    await expect(toggle).toHaveAttribute("aria-pressed", pressed)
    await expect(mark.locator("svg")).toHaveCount(pressed === "true" ? 1 : 0)
    const { rest, over } = await hover(page, toggle, mark)
    expect(over.boxShadow).not.toBe(rest.boxShadow)
    expect(over).toEqual({ ...rest, boxShadow: over.boxShadow })
    await shoot(page.locator("main"), `correct-${pressed}`)
    await toggle.click()
  }
})

test("a slide reacts on its own surface, not under its action buttons", async ({ page }) => {
  await open(page, [choice(2), choice(3)], { backgroundImage: DARK_BACKGROUND })
  for (const slide of await page.locator("[id^=slide-][role=button]").all()) {
    await expect(slide.locator("img")).toHaveCount(0)
    const number = slide.locator("span").first()
    await page.mouse.move(0, 0)
    expect((await look(slide.locator(".."))).backgroundColor).toBe("rgb(255, 255, 255)")
    expect(await contrast(number)).toBeGreaterThanOrEqual(4.5)
    const { rest, over } = await hover(page, slide)
    expect(over).toEqual({ ...rest, backgroundColor: "rgb(249, 250, 251)" })
    expect(over.cursor).toBe("pointer")
    expect(await contrast(number)).toBeGreaterThanOrEqual(4.5)
    await shoot(slide.locator(".."), "slide")
    await slide.focus()
    await slide.locator("..").getByRole("checkbox").hover()
    expect(await look(slide)).toEqual(rest)
  }
})

test("a checked slide keeps its accent surface on hover", async ({ page }) => {
  await openEditor(page, choice(2), choice(3))
  const slide = page.locator("[id^=slide-][role=button]").last()
  const checkbox = slide.locator("..").getByRole("checkbox")
  const unselected = await look(slide)
  await expect(checkbox).toBeHidden()
  await slide.focus()
  await checkbox.click()
  await expect(checkbox).toBeChecked()
  await expect(slide).toHaveAttribute("aria-pressed", "true")
  const { rest, over } = await hover(page, slide)
  expect(rest.backgroundColor).not.toBe(unselected.backgroundColor)
  expect(over).toEqual(rest)
  await checkbox.click()
  await expect(checkbox).not.toBeChecked()
  expect((await hover(page, slide)).over.backgroundColor).toBe("rgb(249, 250, 251)")
})

test("selects show the pointer unless locked", async ({ page }) => {
  await openEditor(page, { type: "type-answer", acceptedAnswers: ["a"] })
  const cursor = async (locator: Locator) => (await look(locator)).cursor
  expect(await cursor(page.getByTestId("select"))).toBe("pointer")
  expect(await cursor(page.getByTestId("select-locked"))).toBe("not-allowed")
  expect(await cursor(page.getByRole("combobox", { name: "How closely must the answer match?" }))).toBe("pointer")
  expect(await cursor(page.getByRole("combobox", { name: "Points" }))).toBe("pointer")
})

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test("a tap leaves no hover colour behind", async ({ page }) => {
    await openEditor(page, choice(2))
    const add = page.locator("main button:has(svg.lucide-plus)")
    const rest = await look(add)
    await add.tap()
    await expect(removers(page)).toHaveCount(3)
    // The pressed colour ends with the tap.
    await expect.poll(async () => (await look(add)).backgroundColor).toBe(rest.backgroundColor)
    const removeRest = await look(removers(page).first())
    await add.tap()
    await expect(removers(page)).toHaveCount(4)
    await removers(page).first().tap()
    await expect(removers(page)).toHaveCount(3)
    await expect.poll(async () => (await look(removers(page).first())).backgroundColor).toBe(removeRest.backgroundColor)
  })
})
