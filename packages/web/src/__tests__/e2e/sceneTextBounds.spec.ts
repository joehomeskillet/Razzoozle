// Serverless, like standingsBounds.spec.ts. Text that Pixi draws has no DOM box,
// so the checks read the live scene. Set STAGE_SHOTS_DIR to keep the images.
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { contrastRatio } from "../../features/manager/components/console/contrast"
import deGame from "../../locales/de/game.json" with { type: "json" }
import { disableColorMix } from "./disableColorMix"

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
            // window.receive(event, payload) stands in for the server.
            const listeners = {}
            window.receive = (event, payload) => listeners[event]?.(payload)
            export const useEvent = (event, listener) => { listeners[event] = listener }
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
            import { useLandscapeHeight } from "@razzoozle/web/components/landscapeFit"
            import { applyTheme } from "@razzoozle/web/features/theme/apply"
            import { sceneFromExperience } from "@razzoozle/web/features/theme/scene"
            import { useThemeStore } from "@razzoozle/web/features/theme/store"
            import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
            import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"

            const init = Application.prototype.init
            Application.prototype.init = async function (options) {
              window.pixiApp = this
              await window.sceneGate
              if (window.noWebGL) throw new Error("WebGL unavailable")
              return init.call(this, options)
            }
            const DisplayLayout = ({ children }) => {
              useDisplayTypeScale()
              return h("div", { className: "display-kiosk relative h-dvh w-dvw overflow-hidden" }, children)
            }
            const LandscapeHeight = () => h("output", { "data-testid": "landscape-height", hidden: true }, useLandscapeHeight("stage"))
            window.probeLandscape = (scene) => {
              document.documentElement.dataset.scene = scene
              createRoot(document.body.appendChild(document.createElement("div"))).render(h(LandscapeHeight))
            }
            window.showStandings = () => useManagerStore.setState({ terminalView: "recap_leaderboard" })
            window.applyDesign = (changes) => applyTheme({ ...DEFAULT_THEME, ...changes })
            window.setDisplayTheme = (changes) => useThemeStore.getState().setTheme({ ...DEFAULT_THEME, ...changes })
            let root
            // The same props as pages/display/play.tsx and pages/party/manager/$gameId.tsx.
            window.renderScene = async ({ data, beamer, lang }) => {
              await i18n.changeLanguage(lang)
              await loadRouteTranslations("/party/manager/game-1")
              useManagerStore.setState({ gameId: "game-1", inviteCode: "123456" })
              useManagerStore.getState().setExperienceTransition(data)
              document.documentElement.dataset.scene = sceneFromExperience(data)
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
  const scripts = bundle.output.filter(file => file.type === "chunk")
  if (scripts.length !== 1) throw new Error("Expected one scene fixture script")
  // Playwright can run beforeAll again in a reused worker.
  fixture.js = scripts[0]!.code
  fixture.css = bundle.output.flatMap(file =>
    file.type === "asset" && file.fileName.endsWith(".css") ? [String(file.source)] : [],
  ).join("")
})

const LONG = "Alexandrine Wüthrich-Montgomery"
const names = [LONG, "DZ-Harald Zimmermann", "WWWWWWWWWWWWWWWWWWWW", "Mia", "Jérôme-Maximilian B."]
type Fish = { progress: number }
const envelope = { phase: "question", answered: 4, total: 12, revision: 1, phaseDurationMs: 20_000 }
/** Equal points share a rank, as on the server: at the start the whole class is first. */
const deepSea = (fish: Fish[]) => ({
  ...envelope,
  mode: "deepSeaEscape",
  payload: {
    mode: "deepSea",
    data: {
      background: { seed: "7", recipeVersion: 1 },
      players: fish.map(({ progress }, i) => ({
        playerId: `p${i}`, name: names[i] ?? `DZ-Spielerin ${i + 1}`,
        rank: 1 + fish.filter((other) => other.progress > progress).length,
        score: Math.round(progress * 12_400), streak: 0, answered: i % 2 === 0, progress,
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
const garden = (state: object = {}) => ({
  ...envelope,
  mode: "flowerBattle",
  payload: {
    mode: "flowerBattle",
    data: {
      state: {
        phase: "round1", powerups: [], background: { seed: "7", recipeVersion: 1 },
        // The server sorts the teams by id.
        teams: [...teamIds].sort().map((name, i) => ({
          name, members: ["a", "b"], hp: 100, shield: 0, effects: ["umbrella_shield", "acid_rain", "locust_swarm"],
          growthStage: 10 - i, sunPoints: 3,
        })),
        ...state,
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

async function open(page: Page) {
  if (page.url() !== url) {
    await page.route("**/*", route => route.request().url() === url
      ? route.fulfill({ contentType: "text/html", body: '<!DOCTYPE html><body class="font-display"><div id="root"></div>' })
      : route.fulfill({ status: 404 }))
    await page.goto(url)
    await page.addStyleTag({ content: fixture.css })
    await page.addScriptTag({ type: "module", content: fixture.js })
    await page.waitForFunction(() => "renderScene" in window)
  }
}

const render = (page: Page, options: object) => page.evaluate(options =>
  (window as unknown as { renderScene: (opts: unknown) => Promise<void> }).renderScene(options), options)

async function show(page: Page, data: object, { beamer = true, lang = "de" } = {}) {
  await open(page)
  await render(page, { data, beamer, lang })
  await page.locator('[data-ready="true"] canvas').waitFor({ timeout: 60_000 })
  // Rubik, the camera and the last glide.
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1500)
}

type SceneText = {
  label: string, text: string, fontSize: number, resolution: number
  left: number, right: number, top: number, bottom: number
}

/**
 * Every text and fish on screen in CSS px from the corner of the canvas; a number of the standings counts as one text.
 * `dom` is the HTML at the bottom of the race.
 */
function readScene(page: Page): Promise<Record<"texts" | "fish" | "hud" | "dom" | "climbers", SceneText[]> & { canvas: { width: number, height: number } }> {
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
    const climbers: SceneText[] = []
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
      else if (/^climber-(label-plate|symbol|marker)$/.test(node.label)) add(climbers, node, node, "")
      else node.children.forEach(visit)
    }
    visit(stage)
    // The host has its toolbar above the canvas.
    const canvas = document.querySelector('[data-ready="true"] canvas')!.getBoundingClientRect()
    const dom = [...document.querySelectorAll('[data-testid="deep-sea-bottom-hud"] > * > *')].map(element => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return { label: element.getAttribute("data-testid") ?? "", text: "", fontSize: 0, resolution: 1, left, right, top: top - canvas.top, bottom: bottom - canvas.top }
    })
    return { texts, fish, hud, dom, climbers, canvas: { width: canvas.width, height: canvas.height } }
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

/** 26px on a beamer with 1366 x 768 pixels and the same share of every other one. */
const readable = ({ width, height }: { width: number, height: number }) => Math.min(height, width * 0.75) * 26 / 768

/** `text-stage-label`, which narrow screens limit by their width. */
const stageLabel = ({ width, height }: { width: number, height: number }) => Math.min(height * 0.0339, width * 0.019)

/** The garden draws no text. */
async function expectGarden(page: Page) {
  expect((await readScene(page)).texts).toEqual([])
  await expect(page.getByTestId("garden-team-overlay").getByTestId("plant-team-card")).toHaveCount(4)
  return expectGardenPanels(page)
}

/** Cards, chips and messages are HTML, large enough for the last row and never on top of each other. */
async function expectGardenPanels(page: Page) {
  const { width, height } = page.viewportSize()!
  const panels = await page.locator('[data-testid="plant-team-card"], [data-testid="flower-battle-top-row"] [data-testid^="hud-"]:not([data-testid="hud-countdown-display"]), [data-testid="flower-battle-top-row"] [role="timer"], [data-testid="time-bar-track"], [data-testid="flower-battle-season-row"], [data-testid="flower-event-bubble-card"]')
    .evaluateAll(elements => elements.map(element => {
      const texts = [...element.querySelectorAll("*"), element].filter(({ classList, childNodes }) =>
        !classList.contains("sr-only") && [...childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()))
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return {
        label: element.getAttribute("data-testid")!, text: element.textContent!, left, right, top, bottom,
        fontSize: Math.min(...texts.map(text => parseFloat(getComputedStyle(text).fontSize))),
        cut: texts.filter(text => text.scrollWidth > text.clientWidth && getComputedStyle(text).display !== "inline").map(text => text.textContent),
      }
    }))
  const cards = panels.filter(({ label }) => label === "plant-team-card")
  expect(cards).toHaveLength(4)
  expect(cards.filter(({ top }) => top < height * 0.6)).toEqual([])
  // The host sits close to a 4K screen: the upper limit of `text-stage-label`.
  const largest = await page.locator('[data-audience="display"]').count() ? Infinity : 44
  expect(panels.filter(({ fontSize }) => fontSize < Math.min(largest, stageLabel({ width, height })))).toEqual([])
  expect(panels.filter(({ cut }) => cut.length > 0)).toEqual([])
  expect(panels.filter(p => p.left < 0 || p.top < 0 || p.right > width || p.bottom > height)).toEqual([])
  expect(panels.flatMap((a, i) => panels.slice(i + 1).filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
  return panels
}

/** Four plants in the colours of their teams, each over its own card. */
async function expectStaticGarden(page: Page) {
  const size = page.viewportSize()!
  const panels = await expectGardenPanels(page)
  const plants = await page.locator('[data-testid^="garden-team-slot-"]').evaluateAll(slots => slots.map(slot => {
    const id = slot.getAttribute("data-team-id")!
    const plant = slot.querySelector("svg[data-growth-stage]")!
    const box = (element: Element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return { left, right, top, bottom }
    }
    const blossom = ["#petals", "#bud"].map(part => plant.querySelector(part)!).find(part => getComputedStyle(part).opacity !== "0")
    const shape = blossom?.querySelector("circle, ellipse, path")
    const probe = plant.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "rect"))
    probe.style.fill = `var(--flower-battle-petal-${id})`
    const inTeamColour = shape && getComputedStyle(shape).fill === getComputedStyle(probe).fill
    probe.remove()
    const card = slot.querySelector('[data-testid="plant-team-card"]')!
    /** Nothing else is painted on its middle. */
    const uncovered = [plant, card].map(element => {
      const { left, right, top, bottom } = (element === plant && blossom ? blossom : element).getBoundingClientRect()
      return element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
    })
    return {
      id, inTeamColour, uncovered, card: box(card), blossom: blossom && box(blossom),
      pot: box(plant.querySelector("#garden-pot")!), stem: box(plant.querySelector("#stem-lower")!),
    }
  }))
  expect(plants.map(({ id, inTeamColour, uncovered }) => [id, inTeamColour, uncovered])).toEqual(
    ["blue", "green", "red", "yellow"].map(id => [id, true, [true, true]]))
  for (const { id, card, blossom, pot, stem } of plants) {
    // From the blossom to the pot a grown plant takes a third of the screen, over its own card.
    expect(pot.bottom - blossom!.top, id).toBeGreaterThan(size.height / 3)
    // The team colour is large enough for the last row.
    expect(blossom!.bottom - blossom!.top, id).toBeGreaterThan(readable(size))
    expect(blossom!.bottom, id).toBeLessThan(pot.top)
    expect(stem.bottom, id).toBeGreaterThan(pot.top)
    expect(pot.bottom, id).toBeLessThanOrEqual(card.top)
    expect(Math.abs((pot.left + pot.right - card.left - card.right) / 2), id).toBeLessThan(2)
    expect(panels.filter(panel => crossing(panel, blossom!) || crossing(panel, pot)), id).toEqual([])
  }
}

/** Paired screen and host alike: many teachers project the host. */
async function expectReadable(page: Page, tightLanes = false) {
  const { texts, fish, hud, dom, canvas: { width, height } } = await readScene(page)
  const names = texts.filter(t => t.label === "fishNameLabel")
  expect(texts.length).toBeGreaterThan(3)
  expect(texts.filter(t => t.fontSize < readable(page.viewportSize()!))).toEqual([])
  expect(texts.filter(t => t.left < 0 || t.top < 0 || t.right > width || t.bottom > height)).toEqual([])
  // Drawn at the size shown, not stretched.
  expect(texts.filter(t => t.resolution < 1)).toEqual([])
  expect(texts.flatMap((a, i) => texts.slice(i + 1).filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
  // Fish sway, so their boxes breathe by a fraction of a pixel. The box of a text has room above
  // and below its letters, which a fish in the next lane may use.
  const lineRoom = tightLanes ? 8 : Math.max(2, height * 0.0055)
  expect(texts.flatMap(a => fish.filter(b => crossing(a, b, lineRoom)).map(b => [a, b]))).toEqual([])
  expect([...hud, ...dom].flatMap(a => fish.filter(b => crossing(a, b, 2)).map(b => [a, b]))).toEqual([])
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
  garden: garden(),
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

for (const [size, beamer] of [...sizes, ...ratios].flatMap(size => [[size, true], [size, false]] as const)) {
  test(`${beamer ? "a display" : "the host"} shows large, separate names at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize(size)
    for (const [name, data] of Object.entries(scenes)) {
      await show(page, data, { beamer })
      await shoot(page, `${beamer ? "" : "host-"}${name}`)
      if (name === "garden") {
        await expectGarden(page)
        continue
      }
      // The toolbar takes two lines of the host at 1024px, which leaves lanes of 19px for twenty fish.
      const texts = await expectReadable(page, !beamer && size.width === 1024)
      const narrow = size.width / size.height < 1.4
      if (name === "sea-start") {
        const shown = texts.filter(t => t.label === "fishNameLabel")
        // A pixel apart at any moment of the sway, not just within its tolerance.
        const { fish } = await readScene(page)
        expect(shown.flatMap(a => fish.filter(b => crossing(a, b, -1)).map(b => [a.text, b.text]))).toEqual([])
      }
      if (name.startsWith("pyramid")) {
        const fontSize = (target: Locator) => target.evaluate(element => parseFloat(getComputedStyle(element).fontSize))
        const ranks = await fontSize(page.getByTestId("pyramid-rank-row").locator("li").first())
        // The HTML of the host stops growing at 2.75rem.
        expect(ranks).toBeGreaterThanOrEqual(Math.min(stageLabel(size), beamer ? Infinity : 44))
        await expect(page.getByText(deGame.finalResults.pyramidRanking)).toHaveCount(0)
      }
      if (name.startsWith("sea")) {
        // With equal points nobody comes first. A screen narrower than 16:9 has no room for every long name then.
        const crowded = size.width / size.height < 1.7 && (name === "sea-start" || name === "sea-equal")
        // At the finish of a 4:3 screen the name of 31 letters, 11 more than the server accepts, takes the room of the second.
        const beside = narrow && name === "sea-finish" ? names.filter(other => other !== names[1]) : names
        const shown = texts.filter(t => t.label === "fishNameLabel").map(t => t.text)
        expect(shown).toEqual(expect.arrayContaining(crowded ? [LONG, "Mia"] : beside))
        // Nobody else, also when the whole class shares the first place.
        expect(shown.filter(name => !names.includes(name))).toEqual([])
        expect(texts.filter(t => t.label.startsWith("hud-score") && t.text.endsWith("%"))).toHaveLength(5)
      }
      if (name.startsWith("sea")) {
        expect(hudNames(texts)).toHaveLength(5)
        expect(texts.map(t => t.text)).toContain("und 15 weitere")
        // The server accepts 20 letters. Five chips at 4:3 cut only 20 wide ones and a name of 31.
        const cut = hudNames(texts).filter(t => t.text.includes("…"))
        expect(cut.filter(t => !narrow || ![LONG, names[2]!].some(name => t.label.endsWith(name)))).toEqual([])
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

for (const size of [sizes[1], sizes[2]]) {
  test(`in a class of 24 only the best five have a name at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    for (const beamer of [true, false]) {
      await show(page, field(24, i => 1 - i * 0.03), { beamer })
      await shoot(page, `${beamer ? "" : "host-"}sea-24`)
      const { texts } = await readScene(page)
      const shown = texts.filter(t => t.label === "fishNameLabel")
      expect(shown.map(t => t.text).sort()).toEqual([...names].sort())
      expect(shown.flatMap((a, i) => shown.slice(i + 1).filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
      expect(hudNames(texts)).toHaveLength(5)
      expect(texts.filter(t => t.label.startsWith("hud-") && (t.fontSize < readable(size) || t.resolution < 1))).toEqual([])
      expect(texts.map(t => t.text)).toContain("und 19 weitere")
    }
  })
}

test("the host reads the standings of the teams from the last row", async ({ page }) => {
  for (const size of [sizes[1], sizes[2]]) {
    await page.setViewportSize(size)
    await show(page, scenes["pyramid-mixed"], { beamer: false })
    await shoot(page, "host-pyramid-mixed")
    const pills = page.getByTestId("pyramid-rank-row").locator("li")
    await expect(pills).toHaveCount(4)
    for (const text of [pills.first(), pills.last()]) {
      await expect(text).toBeInViewport({ ratio: 1 })
      expect(await text.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(readable(size))
    }
  }
})

test("Titel statt leerer Fläche", async ({ page }) => {
  test.setTimeout(120_000)
  for (const size of [sizes[1], sizes[2]]) {
    await page.setViewportSize(size)
    for (const [name, world, beamer] of [
      ["pyramid", pyramid([0, 0, 0, 0]), true], ["sea", field(24, () => 0), true], ["host-pyramid", pyramid([0, 0, 0, 0]), false],
      ["garden", garden(), true],
    ] as const) {
      await page.goto("about:blank")
      await open(page)
      await page.evaluate(() => {
        Object.assign(window, { sceneGate: new Promise(resolve => Object.assign(window, { openGate: resolve })) })
      })
      await render(page, { data: { ...world, answered: 0, phase: "intro", subject: "Schweizer Geografie" }, beamer, lang: "de" })
      const title = page.getByRole("heading", { name: "Schweizer Geografie" })
      const image = title.locator("../..").locator('img[alt=""]')
      await expect(title).toBeInViewport({ ratio: 1 })
      await expect(image).toBeInViewport({ ratio: 1 })
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
      const { y, height, width } = (await image.boundingBox())!
      expect(height).toBeGreaterThan(size.height / 3)
      expect(width / height).toBeCloseTo(16 / 9)
      const titleBounds = (await title.boundingBox())!
      expect(titleBounds.x + titleBounds.width).toBeLessThanOrEqual(size.width - width)
      expect(y + height).toBeCloseTo(size.height, 0)
      await expect(page.locator('[data-ready="false"] canvas')).toBeAttached()
      // The panels of the scene stand on their own surface, also over the dark ground.
      const colors = await title.evaluate(element => {
        const paint = (target: Element, property: "color" | "backgroundColor") => getComputedStyle(target)[property]
        return {
          title: [paint(element, "color"), paint(element.closest("section")!, "backgroundColor")],
          fontSize: parseFloat(getComputedStyle(element).fontSize),
        }
      })
      expect(colors.fontSize).toBeGreaterThanOrEqual(0.0599 * size.height)
      expect(colors.title).toEqual(["rgb(255, 255, 255)", "rgb(24, 68, 95)"])
      await shoot(page, `${name}-title`)
      await page.evaluate(() => (window as unknown as { openGate: () => void }).openGate())
      await page.locator('[data-ready="true"] canvas').waitFor({ timeout: 60_000 })
      await expect(image).toBeVisible()
      await render(page, { data: { ...world, phase: "question", answered: 0, revision: 2 }, beamer, lang: "de" })
      await expect(title).toHaveCount(0)
      await render(page, { data: { ...world, phase: "intro", answered: 1, revision: 3, subject: "Schweizer Geografie" }, beamer, lang: "de" })
      await expect(title).toHaveCount(0)
    }
  }
})

for (const [name, settings] of [
  ["off", { characterMode: "off" }],
  ["reduced", { characterMode: "reduced" }],
  ["custom logo", { logo: "/uploads/school.svg" }],
] as const) {
  test(`world art follows the display theme: ${name}`, async ({ page }) => {
    await page.setViewportSize(sizes[1])
    await open(page)
    await page.evaluate(settings => {
      (window as unknown as { setDisplayTheme: (theme: object) => void }).setDisplayTheme(settings)
      Object.assign(window, { sceneGate: new Promise(resolve => Object.assign(window, { openGate: resolve })) })
    }, settings)
    const world = pyramid([0, 0, 0, 0])
    await render(page, { data: { ...world, answered: 0, phase: "intro", subject: "Schweizer Geografie" }, beamer: true, lang: "de" })
    const title = page.getByRole("heading", { name: "Schweizer Geografie" })
    await expect(title).toBeVisible()
    await expect(title.locator("../..").locator("img")).toHaveCount(0)
    await page.evaluate(() => (window as unknown as { openGate: () => void }).openGate())
    await page.locator('[data-ready="true"] canvas').waitFor({ timeout: 60_000 })
    await expect(title).toHaveCount(0)

    await page.goto("about:blank")
    await open(page)
    await page.evaluate(settings => {
      (window as unknown as { setDisplayTheme: (theme: object) => void }).setDisplayTheme(settings)
    }, settings)
    await render(page, { data: {
      ...world, terminalView: "final_results", phase: "game_complete",
      resultsProjection: { displayResults: [{ username: "Mia", points: 10, rank: 1 }] },
    }, beamer: true, lang: "de" })
    const finale = page.getByTestId("finale-container")
    await expect(finale.getByRole("heading", { name: "Rangliste" })).toBeVisible()
    await expect(finale.locator("header img")).toHaveCount(0)
  })
}

for (const reason of ["image error", "no WebGL"] as const) {
  test(`intro board gives way to the scene: ${reason}`, async ({ page }) => {
    await page.setViewportSize(sizes[1])
    await open(page)
    await page.evaluate(reason => {
      if (reason === "image error") {
        const policy = document.createElement("meta")
        policy.httpEquiv = "Content-Security-Policy"
        policy.content = "img-src 'none'"
        document.head.append(policy)
      }
      Object.assign(window, {
        noWebGL: reason === "no WebGL",
        sceneGate: new Promise(resolve => Object.assign(window, { openGate: resolve })),
      })
    }, reason)
    const data = { ...field(24, () => 0), phase: "intro", answered: 0, subject: "Schweizer Geografie" }
    await render(page, { data, beamer: true, lang: "de" })
    const title = page.getByRole("heading", { name: "Schweizer Geografie" })
    const image = title.locator("../..").locator("img")
    await expect(title).toBeVisible()
    if (reason === "no WebGL") {
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
    } else {
      await expect(image).toBeHidden()
    }
    await page.evaluate(() => (window as unknown as { openGate: () => void }).openGate())
    if (reason === "no WebGL") {
      await expect(page.getByTestId("deep-sea-static-fallback")).toBeVisible()
    } else {
      await page.locator('[data-ready="true"] canvas').waitFor({ timeout: 60_000 })
    }
    await expect(title).toHaveCount(0)
  })
}

test("deep sea without WebGL shows whole readable rows and counts the rest", async ({ page }) => {
  await page.setViewportSize(sizes[1])
  await open(page)
  await page.evaluate(() => Object.assign(window, { noWebGL: true }))
  const fallback = page.getByTestId("deep-sea-static-fallback")
  const list = fallback.getByTestId("deep-sea-standings")
  const rows = list.locator("li")
  await render(page, { data: field(0, () => 0), beamer: true, lang: "de" })
  await expect(fallback).toBeVisible()
  await expect(rows).toHaveCount(0)
  for (const count of [20, 40]) {
    await render(page, { data: field(count, i => 0.8 - i * 0.01), beamer: true, lang: "de" })
    await expect(rows.first()).toContainText("1.")
    await expect.poll(() => rows.first().locator("span").evaluateAll(parts =>
      Math.min(...parts.map(part => parseFloat(getComputedStyle(part).fontSize))),
    )).toBeGreaterThanOrEqual(26)
    await expect.poll(() => rows.count()).toBeGreaterThan(1)
    await expect.poll(() => rows.count()).toBeLessThan(count)
    const shown = await rows.count()
    const hint = fallback.getByText(`und ${count - shown} weitere`)
    await expect(hint).toBeVisible()
    const last = (await rows.last().boundingBox())!
    const bounds = (await list.boundingBox())!
    const note = (await hint.boundingBox())!
    expect(last.y + last.height).toBeLessThanOrEqual(note.y)
    expect(note.y + note.height).toBeLessThanOrEqual(bounds.y + bounds.height)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(sizes[1].height)
  }
})

test("pyramid and garden keep audience text readable without WebGL", async ({ page }) => {
  await page.setViewportSize(sizes[1])
  await open(page)
  await page.evaluate(() => Object.assign(window, { noWebGL: true }))
  await render(page, { data: pyramid([9, 7, 5, 3]), beamer: true, lang: "de" })
  const pyramidName = page.getByTestId("pyramid-static-fallback").locator("li span").first()
  await expect(pyramidName).toBeVisible()
  expect(await pyramidName.evaluate(name => parseFloat(getComputedStyle(name).fontSize))).toBeGreaterThanOrEqual(26)
  await render(page, { data: garden(), beamer: true, lang: "de" })
  const gardenName = page.getByTestId("garden-static-fallback").getByTestId("plant-team-card").first().locator("span[title]")
  await expect(gardenName).toBeVisible()
  expect(await gardenName.evaluate(name => parseFloat(getComputedStyle(name).fontSize))).toBeGreaterThanOrEqual(26)
})

test("world finales use a plain heading with no decorative image", async ({ page }) => {
  for (const size of [sizes[1], sizes[2]]) {
    for (const mode of ["deepSeaEscape", "pyramidClimb", "flowerBattle"]) {
      await page.setViewportSize(size)
      await open(page)
      const data = {
        mode, phase: "game_complete", terminalView: "final_results",
        resultsProjection: {
          displayResults: names.map((username, index) => ({ username, points: 900 - index * 20, rank: index + 1 })),
          teamStandings: teamIds.map((teamId, index) => ({ teamId, points: 500 - index * 20, rank: index + 1, playerCount: 5 })),
        },
      }
      await render(page, { data, beamer: true, lang: "de" })
      const finale = page.getByTestId("finale-container")
      const image = finale.locator('header img[alt=""]')
      const list = finale.getByRole("list")
      await expect(image).toHaveCount(0)
      await expect(finale.getByRole("heading", { name: "Rangliste" })).toBeInViewport({ ratio: 1 })
      await page.evaluate(() => document.fonts.ready)
      const listBounds = await list.boundingBox()
      await shoot(page, `${mode}-finale`)

      await page.setViewportSize({ width: size.width, height: 650 })
      await expect(image).toHaveCount(0)
      await page.setViewportSize(size)
      await expect(image).toHaveCount(0)

      await render(page, { data: { ...data, phase: "game_failed" }, beamer: true, lang: "de" })
      await expect(image).toHaveCount(0)
      expect(await list.boundingBox()).toEqual(listBounds)
    }
  }
})

test("no landscape stands in a game world", async ({ page }) => {
  await page.setViewportSize(sizes[1])
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page)
  await page.evaluate(() => (window as unknown as { probeLandscape: (scene: string) => void }).probeLandscape("lobby"))
  const height = page.getByTestId("landscape-height")
  await expect(height).toHaveText(/^12\d/)
  for (const phase of ["intro", "world_transition", "game_complete"]) {
    await show(page, { ...pyramid([3, 2, 1, 0]), phase })
    await expect(height, phase).toHaveText("0")
  }
  // A classic game ends in the same component on a paired screen, and there the landscape belongs.
  const displayResults = [["Mia", 900], ["Noah", 800], ["Lena", 700]].map(([username, points], i) => ({ username, points, rank: i + 1 }))
  await render(page, {
    data: { mode: "classic", phase: "game_complete", terminalView: "final_results", resultsProjection: { displayResults } },
    beamer: true, lang: "de",
  })
  await expect(page.getByText("Mia").first()).toBeVisible()
  // The podium on a big screen draws Raz and Zoo itself, once all three steps stand.
  await expect(page.getByTestId("podium-figures").locator("svg")).toHaveCount(2, { timeout: 20_000 })
  await expect(height).toHaveText("0")
  await page.evaluate(() => (window as unknown as { showStandings: () => void }).showStandings())
  await expect(height).toHaveText(/^119/)
})

test("the panels of a scene are readable on the dark start and on the light question", async ({ page }) => {
  await page.setViewportSize(sizes[1])
  for (const world of [pyramid([3, 2, 1, 0]), field(24, i => 1 - i * 0.03)]) {
    for (const phase of ["intro", "question", "game_complete"]) {
      await show(page, { ...world, phase })
      const weak = await page.getByTestId(/^hud-/).locator("span:not([aria-hidden])").evaluateAll(texts => texts.map(text => {
        const panel = text.closest(".bg-surface")!
        return { text: text.textContent, color: getComputedStyle(text).color, ground: getComputedStyle(panel).backgroundColor }
      }))
      expect(weak.length).toBeGreaterThan(0)
      const hex = (rgb: string) => "#" + rgb.match(/\d+/g)!.slice(0, 3).map(channel => Number(channel).toString(16).padStart(2, "0")).join("")
      expect(weak.filter(({ color, ground }) => contrastRatio(hex(color), hex(ground)) < 4.5), phase).toEqual([])
    }
  }
})

for (const size of [sizes[1], sizes[2]]) {
  test(`at the start the five of the standings have a name at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    for (const beamer of [true, false]) {
      for (const count of [24, 30]) {
        await show(page, field(count, () => 0), { beamer })
        await shoot(page, `${beamer ? "" : "host-"}sea-${count}-start`)
        const { texts } = await readScene(page)
        const shown = texts.filter(t => t.label === "fishNameLabel").map(t => t.text).sort()
        expect(shown).toEqual([...names].sort())
        expect(hudNames(texts).map(t => t.label.replace("hud-name-", "")).sort()).toEqual(shown)
      }
    }
  })
}

test("names stay apart in every frame while fish overtake each other", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize(sizes[1])
  for (const beamer of [true, false]) {
    const shift = [0, 2, 1, 3, 0, 4, 2]
    const race = (turn: number) => ({
      ...field(24, i => i < 5 ? 1 - ((i * 2 + shift[turn]!) % 5) * 0.12 : 0.4 - i * 0.01), phase: "resolution",
    })
    await show(page, race(0), { beamer })
    for (let turn = 1; turn <= 6; turn++) {
      // What the renderer has just painted, not what the next frame will show.
      const frames = await page.evaluate(async options => {
        type Node = { label: string, text: string, visible: boolean, children: Node[], getBounds: () => { minX: number, maxX: number, minY: number, maxY: number } }
        type Probe = { postrender: () => void }
        const { pixiApp, renderScene } = window as unknown as {
          pixiApp: { stage: Node, renderer: { runners: { postrender: { add: (probe: Probe) => void, remove: (probe: Probe) => void } } } }
          renderScene: (opts: unknown) => Promise<void>
        }
        const labels = (node: Node): Node[] => node.label === "fishNameLabel" ? [node] : node.children.flatMap(labels)
        const frames: { text: string, left: number, right: number, top: number, bottom: number }[][] = []
        const probe = {
          postrender: () => {
            frames.push(labels(pixiApp.stage).filter(({ visible }) => visible).map(label => {
              const { minX, maxX, minY, maxY } = label.getBounds()
              return { text: label.text, left: minX, right: maxX, top: minY, bottom: maxY }
            }))
          },
        }
        pixiApp.renderer.runners.postrender.add(probe)
        await renderScene(options)
        await new Promise(resolve => setTimeout(resolve, 1200))
        pixiApp.renderer.runners.postrender.remove(probe)
        return frames
      }, { data: race(turn), beamer, lang: "de" })
      const place = `turn ${turn}, ${beamer ? "display" : "host"}`
      const moves = names.map(name => new Set(frames.flatMap(shown => shown.filter(({ text }) => text === name).map(({ left }) => left))).size)
      expect(Math.max(...moves), place).toBeGreaterThan(3)
      expect.soft(frames.flatMap(shown => shown.flatMap((a, i) => shown.slice(i + 1).filter(b => crossing(a, b)).map(b => [a.text, b.text]))), place).toEqual([])
      // The name of 31 letters, 11 more than the server accepts, may find no room.
      expect.soft(frames.at(-1)!.map(({ text }) => text), place).toEqual(expect.arrayContaining(names.slice(1)))
    }
  }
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

test("children with equal points do not hide each other's names", async ({ page }) => {
  test.setTimeout(240_000)
  for (const size of [{ width: 1024, height: 768 }, sizes[1], sizes[2], ...upright]) {
    await page.setViewportSize(size)
    for (const [groups, beamer] of [[3, true], [3, false], [2, true], [2, false]] as const) {
      // As many in front as in the middle and without points.
      const inFront = 24 / groups
      await show(page, { ...field(24, i => 1 - Math.floor(i / inFront) / (groups - 1)), phase: "resolution" }, { beamer })
      await shoot(page, `${beamer ? "" : "host-"}sea-equal-groups-${groups}`)
      const { texts, fish } = await readScene(page)
      const shown = texts.filter(t => t.label === "fishNameLabel")
      const place = `${groups} groups at ${size.width}x${size.height}, ${beamer ? "display" : "host"}`
      // At 4:3 the name of 31 letters, 11 more than the server accepts, takes the room of the second.
      expect.soft(shown.length, place).toBeGreaterThanOrEqual(size.width < size.height ? 1 : size.width === 1024 ? 4 : 5)
      expect.soft(shown.map(t => t.text).filter(name => !names.includes(name)), place).toEqual([])
      expect.soft(shown.flatMap((a, i) => shown.slice(i + 1).filter(b => crossing(a, b)).map(b => [a.text, b.text])), place).toEqual([])
      // A phone held upright has lanes of 11px. There a name may lie across a fish behind it.
      if (size.width < 768) continue
      const middles = shown.map(t => ({ ...t, top: (t.top + t.bottom) / 2 - 2, bottom: (t.top + t.bottom) / 2 + 2 }))
      expect.soft(middles.flatMap(name => fish.filter(f => crossing(name, f)).map(f => [name.text, f.text])), place).toEqual([])
    }
  }
})

test("40 fish show the names of the best five instead of stacking them", async ({ page }) => {
  await page.setViewportSize(sizes[2])
  for (const progress of [0, 0.25]) {
    await show(page, field(40, () => progress))
    await shoot(page, `sea-40-${progress}`)
    const { texts } = await readScene(page)
    const shown = texts.filter(t => t.label === "fishNameLabel")
    expect(shown.map(t => t.text).sort()).toEqual([...names].sort())
    expect(shown.flatMap((a, i) => shown.slice(i + 1).filter(b => crossing(a, b)))).toEqual([])
  }
})

for (const size of [sizes[2], ...ratios]) {
  test(`names behind their fish stay apart at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(size)
    for (const [count, beamer] of [[25, true], [34, true], [40, true], [25, false], [40, false]] as const) {
      // Half of them at the finish, the rest 350 to 550px behind where nothing is cut off.
      const progress = (i: number) => i % 2 === 0 ? 1 : 1 - (350 + (i * 37) % 200) / 1180
      await show(page, { ...field(count, progress), phase: "resolution" }, { beamer })
      await shoot(page, `${beamer ? "" : "host-"}sea-finish-${count}`)
      const { texts, hud } = await readScene(page)
      const shown = texts.filter(t => t.label === "fishNameLabel")
      // The first five at the finish.
      const first = [0, 2, 4, 6, 8].map(i => names[i] ?? `DZ-Spielerin ${i + 1}`)
      expect(shown.map(t => t.text).sort()).toEqual(first.sort())
      expect(shown.flatMap((a, i) => shown.slice(i + 1).filter(b => crossing(a, b)).map(b => [a, b]))).toEqual([])
      expect(shown.filter(t => t.left < 0 || t.right > size.width || crossing(t, hud[0]))).toEqual([])
    }
  })
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`names follow the window with motion ${reducedMotion}`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.emulateMedia({ reducedMotion })
    for (const [name, beamer] of [
      ["sea-finish", true], ["pyramid-top", true], ["garden", true], ["sea-finish", false], ["pyramid-top", false],
    ] as const) {
      await page.setViewportSize(sizes[0])
      await show(page, scenes[name], { beamer })
      for (const size of [sizes[3], ratios[0], ratios[5], sizes[1]]) {
        await page.setViewportSize(size)
        await page.waitForTimeout(800)
        // Pixi updates the lanes on render and applies them to the fish on the next tick.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        await (name === "garden" ? expectGarden : expectReadable)(page)
      }
    }
  })
}

for (const size of [sizes[1], sizes[2], ratios[1]]) {
  test(`nur ein Stand: four animals below the plants, the message under the row at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(size)
    const season = { mode: "balanced", current: "winter", roundsPerSeason: [1, 1, 1, 1], totalScoredRounds: 4, completedEligibleScoredRoundOrdinal: 3 }
    const weather = { ...season, activeWeather: { kind: "rain", roundsRemaining: 1 } }
    for (const [beamer, lang, state] of [
      [true, "de", { season: weather }], [true, "fr", { season: weather }], [false, "de", { season: weather }], [true, "de", { season }],
    ] as const) {
      await show(page, garden(state), { beamer, lang })
      await page.evaluate(() => (window as unknown as { receive: (event: string, payload: object) => void }).receive(
        "game:flowerBattle:powerupApplied", { gameId: "game-1", sourceTeamId: "green", optionId: "acid_rain", targetTeamId: "blue", applied: {} }))
      await page.waitForTimeout(400)
      await expect(page.getByTestId("flower-event-bubble-card")).toHaveCount(1)
      const panels = await expectGarden(page)
      await shoot(page, `${beamer ? "" : "host-"}garden-${lang}-${"activeWeather" in state.season ? "regen" : "klar"}`)
      const text = (label: string) => panels.find(panel => panel.label === label)?.text.replace(/\s/g, " ")
      expect(text("flower-event-bubble-card")).toBe(lang === "de" ? "Team Wolf: Saurer Regen trifft Adler" : "Équipe Loup : Pluie acide contre Aigle")
      expect(text("plant-team-card")).toContain(lang === "de" ? "Kein Wachstum diese Runde" : "Pas de croissance ce tour")
      if (lang === "de") expect(text("hud-phase-indicator")).toBe("Frage5 von 12")
      // The meadow stays green in winter, so only weather names the season.
      expect(Boolean(text("flower-battle-season-row"))).toBe("activeWeather" in state.season)
      // «Castor» is the beaver in French, its colour is the one of the id.
      const dots = await page.getByTestId("plant-team-card").evaluateAll(cards => cards.map(card => {
        const probe = card.appendChild(document.createElement("i"))
        const id = card.getAttribute("data-team-name")!
        probe.style.backgroundColor = `var(--team-${id})`
        const paint = (element: Element) => getComputedStyle(element).backgroundColor
        const same = paint(card.querySelector('[data-testid="plant-team-card-dot"]')!) === paint(probe)
        probe.remove()
        return [id, card.querySelector("[title]")!.textContent, same]
      }))
      expect(dots).toEqual((lang === "de"
        ? [["blue", "Adler"], ["green", "Wolf"], ["red", "Fuchs"], ["yellow", "Biber"]]
        : [["blue", "Aigle"], ["green", "Loup"], ["red", "Renard"], ["yellow", "Castor"]]).map(team => [...team, true]))
    }
  })
}

for (const [size, beamer] of [[sizes[1], true], [sizes[1], false], [sizes[2], true], [ratios[1], true], [ratios[5], true]] as const) {
  test(`without a renderer four plants stand over four cards on the ${beamer ? "display" : "host"} at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    await open(page)
    await page.evaluate(() => {
      const sceneGate = Promise.reject(new Error("no renderer"))
      sceneGate.catch(() => {})
      Object.assign(window, { sceneGate })
    })
    await render(page, { data: garden(), beamer, lang: "de" })
    await page.getByTestId("garden-static-fallback").waitFor({ timeout: 60_000 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(300)
    await shoot(page, `${beamer ? "" : "host-"}garden-static`)

    await expectStaticGarden(page)
  })
}

for (const [size, beamer] of [[sizes[1], true], [sizes[1], false], [sizes[2], true]] as const) {
  test(`a WebGL context lost during the game leaves the garden and its standing on the ${beamer ? "display" : "host"} at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    const at = (stages: number[]) => garden({ teams: [...teamIds].sort().map((name, i) => ({
      name, members: ["a", "b"], hp: 100, shield: 0, effects: [], growthStage: stages[i], sunPoints: 3 - i,
    })) })
    const standing = () => page.locator('[data-testid^="garden-team-slot-"]').evaluateAll(slots => slots.map(slot => [
      slot.getAttribute("data-team-id"), Number(slot.querySelector("svg[data-growth-stage]")!.getAttribute("data-growth-stage")),
      /\d+\/10/.exec(slot.querySelector('[data-testid="plant-team-card"]')!.textContent!)![0],
    ]))
    const expected = (stages: number[]) => [...teamIds].sort().map((id, i) => [id, stages[i], `${stages[i]}/10`])

    await show(page, at([5, 5, 5, 5]), { beamer })
    // The next answers arrive before the context is gone.
    await render(page, { data: at([8, 6, 9, 5]), beamer, lang: "de" })
    await page.locator('[data-ready="true"] canvas').evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl")
      context!.getExtension("WEBGL_lose_context")!.loseContext()
    })
    await page.getByTestId("garden-static-fallback").waitFor()
    await expect(page.locator("canvas")).toHaveCount(0)
    expect(await standing()).toEqual(expected([8, 6, 9, 5]))
    await expectStaticGarden(page)

    // The game goes on: the next standing and a power-up.
    await render(page, { data: at([10, 7, 9, 6]), beamer, lang: "de" })
    await expect.poll(standing).toEqual(expected([10, 7, 9, 6]))
    await page.evaluate(() => (window as unknown as { receive: (event: string, payload: object) => void }).receive(
      "game:flowerBattle:powerupApplied", { gameId: "game-1", sourceTeamId: "green", optionId: "acid_rain", targetTeamId: "blue", applied: {} }))
    await page.waitForTimeout(400)
    const panels = await expectGardenPanels(page)
    expect(panels.find(({ label }) => label === "flower-event-bubble-card")?.text).toBe("Team Wolf: Saurer Regen trifft Adler")
    await shoot(page, `${beamer ? "" : "host-"}garden-lost`)
  })
}

for (const noWebGL of [false, true]) {
  test(`simultaneous garden power-ups show in order (WebGL unavailable: ${noWebGL})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await open(page)
    await page.evaluate(noWebGL => Object.assign(window, { noWebGL }), noWebGL)
    await render(page, { data: garden(), beamer: true, lang: "de" })
    const stage = page.getByTestId(noWebGL ? "garden-static-fallback" : "garden-battle-canvas-host")
    await (noWebGL ? stage : page.locator('[data-ready="true"] canvas')).waitFor({ timeout: 60_000 })
    await expect(stage).toBeVisible()
    const time = new Date()
    await page.clock.install({ time })
    await page.clock.pauseAt(new Date(+time + 1_000))
    await page.evaluate(() => {
      const { receive } = window as unknown as { receive: (event: string, payload: object) => void }
      receive("game:flowerBattle:powerupApplied", { sourceTeamId: "blue", optionId: "fertilizer" })
      receive("game:flowerBattle:powerupApplied", { sourceTeamId: "green", optionId: "acid_rain", targetTeamId: "blue" })
      receive("game:flowerBattle:powerupApplied", { sourceTeamId: "red", optionId: "locust_swarm", applied: { kind: "restored_idempotent" } })
    })
    const bubble = stage.getByTestId("flower-event-bubble")
    await expect(bubble).toHaveText("Team Adler: Dünger")
    await page.clock.runFor(1_000)
    await expect(bubble).toHaveText("Team Wolf: Saurer Regen trifft Adler")
    await page.clock.runFor(1_000)
    await expect(bubble).toHaveText("Team Fuchs: Heuschrecken")
    await page.clock.runFor(3_100)
    await expect(bubble).toHaveCount(0)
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

test("the garden of the host keeps its sizes", async ({ page }) => {
  for (const [size, standings] of [[sizes[2], 37], [sizes[3], 44]] as const) {
    await page.setViewportSize(size)
    await show(page, scenes.garden, { beamer: false })
    await shoot(page, "host-garden")
    const [card] = (await expectGarden(page)).filter(({ label }) => label === "plant-team-card")
    expect(card!.fontSize).toBeCloseTo(standings, 0)
  }
})

test("the host shows the names as large as the paired screen does", async ({ page }) => {
  test.setTimeout(120_000)
  for (const size of [ratios[1], sizes[1], sizes[2], ratios[5]]) {
    await page.setViewportSize(size)
    for (const [name, label] of [["sea-mixed", "fishNameLabel"], ["sea-mixed", "hud-name-Mia"], ["pyramid-mixed", "climber-label"]] as const) {
      const [display, host] = [[true], [false]].map(([beamer]) => async () => {
        await show(page, scenes[name], { beamer })
        return (await readScene(page)).texts.find(t => t.label === label)!.fontSize
      })
      expect.soft(Math.abs(await display!() - await host!()), `${label} at ${size.width}x${size.height}`).toBeLessThan(0.2)
    }
  }
})

test("the host pyramid rules scale at the start and leave the stage before play", async ({ page }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const hint = page.getByText(deGame.finalResults.pyramidRanking)
  const hintSizes: number[] = []
  for (const size of [ratios[4], ratios[1], ratios[5]]) {
    await page.setViewportSize(size)
    await show(page, { ...pyramid([0, 0, 0, 0]), phase: "intro", answered: 0 }, { beamer: false })
    await expect(hint).toBeInViewport({ ratio: 1 })
    const { x, y, width, height } = (await hint.boundingBox())!
    const canvas = (await page.locator('[data-ready="true"] canvas').boundingBox())!
    const bounds = { left: x - canvas.x, right: x + width - canvas.x, top: y - canvas.y, bottom: y + height - canvas.y }
    const names = (await readScene(page)).texts.filter(({ label }) => label === "climber-label")
    expect(names).toHaveLength(4)
    expect.soft(names.filter(name => crossing(name, bounds)), `${size.width}x${size.height}`).toEqual([])
    hintSizes.push(await hint.evaluate(element => parseFloat(getComputedStyle(element).fontSize)))
    await show(page, { ...scenes["pyramid-top"], phase: "intro", answered: 1 }, { beamer: false })
    await expect(hint).toHaveCount(0)
  }
  expect(hintSizes[2]).toBeGreaterThan(Math.max(hintSizes[0], hintSizes[1]))
})

test("the ranks clear the climbers and the rules stay out of every question", async ({ page }) => {
  test.setTimeout(240_000)
  for (const [size, lang] of [[sizes[0], "de"], [sizes[1], "de"], [sizes[1], "es"], [sizes[1], "fr"], [sizes[2], "it"], [ratios[1], "de"]] as const) {
    await page.setViewportSize(size)
    for (const beamer of [true, false]) {
      for (const step of [2, 4, 6, 8, 10, 12]) {
        await show(page, pyramid([step, step, step, step]), { beamer, lang })
        await expect(page.getByTestId("pyramid-rank-row-slot").locator("p")).toHaveCount(0)
        const { x, y, width, height } = (await page.getByTestId("pyramid-rank-row").boundingBox())!
        const canvas = (await page.locator("canvas").first().boundingBox())!
        const { climbers, texts } = await readScene(page)
        expect(climbers.filter(({ label }) => label === "climber-label-plate")).toHaveLength(4)
        const bounds = { left: x - canvas.x, right: x + width - canvas.x, top: y - canvas.y, bottom: y + height - canvas.y }
        const covered = [...climbers, ...texts].filter(mark => crossing(mark, bounds)).map(mark => mark.label)
        if (step === 4) await shoot(page, `${beamer ? "" : "host-"}pyramid-ranks-${lang}`)
        expect.soft(covered, `${beamer ? "display" : "host"} ${size.width}x${size.height} ${lang} step ${step}`).toEqual([])
      }
    }
  }
})

const applyDesign = (page: Page, changes: object = {}) => page.evaluate(design =>
  (window as unknown as { applyDesign: (design: object) => void }).applyDesign(design), changes)

/** What an element with these classes and attributes gets. Colours as #rrggbb, unless they are translucent or mixed. */
const probe = (page: Page, className: string, dataset: Record<string, string> = {}) =>
  page.evaluate(([className, dataset]) => {
    const outer = document.body.appendChild(document.createElement("div"))
    if ("scene" in dataset) outer.className = "scene-preview"
    Object.assign(outer.dataset, dataset)
    const element = outer.appendChild(document.createElement("p"))
    element.className = className
    const { color, backgroundColor, fontSize } = getComputedStyle(element)
    outer.remove()
    const hex = (value: string) => value.replace(/^rgb\((\d+), (\d+), (\d+)\)$/, (_, ...rgb: string[]) =>
      "#" + rgb.slice(0, 3).map(channel => Number(channel).toString(16).padStart(2, "0")).join(""))
    return { color: hex(color), backgroundColor: hex(backgroundColor), fontSize: parseFloat(fontSize) }
  }, [className, dataset] as const)

const night = { ground: "#18445f", text: "#ffffff", muted: "#cbe0e9", word: "#cbe0e9" }
const day = { ground: "#cfe7f0", text: "#0f2639", muted: "#314a5a", word: "#0f2639" }
const sceneColors: [scene: string | undefined, surface: string, colors: typeof night][] = [
  [undefined, "stage", day],
  ["start", "phone", night],
  ["lobby", "stage", night],
  ["question", "stage", day],
  ["work", "phone", day],
  ["reveal", "stage", { ...day, ground: "#d8e8eb" }],
  ["ranking", "stage", { ...day, ground: "#d8e8eb" }],
  ["podium", "stage", { ...day, ground: "#bbd6e4" }],
  ["work", "console", { ...day, ground: "#f5f8f8" }],
]

for (const colorMix of [true, false]) {
  test(`every scene keeps its text at 4.5:1 (color-mix: ${colorMix})`, async ({ page }) => {
    await open(page)
    await applyDesign(page)
    if (!colorMix) {
      await disableColorMix(page)
      // The value of the fallback block, so it really applies.
      expect((await probe(page, "bg-team-red-soft")).backgroundColor).toBe("#f1e0e0")
    }

    for (const [scene, surface, colors] of sceneColors) {
      const name = `${scene} on ${surface}`
      const ground = await page.evaluate(([scene, surface]) => {
        const { dataset } = document.documentElement
        delete dataset.scene
        if (scene) dataset.scene = scene
        dataset.surface = surface
        const { backgroundColor, backgroundImage } = getComputedStyle(document.body)
        const word = document.body.appendChild(document.createElement("div"))
        word.className = "brand-word"
        word.innerHTML = '<svg><path class="wort"/></svg>'
        const { fill } = getComputedStyle(word.querySelector("path")!)
        word.remove()
        return { backgroundColor, backgroundImage, fill }
      }, [scene, surface] as const)
      const text = await probe(page, "text-scene-fg bg-scene-bg")
      const muted = await probe(page, "text-scene-fg-muted bg-scene-bg")
      expect.soft([text.backgroundColor, text.color, muted.color], name).toEqual([colors.ground, colors.text, colors.muted])
      expect.soft((await probe(page, "text-game-fg")).color, name).toBe(colors.text)
      const rgb = (hex: string) => `rgb(${hex.slice(1).match(/../g)!.map(channel => parseInt(channel, 16)).join(", ")})`
      expect.soft(ground, name).toEqual({ backgroundColor: rgb(colors.ground), backgroundImage: "none", fill: rgb(colors.word) })
      for (const { color, backgroundColor } of [text, muted]) {
        expect.soft(contrastRatio(color, backgroundColor), name).toBeGreaterThanOrEqual(4.5)
      }
    }

    // The page is the console now; a preview card still shows its own scene.
    for (const [scene, , colors] of sceneColors.filter(([scene, surface]) => scene && surface !== "console")) {
      const card = await probe(page, "text-scene-fg bg-scene-bg", { scene: scene! })
      expect.soft(card, `preview of ${scene}`).toMatchObject({ color: colors.text, backgroundColor: colors.ground })
      expect.soft((await probe(page, "text-game-fg", { scene: scene! })).color, `preview of ${scene}`).toBe(colors.text)
    }

    for (const className of [
      "text-team-red-contrast bg-team-red", "text-team-blue-contrast bg-team-blue",
      "text-team-green-contrast bg-team-green", "text-team-yellow-contrast bg-team-yellow",
      "text-board-right-fg bg-board-right",
    ]) {
      const { color, backgroundColor } = await probe(page, className)
      expect.soft(color, className).toBe("#ffffff")
      expect.soft(contrastRatio(color, backgroundColor), className).toBeGreaterThanOrEqual(4.5)
    }
    expect((await probe(page, "bg-overlay")).backgroundColor).toBe("rgba(15, 38, 57, 0.6)")
  })
}

test("the text on a team colour follows the colour", async ({ page }) => {
  await open(page)
  const yellow = () => probe(page, "text-team-yellow-contrast bg-team-yellow")
  const teamColors = { red: "#A32E2E", blue: "#2858A7", green: "#46545F" }

  await applyDesign(page)
  expect((await yellow()).color).toBe("#ffffff")
  await applyDesign(page, { teamColors: { ...teamColors, yellow: "#FFE577" } })
  const { color, backgroundColor } = await yellow()
  expect(backgroundColor).toBe("#ffe577")
  expect(contrastRatio(color, backgroundColor)).toBeGreaterThanOrEqual(4.5)
  expect((await probe(page, "text-team-red-contrast bg-team-red")).color).toBe("#ffffff")
  await applyDesign(page)
  expect((await yellow()).color).toBe("#ffffff")
})

test("a paired Full HD screen shows the stage type as large as a laptop does", async ({ page }) => {
  for (const [size, factor] of [[sizes[1], 1], [sizes[2], 1920 / 1366]] as const) {
    await page.setViewportSize(size)
    await show(page, scenes.garden)
    const fontSize = async (className: string) => (await probe(page, className)).fontSize / factor
    for (const [className, expected] of [
      ["text-base", 16],
      ["text-stage-label", 26.1],
      ["text-stage-value", 30.7],
      ["text-stage-answer", 36.9],
      ["text-stage-answer-long", 28.4],
    ] as const) {
      expect.soft(Math.abs(await fontSize(className) - expected), `${className} at ${size.width}px`).toBeLessThan(0.45)
    }
  }
})
