// Serverless, like standingsBounds.spec.ts. Text that Pixi draws has no DOM box,
// so the checks read the live scene. Set STAGE_SHOTS_DIR to keep the images.
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import deGame from "../../locales/de/game.json" with { type: "json" }

const src = fileURLToPath(new URL("../../", import.meta.url))
const entry = "scene-text-fixture"
const socket = "scene-text-socket"
const url = "https://scene.invalid/"
const fixture = { js: "", css: "" }

test.beforeAll(async () => {
  test.setTimeout(240_000)
  const bundle = await build({
    root: join(src, ".."),
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": socket,
        "@razzoozle/web": src.replace(/\/$/, ""),
        "@razzoozle/common": join(src, "../../common/src"),
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: entry,
        enforce: "pre",
        resolveId(id) {
          if (id === entry || id === socket) return "\0" + id
        },
        load(id) {
          if (id === "\0" + socket) return `
            const noop = () => {}
            export const socketClient = { connected: true, emit: noop, on: noop, off: noop }
            export const getClientId = () => "client"
            export const useSocket = () => ({ socket: socketClient, isConnected: true, clientId: "client" })
            export const useEvent = noop
            export const useClockSync = noop
          `
          if (id !== "\0" + entry) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement as h } from "react"
            import { createRoot } from "react-dom/client"
            import { Application } from "pixi.js"
            import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
            import { ExperienceDisplay } from "@razzoozle/web/features/game/components/display/ExperienceDisplay"
            import { useDisplayTypeScale } from "@razzoozle/web/features/game/hooks/useDisplayTypeScale"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            const init = Application.prototype.init
            Application.prototype.init = function (options) {
              window.pixiApp = this
              return init.call(this, options)
            }
            const DisplayLayout = ({ children }) => {
              useDisplayTypeScale()
              return h("div", { className: "display-kiosk cream-field relative h-dvh w-dvw overflow-hidden" }, children)
            }
            let root
            // The same props as pages/display/play.tsx and pages/party/manager/$gameId.tsx.
            window.renderScene = async ({ data, beamer, lang }) => {
              await i18n.changeLanguage(lang)
              await loadRouteTranslations("/party/manager/game-1")
              useManagerStore.setState({ gameId: "game-1", inviteCode: "123456" })
              root ??= createRoot(document.getElementById("root"))
              const content = h(ExperienceDisplay, { data })
              const props = { statusName: "SELECT_ANSWER", manager: true, contentTransitionKey: data.mode }
              root.render(beamer
                ? h(DisplayLayout, null,
                    h("div", { className: "display-stage h-full w-full" },
                      h(GameWrapper, { ...props, presenterLayout: "experience-immersive", managerKioskFullBleed: true, controls: false }, content)))
                : h("div", { className: "flex h-dvh w-full" },
                    h(GameWrapper, { ...props, fullBleedCanvas: data.mode === "flowerBattle", onNext: () => {}, onBack: () => {} }, content)))
            }
          `
        },
      },
    ],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: "esnext",
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected one bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

const LONG = "Alexandrine Wüthrich-Montgomery"
const names = [LONG, "DZ-Harald Zimmermann", "WWWWWWWWWWWWWWWWWWWW", "Mia", "Jérôme-Maximilian B."]
type Fish = { progress: number }
const envelope = { phase: "question", answered: 4, total: 12, revision: 1, phaseDurationMs: 20_000 }
const deepSea = (fish: Fish[]) => ({
  ...envelope,
  mode: "deepSeaEscape",
  payload: {
    mode: "deepSea",
    data: {
      background: { seed: "7", recipeVersion: 1 },
      players: fish.map(({ progress }, i) => ({
        playerId: `p${i}`, name: names[i] ?? `DZ-Spielerin ${i + 1}`, rank: i + 1,
        score: 12_400 - i * 310, streak: 0, answered: i % 2 === 0, progress,
      })),
    },
  },
})
const teamIds = ["red", "blue", "green", "yellow"]
const pyramid = (steps: number[]) => ({
  ...envelope,
  mode: "pyramidClimb",
  payload: {
    mode: "pyramid",
    data: {
      stepCount: 12,
      background: { seed: "7", recipeVersion: 1 },
      teamSteps: steps.map((step, i) => ({
        teamId: teamIds[i], name: teamIds[i], rank: i + 1, score: 4000 - i, step,
        delta: 0, answeredCount: 2, memberCount: 5,
      })),
    },
  },
})
/** Unknown team ids keep their name, the longest a garden can show. */
const garden = (teams: string[]) => ({
  ...envelope,
  mode: "flowerBattle",
  payload: {
    mode: "flowerBattle",
    data: {
      state: {
        phase: "round1", powerups: [], background: { seed: "7", recipeVersion: 1 },
        teams: teams.map((name, i) => ({
          name, members: ["a", "b"], hp: 100, shield: 0, effects: [], growthStage: 10 - i, sunPoints: 2,
        })),
      },
    },
  },
})

const sizes = [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 3840, height: 2160 },
]

const upright = [{ width: 1080, height: 1920 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]

async function show(page: Page, data: object, { beamer = true, lang = "de" } = {}) {
  if (page.url() !== url) {
    await page.route("**/*", route => route.request().url() === url
      ? route.fulfill({ contentType: "text/html", body: '<!DOCTYPE html><div id="root"></div>' })
      : route.fulfill({ status: 404 }))
    await page.goto(url)
    await page.addStyleTag({ content: fixture.css })
    await page.addScriptTag({ type: "module", content: fixture.js })
    await page.waitForFunction(() => "renderScene" in window)
  }
  await page.evaluate(options =>
    (window as unknown as { renderScene: (opts: unknown) => Promise<void> }).renderScene(options),
  { data, beamer, lang })
  await page.locator('[data-ready="true"] canvas').waitFor({ timeout: 60_000 })
  // Rubik, the camera and the last glide.
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1500)
}

type SceneText = {
  label: string, text: string, fontSize: number, resolution: number
  left: number, right: number, top: number, bottom: number
}

/** Every text and fish on screen in CSS px; a number of the standings counts as one text. `dom` is the HTML at the bottom of the race. */
function readScene(page: Page): Promise<{ texts: SceneText[], fish: SceneText[], hud: SceneText[], dom: SceneText[] }> {
  return page.evaluate(() => {
    type Node = {
      label: string, text?: string, visible: boolean, children: Node[], resolution: number, parent: Node
      style?: { fontSize: number }, worldTransform: { d: number }
      getBounds: () => { minX: number, maxX: number, minY: number, maxY: number }
    }
    const { stage } = (window as unknown as { pixiApp: { stage: Node } }).pixiApp
    const texts: SceneText[] = []
    const fish: SceneText[] = []
    const hud: SceneText[] = []
    const add = (found: SceneText[], node: Node, first: Node, text: string) => {
      const { minX, maxX, minY, maxY } = node.getBounds()
      if (maxX < 0 || minX > innerWidth) return
      found.push({
        label: node.label, text, fontSize: (first.style?.fontSize ?? 0) * first.worldTransform.d,
        resolution: first.resolution / first.worldTransform.d,
        left: minX, right: maxX, top: minY, bottom: maxY,
      })
    }
    const visit = (node: Node) => {
      if (!node.visible) return
      if (node.text !== undefined) add(texts, node, node, node.text)
      else if (/^hud-(value|score|overflow)/.test(node.label)) {
        const digits = node.children.filter(({ label }) => label !== "hud-zero-slash")
        add(texts, node, digits[0], digits.map(({ text }) => text).join(""))
      } else if (node.label === "fishSprite") add(fish, node, node, node.parent.parent.label)
      else if (node.label === "presenter-hud-graphics") add(hud, node, node, "")
      else node.children.forEach(visit)
    }
    visit(stage)
    const dom = [...document.querySelectorAll('[data-testid="deep-sea-bottom-hud"] > * > *')].map(element => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return { label: element.getAttribute("data-testid") ?? "", text: "", fontSize: 0, resolution: 1, left, right, top, bottom }
    })
    return { texts, fish, hud, dom }
  })
}

async function shoot(page: Page, name: string) {
  const dir = process.env.STAGE_SHOTS_DIR
  const { width, height } = page.viewportSize()!
  if (dir) await page.screenshot({ path: join(dir, `${name}-${width}x${height}.png`) })
}

type Bounds = Pick<SceneText, "left" | "right" | "top" | "bottom">

const crossing = (a: Bounds, b: Bounds, slack = 1) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > slack && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > slack

/** The names in the standings. */
const hudNames = (texts: SceneText[]) => texts.filter(t => t.label.startsWith("hud-name-"))

async function expectReadable(page: Page) {
  const { width, height } = page.viewportSize()!
  const { texts, fish, hud, dom } = await readScene(page)
  const names = texts.filter(t => t.label === "fishNameLabel")
  expect(texts.length).toBeGreaterThan(3)
  expect(texts.filter(t => t.fontSize < 0.022 * height)).toEqual([])
  expect(texts.filter(t => t.left < 0 || t.top < 0 || t.right > width || t.bottom > height)).toEqual([])
  // Drawn at the size shown, not stretched.
  expect(texts.filter(t => t.resolution < 1)).toEqual([])
  expect(texts.flatMap((a, i) => texts.slice(i + 1).filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
  // Fish sway, so their boxes breathe by a fraction of a pixel.
  expect([...texts, ...hud, ...dom].flatMap(a => fish.filter(b => crossing(a, b, 2)).map(b => [a, b]))).toEqual([])
  expect([...hud, ...dom].flatMap(a => names.filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
  expect(fish.filter(f => f.top < 0 || f.bottom > height)).toEqual([])
  return texts
}

const field = (count: number, progress: (i: number) => number) =>
  deepSea(Array.from({ length: count }, (_, i) => ({ progress: progress(i) })))
const scenes = {
  "sea-start": field(20, () => 0),
  "sea-equal": field(20, () => 0.25),
  "sea-mixed": field(20, i => 0.25 - i * 0.004),
  "sea-finish": { ...field(20, i => 1 - i * 0.004), phase: "resolution" },
  "pyramid-top": pyramid([12, 12, 12, 12]),
  "pyramid-mixed": pyramid([9, 7, 5, 3]),
  garden: garden(teamIds),
  "garden-long": garden([LONG, LONG + "1", "Mia", "blue"]),
}

/** 4:3 and 16:10 cut the sides off, a window without full screen and 21:9 the top and bottom. */
const ratios = [
  { width: 1600, height: 1200 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1920, height: 950 },
  { width: 1366, height: 657 },
  { width: 2560, height: 1080 },
]

for (const size of [...sizes, ...ratios]) {
  test(`a display shows large, separate names at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize(size)
    for (const [name, data] of Object.entries(scenes)) {
      await show(page, data)
      await shoot(page, name)
      const texts = await expectReadable(page)
      if (name === "sea-start") {
        expect(texts.filter(t => t.label === "fishNameLabel")).toHaveLength(20)
      }
      if (name.startsWith("pyramid")) {
        const fontSize = (target: Locator) => target.evaluate(element => parseFloat(getComputedStyle(element).fontSize))
        const ranks = await fontSize(page.getByTestId("pyramid-rank-row").locator("li").first())
        expect(ranks).toBeGreaterThanOrEqual(18)
        const hint = page.getByText(deGame.finalResults.pyramidRanking)
        expect(await fontSize(hint)).toBe(ranks)
        const { y, height } = (await hint.boundingBox())!
        expect(texts.filter(t => t.top < y + height - 1)).toEqual([])
      }
      if (name.startsWith("sea")) {
        expect(texts.filter(t => t.label === "fishNameLabel").map(t => t.text)).toEqual(
          expect.arrayContaining(names))
      }
      if (!name.startsWith("pyramid")) {
        expect(hudNames(texts)).toHaveLength(4)
        // The server accepts 20 letters; only the smallest beamer cuts a name of 31.
        const cut = hudNames(texts).filter(t => t.text.includes("…"))
        expect(size.width > 1024 ? cut : cut.filter(t => !t.label.includes(LONG))).toEqual([])
      }
    }
  })
}

test("Spanish and Italian team names fit side by side on the top step", async ({ page }) => {
  await page.setViewportSize(sizes[2])
  for (const lang of ["es", "it", "fr"]) {
    await show(page, scenes["pyramid-top"], { lang })
    await expectReadable(page)
  }
})

test("a class of 30 keeps most names at the start", async ({ page }) => {
  await page.setViewportSize(sizes[2])
  await show(page, field(30, () => 0))
  await shoot(page, "sea-30-start")
  const names = (await readScene(page)).texts.filter(t => t.label === "fishNameLabel")
  expect(names.length).toBeGreaterThanOrEqual(20)
  // The host has every name above its fish, clear of the fish in the lane before.
  await show(page, field(30, () => 0), { beamer: false })
  await shoot(page, "host-sea-30-start")
  const { texts, fish } = await readScene(page)
  const labels = texts.filter(t => t.label === "fishNameLabel")
  expect(labels).toHaveLength(30)
  expect(labels.flatMap(a => fish.filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
})

for (const size of [{ width: 1024, height: 768 }, sizes[1], sizes[2]]) {
  test(`the whole class stays on screen in the order of its points at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(size)
    for (const beamer of [true, false]) {
      for (const count of [2, 24, 30]) {
        // Each score as a share of the best one, as the server sends it. The last ones have none.
        const progress = (i: number) => Math.max(0, 1 - i / (count * 0.8))
        await show(page, { ...field(count, progress), phase: "resolution" }, { beamer })
        await shoot(page, `${beamer ? "" : "host-"}sea-class-${count}`)
        const drawn = new Map((await readScene(page)).fish.map(f => [f.text, f]))
        const fish = Array.from({ length: count }, (_, i) => drawn.get(`fish-p${i}`)!)
        expect(fish).not.toContain(undefined)
        const canvas = (await page.locator("canvas").first().boundingBox())!
        expect(fish.filter(f => f.left < 0 || f.right > canvas.width)).toEqual([])
        // Best first, by the middle: the drawings differ in length. Equal scores may stand apart, but never past a better one.
        const middle = fish.map(f => (f.left + f.right) / 2)
        const passed = middle.flatMap((x, i) => middle.filter((other, j) => progress(j) < progress(i) && other >= x))
        expect(passed).toEqual([])
      }
    }
  })
}

test("the whole class stays on screen when the window turns upright", async ({ page }) => {
  test.setTimeout(120_000)
  // Six scores of four children each.
  const progress = (i: number) => 1 - Math.floor(i / 4) / 5
  for (const beamer of [true, false]) {
    for (const scored of [false, true]) {
      await page.setViewportSize(sizes[1])
      await show(page, { ...field(24, i => scored ? progress(i) : 0), phase: "resolution" }, { beamer })
      for (const size of [...upright, sizes[1]]) {
        await page.setViewportSize(size)
        await page.waitForTimeout(800)
        await shoot(page, `${beamer ? "" : "host-"}sea-turned-${scored ? "race" : "start"}-${size.width}`)
        const drawn = new Map((await readScene(page)).fish.map(f => [f.text, f]))
        const fish = Array.from({ length: 24 }, (_, i) => drawn.get(`fish-p${i}`)!)
        expect(fish).not.toContain(undefined)
        const canvas = (await page.locator("canvas").first().boundingBox())!
        expect(fish.filter(f => f.left < 0 || f.right > canvas.width)).toEqual([])
        const middle = fish.map(f => (f.left + f.right) / 2)
        if (scored) expect(middle.flatMap((x, i) => middle.filter((other, j) => progress(j) < progress(i) && other >= x))).toEqual([])
      }
    }
  }
})

test("no fish covers the name of another child with equal points on the host", async ({ page }) => {
  test.setTimeout(120_000)
  for (const size of [{ width: 1024, height: 768 }, sizes[1], sizes[2], ...upright]) {
    await page.setViewportSize(size)
    for (const groups of [3, 2]) {
      // As many in front as in the middle and without points.
      const inFront = 24 / groups
      await show(page, { ...field(24, i => 1 - Math.floor(i / inFront) / (groups - 1)), phase: "resolution" }, { beamer: false })
      await shoot(page, `host-sea-equal-groups-${groups}`)
      const { texts, fish } = await readScene(page)
      const shown = texts.filter(t => t.label === "fishNameLabel")
      expect(shown.length).toBeGreaterThanOrEqual(12)
      const middles = shown.map(t => ({ ...t, left: (t.left + t.right) / 2 - 2, right: (t.left + t.right) / 2 + 2 }))
      const covered = middles.flatMap(name => fish.filter(f => crossing(name, f)).map(f => [name.text, f.text]))
      // An upright window has the width for two groups side by side. Of three, the leaders come first.
      const leaders = Array.from({ length: inFront }, (_, i) => [names[i] ?? `DZ-Spielerin ${i + 1}`, `fish-p${i}`]).flat()
      expect.soft(size.width < size.height && groups === 3 ? covered.filter(pair => pair.every(id => leaders.includes(id))) : covered,
        `${groups} groups at ${size.width}x${size.height}`).toEqual([])
    }
  }
})

test("40 fish leave out names instead of stacking them", async ({ page }) => {
  await page.setViewportSize(sizes[2])
  for (const progress of [0, 0.25]) {
    await show(page, field(40, () => progress))
    await shoot(page, `sea-40-${progress}`)
    const { texts } = await readScene(page)
    const shown = texts.filter(t => t.label === "fishNameLabel")
    expect(shown.map(t => t.text)).toContain(LONG)
    expect(shown.length).toBeGreaterThan(5)
    expect(shown.flatMap((a, i) => shown.slice(i + 1).filter(b => crossing(a, b)))).toEqual([])
  }
})

for (const size of [sizes[2], ...ratios]) {
  test(`names behind their fish stay apart at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(size)
    for (const count of [25, 34, 40]) {
      // Half of them at the finish, the rest 350 to 550px behind where nothing is cut off.
      const progress = (i: number) => i % 2 === 0 ? 1 : 1 - (350 + (i * 37) % 200) / 1180
      await show(page, { ...field(count, progress), phase: "resolution" })
      await shoot(page, `sea-finish-${count}`)
      const { texts, hud } = await readScene(page)
      const shown = texts.filter(t => t.label === "fishNameLabel")
      expect(shown.map(t => t.text)).toEqual(expect.arrayContaining(names.slice(0, 3)))
      expect(shown.flatMap((a, i) => shown.slice(i + 1).filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
      expect(shown.filter(t => t.left < 0 || t.right > size.width || crossing(t, hud[0]))).toEqual([])
    }
  })
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`names follow the window with motion ${reducedMotion}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion })
    for (const name of ["sea-finish", "pyramid-top", "garden"] as const) {
      await page.setViewportSize(sizes[0])
      await show(page, scenes[name])
      for (const size of [sizes[3], ratios[0], ratios[5], sizes[1]]) {
        await page.setViewportSize(size)
        await page.waitForTimeout(800)
        await expectReadable(page)
      }
    }
  })
}

test("a running scene draws text only when it changes", async ({ page }) => {
  await page.setViewportSize(sizes[2])
  await page.addInitScript(() => {
    const counter = Object.assign(window, { drawn: 0 })
    const context2d = CanvasRenderingContext2D.prototype as { fillText: (...args: never[]) => void }
    context2d.fillText = new Proxy(context2d.fillText, {
      apply(target, context, args) {
        counter.drawn += 1
        return Reflect.apply(target, context, args)
      },
    })
  })
  await show(page, scenes["sea-equal"])
  const drawn = () => page.evaluate(() => (window as unknown as { drawn: number }).drawn)
  const before = await drawn()
  expect(before).toBeGreaterThan(20)
  await page.waitForTimeout(1500)
  expect(await drawn()).toBe(before)
})

test("the host console keeps its sizes", async ({ page }) => {
  test.setTimeout(120_000)
  for (const [size, standings] of [[sizes[2], 27], [sizes[3], 36]] as const) {
    await page.setViewportSize(size)
    for (const [name, label, fontSize] of [
      ["sea-start", "fishNameLabel", size.height / 60],
      ["pyramid-top", "climber-label", size.height / 54],
      ["garden", "hud-name-Rot", standings],
    ] as const) {
      await show(page, scenes[name], { beamer: false })
      await shoot(page, `host-${name}`)
      const { texts } = await readScene(page)
      expect(texts.find(t => t.label === label)!.fontSize).toBeCloseTo(fontSize, 0)
    }
  }
})

test("the host pyramid ranking hint scales and clears the top-step team names", async ({ page }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const hint = page.getByText(deGame.finalResults.pyramidRanking)
  const hintSizes: number[] = []
  for (const size of [ratios[4], ratios[1], ratios[5]]) {
    await page.setViewportSize(size)
    await show(page, scenes["pyramid-top"], { beamer: false })
    await expect(hint).toBeInViewport({ ratio: 1 })
    const { x, y, width, height } = (await hint.boundingBox())!
    const canvas = (await page.locator('[data-ready="true"] canvas').boundingBox())!
    const bounds = { left: x - canvas.x, right: x + width - canvas.x, top: y - canvas.y, bottom: y + height - canvas.y }
    const names = (await readScene(page)).texts.filter(({ label }) => label === "climber-label")
    expect(names).toHaveLength(4)
    expect.soft(names.filter(name => crossing(name, bounds)), `${size.width}x${size.height}`).toEqual([])
    hintSizes.push(await hint.evaluate(element => parseFloat(getComputedStyle(element).fontSize)))
  }
  expect(hintSizes[2]).toBeGreaterThan(Math.max(hintSizes[0], hintSizes[1]))
})
