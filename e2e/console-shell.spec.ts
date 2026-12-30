// Real console and shared controls, bundled in memory with no running server.
import { expect, test, type Locator, type Page } from "@playwright/test"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const origin = "https://console-fixture.invalid"
const phone = { width: 375, height: 667 }
const largePhone = { width: 390, height: 844 }
const tablet = { width: 820, height: 1180 }
const desktop = { width: 1366, height: 768 }
const web = fileURLToPath(new URL("../packages/web/", import.meta.url))
const entry = fileURLToPath(new URL("./fixtures/console-harness.tsx", import.meta.url))
let html = ""
let script = ""

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const fromWeb = (path: string) => import(new URL(`../packages/web/node_modules/${path}`, import.meta.url).href)
  const { build } = await fromWeb("vite/dist/node/index.js")
  const { default: tailwind } = await fromWeb("@tailwindcss/vite/dist/index.mjs")
  const bundle = await build({
    root: web,
    configFile: false,
    envDir: false,
    logLevel: "error",
    plugins: [tailwind()],
    define: { __APP_VERSION__: '"e2e"' },
    resolve: {
      alias: {
        "@razzoozle/web": join(web, "src"),
        "@razzoozle/common": join(web, "../common/src"),
      },
      dedupe: ["react", "react-dom", "@tanstack/react-router"],
    },
    build: {
      write: false,
      copyPublicDir: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  let js = ""
  let css = ""
  for (const file of bundle.output) {
    if (file.type === "chunk") js += file.code
    else if (file.fileName.endsWith(".css")) css += String(file.source)
  }
  html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`
  script = js
})

async function open(page: Page, viewport: typeof phone, path = "/manager/config/play", lang = "de") {
  await page.setViewportSize(viewport)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript((value) => localStorage.setItem("i18nextLng", value), lang)
  await page.route("**/*", (route) => {
    const url = route.request().url()
    if (url === origin + path) return route.fulfill({ contentType: "text/html", body: html })
    if (url === origin + "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script })
    return route.abort()
  })
  await page.goto(origin + path)
}

async function box(locator: Locator) {
  await expect(locator).toBeVisible()
  const rect = await locator.boundingBox()
  if (!rect) throw new Error("Element has no box")
  return rect
}

async function shoot(page: Page, name: string) {
  const directory = process.env.DP12_SHOTS_DIR
  if (directory) {
    await page.evaluate(() => document.fonts.ready.then(() => {}))
    const { width, height } = page.viewportSize()!
    await page.screenshot({ path: join(directory, `${name}-${width}x${height}.png`), animations: "disabled" })
  }
}

const contrastRatio = (control: Locator) =>
  control.evaluate((el) => {
    const context = document.createElement("canvas").getContext("2d")!
    const luminance = (color: string) => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    let surface = el
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") {
      surface = surface.parentElement
    }
    const [dark, light] = [luminance(getComputedStyle(el).color), luminance(getComputedStyle(surface).backgroundColor)].sort((a, b) => a - b)
    return (light + 0.05) / (dark + 0.05)
  })

const consolePrimary = "rgb(12, 49, 73)"

async function expectOutline(control: Locator, offset = "2px") {
  await expect(control).toBeFocused()
  await expect(control).toHaveCSS("outline-style", "solid")
  await expect(control).toHaveCSS("outline-width", "2px")
  await expect(control).toHaveCSS("outline-offset", offset)
  await expect(control).toHaveCSS("outline-color", consolePrimary)
}

const lineBoxes = (locator: Locator) => locator.evaluate((el) => {
  const text = document.createRange()
  text.selectNodeContents(el)
  return Array.from(text.getClientRects(), ({ top, bottom }) => ({ top, bottom }))
})

test.describe("short touch viewport", () => {
  test.use({ hasTouch: true })

  for (const [path, field] of [["/", "pin-input-digit-0"], ["/manager", "login-username"]]) {
    test(`short entry viewport only hides navigation during input on ${path}`, async ({ page }) => {
      await open(page, { width: 667, height: 375 }, path)
      const header = page.locator(".entry header")
      const footer = page.locator(".entry footer")
      await expect(header).toBeInViewport({ ratio: 1 })
      await expect(footer).toBeInViewport({ ratio: 1 })
      await page.getByTestId(field).focus()
      await expect(header).toBeHidden()
      await expect(footer).toBeHidden()
      await page.setViewportSize(phone)
      await expect(header).toBeVisible()
      await page.setViewportSize({ width: 683, height: 384 })
      await expect(header).toBeHidden()
      const submit = page.getByTestId(path === "/" ? "join-submit" : "login-submit")
      await submit.focus()
      await expect(header).toBeVisible()
      await expect(footer).toBeVisible()
      await page.getByTestId(field).focus()
      await submit.click()
      await expect(page.getByRole("alert")).toBeInViewport()
    })
  }
})

test("PIN entry follows keyboard focus and keeps help reachable above the keyboard", async ({ page }) => {
  await open(page, phone, "/")
  const send = page.getByTestId("join-submit")
  const first = page.getByTestId("pin-input-digit-0")
  const pupils = page.locator(".pupil")
  await expect(pupils).toHaveCount(2)
  await expect(pupils.first()).toHaveCSS("transition-duration", "0s")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await expect(pupils.first()).toHaveCSS("transition-property", "transform")
  await expect(pupils.first()).toHaveCSS("transition-duration", "0.17s")
  await page.emulateMedia({ reducedMotion: "reduce" })
  const gaze = () => pupils.first().evaluate(el => getComputedStyle(el).transform)
  const start = await gaze()
  await send.click()
  await expect(first).toBeFocused()
  await page.keyboard.type("023")
  await expect(page.getByTestId("pin-input-digit-3")).toBeFocused()
  expect(await gaze()).not.toBe(start)
  await send.focus()
  await page.keyboard.press("Tab")
  const suggest = page.locator('a[href="/submit"]')
  await expect(suggest).toBeFocused()
  await expect(suggest).toHaveCSS("outline-style", "solid")
  expect((await box(suggest)).height).toBeGreaterThanOrEqual(44)
  await page.setViewportSize({ width: phone.width, height: 407 })
  await send.click()
  await expect(page.getByTestId("pin-input-digit-3")).toBeFocused()
  for (const item of [first, page.getByRole("alert"), send]) {
    await expect(item).toBeInViewport({ ratio: 1 })
  }
})

test("Pupille bleibt bei allen sechs Feldern im Auge", async ({ page }) => {
  await open(page, phone, "/")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const eyes = page.locator(".brand-word .auge circle")
  const pupils = page.locator(".brand-word .pupil")
  const positions = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]
  for (const viewport of [phone, largePhone, { width: 440, height: 956 }]) {
    await page.setViewportSize(viewport)
    for (const [digit, x] of positions.entries()) {
      await page.getByTestId(`pin-input-digit-${digit}`).focus()
      await expect(pupils.first()).toHaveCSS("--gaze", `${x}px`)
      for (const i of [0, 1]) {
        const pupilLocator = pupils.nth(i)
        await pupilLocator.evaluate(pupil => Promise.all(pupil.getAnimations().map(animation => animation.finished)))
        const ring = await eyes.nth(i).evaluate((eye: SVGCircleElement) => {
          const bounds = eye.getBoundingClientRect()
          const scale = bounds.width / (2 * eye.r.baseVal.value)
          // The yellow circle extends one SVG unit under the ring.
          const radius = (eye.r.baseVal.value - 1) * scale
          return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, radius, scale }
        })
        const pupil = await box(pupilLocator)
        const dx = pupil.x + pupil.width / 2 - ring.x
        const dy = pupil.y + pupil.height / 2 - ring.y
        expect(dx).toBeCloseTo(x * ring.scale, 0)
        expect(dy).toBeCloseTo(6 * ring.scale, 0)
        expect(ring.radius - pupil.width / 2 - Math.hypot(dx, dy)).toBeGreaterThan(0)
      }
    }
  }
})

for (const viewport of [phone, largePhone, tablet, desktop]) {
  test(`login aligns and identifies missing fields at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport, "/manager")
    const form = page.locator("form")
    const username = page.getByTestId("login-username")
    const password = page.getByTestId("login-password")
    await expect(form).toBeVisible()
    await expect(form.locator('label[for="manager-username"]')).toBeInViewport()
    await expect(form.locator('label[for="manager-password"]')).toBeInViewport()
    await expect(password).toHaveAttribute("type", "password")
    await form.getByRole("button", { name: "Passwort zeigen" }).click()
    await expect(password).toHaveAttribute("type", "text")
    await form.getByRole("button", { name: "Passwort verbergen" }).click()
    await expect(password).toHaveAttribute("type", "password")
    await shoot(page, "login")
    const card = await box(form.locator(".."))
    expect.soft(Math.abs(card.x + card.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1)

    const submit = page.getByTestId("login-submit")
    await submit.click()
    await shoot(page, "login-error")
    const error = form.getByRole("alert")
    await expect.soft(username).toBeFocused({ timeout: 500 })
    await expect.soft(username).toHaveAttribute("aria-invalid", "true", { timeout: 500 })
    await expect.soft(password).toHaveAttribute("aria-invalid", "true", { timeout: 500 })
    await expect.soft(error).toHaveText("Benutzername und Passwort erforderlich", { timeout: 500 })
    await username.fill("Ada")
    await expect(username).not.toHaveAttribute("aria-invalid", "true")
    await expect.soft(error).toBeVisible({ timeout: 500 })
    await submit.click()
    await expect.soft(password).toBeFocused({ timeout: 500 })
    await expect.soft(password).toHaveAccessibleDescription("Benutzername und Passwort erforderlich", { timeout: 500 })
    await password.fill("fixture")
    await expect(error).toHaveCount(0)

    await page.route(`${origin}/api/login`, (route) => route.fulfill({ status: 401 }))
    await submit.click()
    await expect(page.getByText("Ungültiger Benutzername oder Passwort")).toBeVisible()
  })
}

for (const viewport of [{ width: 360, height: 667 }, phone, largePhone, tablet]) {
  test(`mobile play header and drawer at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport)
    const header = page.locator(".console-shell > header")
    const menu = header.getByRole("button", { name: "Navigation öffnen" })
    const logout = header.getByRole("button", { name: "Abmelden" })
    const [a, b] = await Promise.all([box(menu), box(logout)])
    await shoot(page, "play")
    expect.soft((await box(header)).height).toBeLessThanOrEqual(80)
    expect.soft(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThanOrEqual(1)
    expect(await header.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual((await box(header)).width)
    await menu.click()
    const group = page.getByRole("dialog").getByText("Spielbetrieb", { exact: true })
    await expect(group).toBeVisible()
    await shoot(page, "drawer")
    expect.soft(await contrastRatio(group)).toBeGreaterThanOrEqual(4.5)
  })
}

for (const viewport of [{ width: 1280, height: 800 }, desktop, { width: 1920, height: 1080 }]) {
  test(`desktop tab spacing and keyboard menu at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport)
    const tab = page.getByRole("tab", { selected: true })
    const [button, label] = await Promise.all([box(tab), box(tab.getByText("Spielen", { exact: true }))])
    expect.soft(Math.abs(2 * (label.x - button.x) + label.width - button.width)).toBeLessThanOrEqual(1)
    await page.getByRole("button", { name: "Verwaltung", exact: true }).focus()
    await page.keyboard.press("Enter")
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible()
    await shoot(page, "admin-menu")
    const group = menu.getByText("Inhalte", { exact: true })
    expect.soft(await contrastRatio(group)).toBeGreaterThanOrEqual(4.5)
    const items = menu.getByRole("menuitem")
    await expectOutline(items.nth(0), "-2px")
    await page.keyboard.press("ArrowDown")
    await expectOutline(items.nth(1), "-2px")
  })
}

for (const [viewport, lang] of [[phone, "de"], [largePhone, "de"], [tablet, "de"], [phone, "fr"], [tablet, "fr"]] as const) {
  test(`options buttons and stacked dialogs at ${viewport.width}px (${lang})`, async ({ page }) => {
    await open(page, viewport, "/manager/config/play", lang)
    await page.getByTestId("quizz-row-quiz-1").click()
    await page.getByTestId("play-options-btn").click()
    const panel = page.getByTestId("play-options-panel")
    const title = panel.getByRole("heading")
    const close = panel.getByRole("button", { name: lang === "fr" ? "Fermer" : "Schliessen" })
    const apply = panel.getByTestId("play-options-apply-btn")
    await expect(apply).toBeVisible()
    await shoot(page, lang === "fr" ? "options-fr" : "options")
    const button = await box(apply)
    const lines = await lineBoxes(apply.locator("div"))
    expect.soft(lines[0].top - button.y).toBeGreaterThanOrEqual(6)
    expect.soft(button.y + button.height - lines.at(-1)!.bottom).toBeGreaterThanOrEqual(6)
    expect.soft((await box(panel.getByTestId("play-options-cancel-btn"))).height).toBe(44)
    const [heading, icon] = await Promise.all([box(title), box(close.locator("svg"))])
    expect.soft(Math.abs(heading.y + heading.height / 2 - icon.y - icon.height / 2)).toBeLessThanOrEqual(2)
    expect.soft(await contrastRatio(close)).toBeGreaterThanOrEqual(3)

    await panel.locator('input[value="accuracy"]').check()
    await page.keyboard.press("Escape")
    const warning = page.getByTestId("play-options-discard-panel")
    await expect(warning).toBeVisible()
    await shoot(page, lang === "fr" ? "discard-fr" : "discard")
    // Radix disables pointer events on the lower dialog. Use the paint order
    // with hit testing enabled there to see whether the second scrim covers it.
    const [lower, upper] = await Promise.all([box(panel), box(warning)])
    const y = Math.max(1, Math.min(lower.y + 12, upper.y - 2))
    expect(await panel.evaluate((el, point) => {
      const scrims = Array.from(el.parentElement!.querySelectorAll<HTMLElement>(".fixed.inset-0.bg-overlay"))
      const elements = [el as HTMLElement, ...scrims]
      const previous = elements.map((node) => node.style.pointerEvents)
      elements.forEach((node) => { node.style.pointerEvents = "auto" })
      const hit = document.elementFromPoint(point.x, point.y)
      elements.forEach((node, i) => { node.style.pointerEvents = previous[i] })
      return scrims.length === 2 && hit === scrims[1]
    }, { x: viewport.width / 2, y })).toBe(true)
  })
}

test("shared form controls use the pinned primary and one keyboard outline", async ({ page }) => {
  await open(page, phone, "/manager/fixture-controls")
  const stage = page.getByRole("button", { name: "Stage primary" })
  const consoleButton = page.getByRole("button", { name: "Console primary" })
  await expect(stage).toBeVisible()
  await shoot(page, "controls")
  expect.soft(await contrastRatio(stage)).toBeGreaterThanOrEqual(4.5)
  expect.soft(await contrastRatio(consoleButton)).toBeGreaterThanOrEqual(4.5)
  await expect(consoleButton).toHaveCSS("color", "rgb(255, 255, 255)")
  await expect(consoleButton).toHaveCSS("background-color", consolePrimary)
  for (const check of [page.getByRole("checkbox"), page.getByRole("radio")]) {
    await expect.soft(check).toHaveCSS("background-color", consolePrimary, { timeout: 500 })
  }

  const fields = [
    page.getByRole("checkbox"), page.getByRole("radio"), page.getByRole("textbox", { name: "Text" }),
    page.getByRole("combobox"), page.getByLabel("Date"),
  ]
  const borders = await Promise.all(fields.map((field) => field.evaluate((el) => getComputedStyle(el).borderTopColor)))
  await consoleButton.focus()
  for (const [index, control] of fields.entries()) {
    await page.keyboard.press("Tab")
    await expectOutline(control)
    // Tailwind can serialize zero-width rings as shadow layers.
    const shadows = await control.evaluate((el) => getComputedStyle(el).boxShadow)
    expect.soft(Array.from(shadows.matchAll(/(-?[\d.]+)px/g)).every(([, size]) => Number(size) === 0)).toBe(true)
    await expect.soft(control).toHaveCSS("border-top-color", borders[index], { timeout: 500 })
  }
  await shoot(page, "controls-focus")
})

for (const viewport of [phone, largePhone, tablet, { width: 1280, height: 720 }, desktop]) {
  test(`text-only results keep the question and table readable at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport, "/manager/config/results")
    const remove = page.getByRole("button", { name: "Ergebnis löschen" })
    await expect(remove).toBeVisible()
    expect.soft(await contrastRatio(remove)).toBeGreaterThanOrEqual(3)
    await page.getByText("Result one", { exact: true }).click()
    await page.evaluate(() => {
      const fixture = window as unknown as { serverEvent: (_event: string, _data: unknown) => void }
      fixture.serverEvent("results:data", {
        id: "result-1", subject: "Result one", date: "2026-01-01T10:00:00.000Z",
        players: [{ username: "Ada", points: 100, rank: 1 }, { username: "Eli", points: 0, rank: 2 }],
        questions: [{
          question: "Welche Stadt liegt an der Aare?", type: "choice", time: 20,
          answers: ["Basel", "Bern"], solutions: [1], playerAnswers: [{ playerName: "Ada", answerId: 1 }],
        }],
      })
    })
    const dialog = page.getByRole("dialog")
    const question = dialog.getByText("Welche Stadt liegt an der Aare?", { exact: true })
    await expect(question).toBeVisible()
    await shoot(page, "results")
    const points = dialog.getByRole("columnheader").last()
    const player = dialog.getByRole("columnheader").first()
    const [panel, text, first, last] = await Promise.all([box(dialog), box(question), box(player), box(points)])
    expect.soft(text.x - panel.x).toBeLessThanOrEqual(60)
    expect.soft(last.x - first.x - first.width).toBeGreaterThanOrEqual(130)
    expect.soft(new Set((await lineBoxes(points)).map((rect) => rect.top)).size).toBe(1)
    if (viewport.width < 640) await expect(points).toHaveAccessibleName("Punkte")
    await expect.soft(dialog.getByRole("heading")).toHaveCSS("font-size", "18px")
    expect.soft(await contrastRatio(dialog.getByText("1 von 1"))).toBeGreaterThanOrEqual(4.5)
    expect.soft(await contrastRatio(dialog.getByText("Keine Antwort"))).toBeGreaterThanOrEqual(4.5)
  })
}
