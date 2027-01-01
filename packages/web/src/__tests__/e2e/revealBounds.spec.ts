// Browser checks without a server. Set STAGE_SHOTS_DIR to keep the CSS-pixel screenshots.
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type Locator, type Page } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"
import { contrastRatio } from "../../features/manager/components/console/contrast"
import de from "../../locales/de/game.json" with { type: "json" }
import es from "../../locales/es/game.json" with { type: "json" }
import fr from "../../locales/fr/game.json" with { type: "json" }

const src = fileURLToPath(new URL("../../", import.meta.url))
const entry = "reveal-fixture"
const socket = "reveal-socket"
const fixture = { js: "", css: "" }

test.use({ contextOptions: { reducedMotion: "reduce" } })

test.beforeAll(async () => {
  test.setTimeout(180_000)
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
          if (id === entry || id === socket) return `\0${id}`
        },
        load(id) {
          if (id === `\0${socket}`) return `
            export const useEvent = () => {}
            export const useClockSync = useEvent
            export const socketClient = { connected: true, on: useEvent, off: useEvent, emit: useEvent }
            export const getClientId = () => "player"
            export const useSocket = () => ({ socket: socketClient, isConnected: true, clientId: "player" })
          `
          if (id !== `\0${entry}`) return
          return `
            import "@fontsource-variable/rubik/wght.css"
            import "@razzoozle/web/index.css"
            import { createElement as h } from "react"
            import { createRoot } from "react-dom/client"
            import { createRootRoute, createRouter, createMemoryHistory, RouterContextProvider } from "@tanstack/react-router"
            import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
            import Responses from "@razzoozle/web/features/game/components/states/Responses"
            import RoundRecap from "@razzoozle/web/features/game/components/states/RoundRecap"
            import Answers from "@razzoozle/web/features/game/components/states/Answers"
            import QuestionPreview from "@razzoozle/web/features/quizz/components/QuestionPreview"
            import { useDisplayTypeScale } from "@razzoozle/web/features/game/hooks/useDisplayTypeScale"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
            import i18n from "@razzoozle/web/i18n"

            function Kiosk({ children }) {
              useDisplayTypeScale()
              return h("div", { className: "display-kiosk cream-field relative h-dvh w-dvw overflow-hidden" },
                h("div", { className: "display-stage h-full w-full" }, children))
            }

            const root = createRoot(document.getElementById("root"))
            const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
            useManagerStore.setState({ gameId: "game-1", inviteCode: "123456", players: [] })
            useQuestionStore.setState({ questionStates: { current: 1, total: 6 } })
            window.showReveal = async ({ status, data, beamer, lang, presenter, progress }) => {
              await i18n.changeLanguage(lang)
              await i18n.loadNamespaces(["errors", "game", "quizz", "manager", "display"])
              document.documentElement.lang = lang
              if (status === "preview") return root.render(h(QuestionPreview, { question: data }))
              const manager = status === "SHOW_RESPONSES" || presenter
              const view = { SHOW_RESPONSES: Responses, SHOW_ROUND_RECAP: RoundRecap, SELECT_ANSWER: Answers }[status]
              const content = h(view, { data, controls: !beamer, progress })
              const stage = h(GameWrapper, {
                key: status + data.type, statusName: status,
                manager, controls: !beamer, managerKioskFullBleed: beamer, onNext: () => {},
              }, content)
              root.render(h(RouterContextProvider, { router }, beamer ? h(Kiosk, null, stage) : stage))
            }
          `
        },
      },
    ],
    build: {
      write: false, assetsInlineLimit: Infinity, target: ["chrome100", "ios16.0"],
      rolldownOptions: { input: entry, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single bundle")
  // Playwright can run this hook again when it reuses the worker for another group.
  fixture.js = ""
  fixture.css = ""
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

test.beforeEach(async ({ page }) => {
  const url = "https://reveal.invalid/"
  await page.route("**/*", (route) => route.request().url() === url
    ? route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="de"><meta name="viewport" content="width=device-width"><body><div id="root"></div></body></html>' })
    : route.request().url() === `${url}missing-map.png`
      ? route.fulfill({ status: 404 })
      : route.abort())
  await page.goto(url)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "showReveal" in window)
})

/** index.html sets the letters of the app, the fixture has none. */
const useAppFont = (page: Page) => page.evaluate(() => document.body.classList.add("font-display"))

async function show(page: Page, status: string, data: object, beamer = false, lang = "de", presenter = false, progress?: RecapProgress) {
  await page.evaluate((options) =>
    (window as unknown as { showReveal: (_: unknown) => Promise<void> }).showReveal(options),
  { status, data, beamer, lang, presenter, progress })
}

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const dir = process.env.STAGE_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`), scale: "css", animations: "disabled" })
}

const responses = { answers: [], solutions: [], responses: {} }
const dropPin = {
  imageUrl: "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="400"><rect width="200" height="400" opacity=".05"/><text x="32" y="122" font-size="40">A</text><text x="133" y="313" font-size="36">B</text></svg>',
  ),
  hotspotSpace: "image",
  hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, { x: 0.65, y: 0.7, w: 0.2, h: 0.1 }],
}

/** Colours as painted: the ground is the nearest fill below the element. */
const paint = (target: Locator) => target.evaluate((element) => {
  const { color, backgroundColor, borderTopWidth } = getComputedStyle(element)
  const hex = (css: string) => `#${css.match(/[\d.]+/g)!.slice(0, 3).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`
  const clear = (css: string) => css === "transparent" || /^rgba\(.*, 0\)$/.test(css)
  let below: Element | null = element
  while (below && clear(getComputedStyle(below).backgroundColor)) below = below.parentElement
  const probe = document.body.appendChild(document.createElement("i"))
  const token = (name: string) => {
    probe.style.color = `var(${name})`
    return getComputedStyle(probe).color
  }
  const painted = {
    text: hex(color), ground: hex(getComputedStyle(below ?? document.documentElement).backgroundColor),
    fill: backgroundColor, edgeWidth: parseFloat(borderTopWidth),
    surface: token("--surface"), answer1: token("--answer-1"), answer2: token("--answer-2"),
    answers: [1, 2, 3, 4].map(i => token(`--answer-${i}`)), accent: token("--color-accent"),
  }
  probe.remove()
  return painted
})

test.describe("stage answer phase", () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  for (const beamer of [true, false]) {
    test(`answer controls stay readable and cannot take focus on ${beamer ? "beamer" : "host"}`, async ({ page }) => {
      for (const { type, fields, label } of [
        { type: "choice", fields: { answers: ["[Saturn](https://example.invalid/)", "Erde"] }, label: "Saturn" },
        { type: "multiple-select", fields: { answers: ["Saturn", "Erde"] }, label: "Saturn" },
        { type: "sentence-builder", fields: { shuffledChunks: ["Eine", "Antwort"] }, label: "Antwort" },
        { type: "sequencing", fields: { shuffledItems: [{ id: "a", label: "Erstens" }, { id: "b", label: "Zweitens" }] }, label: "Erstens" },
        { type: "wortarten", fields: { tokens: ["Heute"], posSet: ["Adverb"] }, label: "Heute" },
        { type: "fill-blank", fields: { segments: ["Am ", "!"], slotOptions: [["Montag", "Dienstag"]] }, label: "Montag" },
        { type: "matching", fields: { matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }] }, label: "Schweiz" },
      ]) {
        await show(page, "SELECT_ANSWER", { type, question: "Welche Antwort passt?", time: 30, cooldown: 30, ...fields }, beamer, "de", true)
        const text = page.getByText(label, { exact: true }).first()
        await expect(text, type).toBeInViewport()
        const { text: ink, ground } = await paint(text)
        expect.soft(contrastRatio(ink, ground), type).toBeGreaterThanOrEqual(4.5)
        // Only the tiles of a choice are controls, and those are disabled.
        const board = page.locator("fieldset[disabled]")
        const controls = board.locator("button, select, input, textarea, a[href], [tabindex], [role=button], [role=radio]")
        await expect(controls, type).toHaveCount(type === "choice" ? 2 : 0, { timeout: 600 })
        for (const control of await controls.all()) await expect.soft(control, type).toBeDisabled({ timeout: 600 })
        for (const part of [text, ...await controls.all()]) {
          await part.evaluate(node => (node as HTMLElement).focus())
          await expect.soft(board.locator(":focus"), type).toHaveCount(0, { timeout: 600 })
        }
        if (type === "choice" || type === "multiple-select") {
          const tile = text.locator("xpath=ancestor::*[@data-tile]")
          const before = await paint(tile)
          expect(before.fill, type).toBe(before.answer1)
          const { x, y, width, height } = (await text.boundingBox())!
          await page.mouse.click(x + width / 2, y + height / 2)
          expect(await paint(tile), type).toEqual(before)
          await expect(tile.locator(".lucide-check")).toBeHidden()
          await expect(board.locator('[aria-pressed="true"]')).toHaveCount(0)
        }
      }
    })
  }
})

for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080], [3840, 2160]]) {
  test.describe(`${width}x${height} polish`, () => {
    test.use({ viewport: { width, height } })

    for (const lang of ["de", "fr"]) {
      test(`reveal screenshots in ${lang}`, async ({ page }) => {
        const name = `pb2-${lang}`
        const strings = lang === "fr" ? fr : de
        const chunks = lang === "fr" ? ["Le petit chien", "aboie devant la maison."] : ["Der kleine Hund", "bellt vor dem Haus."]
        const choice = {
          ...responses, solutions: [1], responses: { 0: 2, 1: 21, 2: 1, 3: 1 }, type: "choice",
          question: lang === "fr" ? "Quelle planète est entourée d’anneaux très visibles ?" : "Welcher Planet hat auffällige Ringe?",
          answers: ["Mars", "Saturn", "Neptun", "Jupiter"],
        }
        await show(page, "SELECT_ANSWER", { ...choice, time: 30, cooldown: 30 }, true, lang, true)
        if (width === 3840) {
          await expect.poll(() => page.locator("html").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(45, 0)
        }
        await expect(page.getByText("Saturn", { exact: true })).toBeInViewport({ ratio: 1 })
        await shot(page, `${name}-answer`)
        await show(page, "SHOW_RESPONSES", choice, true, lang)
        await expect(page.getByText("Saturn", { exact: true })).toBeInViewport({ ratio: 1 })
        const correctBar = page.getByTestId("distribution-bar-1")
        const wrongBar = page.getByTestId("distribution-bar-0")
        const correctLabel = strings.reveal.correctAnswer
        await expect(correctBar.locator("..").getByRole("img", { name: correctLabel })).toBeVisible()
        await expect(correctBar).toHaveCSS("opacity", "1")
        await expect(wrongBar).toHaveCSS("opacity", "0.34")
        await expect(correctBar.locator("..")).toHaveCSS("opacity", "1")
        const correctTile = page.getByText("Saturn", { exact: true }).locator("xpath=ancestor::div[@data-tile]")
        const wrongTile = page.getByText("Mars", { exact: true }).locator("xpath=ancestor::div[@data-tile]")
        await expect(correctTile.getByRole("img", { name: "B", exact: true })).toBeVisible()
        await expect(correctTile.getByText("B", { exact: true })).toHaveCount(0)
        await expect(correctTile.locator(".lucide-check")).toBeVisible()
        await expect(correctTile.locator("..")).toHaveCSS("opacity", "1")
        await expect(wrongTile.getByRole("img", { name: "A", exact: true })).toBeVisible()
        await expect(wrongTile.getByText("A", { exact: true })).toHaveCount(0)
        await expect(wrongTile.locator(".lucide-x")).toBeVisible()
        // The grid supplies the dividers. The tiles have no individual outlines.
        const [right, wrong] = [await paint(correctTile), await paint(wrongTile)]
        expect(right.fill).toBe(right.answer2)
        expect(right.edgeWidth).toBe(0)
        expect(wrong.edgeWidth).toBe(0)
        expect(wrong.fill).toBe(wrong.surface)
        for (const tile of [right, wrong]) expect(contrastRatio(tile.text, tile.ground)).toBeGreaterThanOrEqual(4.5)
        await shot(page, `${name}-choice`)
        await show(page, "SHOW_RESPONSES", {
          ...responses, type: "wortarten", question: lang === "fr" ? "À quelles classes grammaticales appartiennent les mots de cette phrase ?" : "Welche Wortarten kommen in diesem Satz vor?",
          correctTokenPos: [{ token: chunks[0], pos: "Nomen" }, { token: chunks[1], pos: "Verb" }],
        }, true, lang)
        const title = page.getByText(correctLabel, { exact: true })
        await expect(title.locator("..").locator(".lucide-check")).toBeVisible()
        await expect(title).toBeInViewport({ ratio: 1 })
        await expect(page.getByText(chunks[1], { exact: true })).toBeInViewport({ ratio: 1 })
        await shot(page, `${name}-words`)

        for (const { type, solution, heading } of [
          { type: "sentence-builder", solution: { correctChunks: chunks }, heading: strings.sentenceBuilder.correctSentence },
          { type: "fill-blank", solution: { correctOptions: chunks }, heading: strings.fillBlank.correctAnswers },
        ]) {
          const question = lang === "fr" ? "Comment la phrase se termine-t-elle ?" : "Wie endet der Satz?"
          await show(page, "SHOW_RESPONSES", { ...responses, ...solution, question, type }, true, lang)
          const title = page.getByText(heading, { exact: true })
          await expect(title.locator("..").locator(".lucide-check")).toBeInViewport({ ratio: 1 })
          await expect(title.locator("../../..")).toHaveCSS("opacity", "1")
          const solutionText = type === "sentence-builder" ? chunks.join(" ") : chunks[1]
          await expect(page.getByText(solutionText, { exact: true })).toBeInViewport({ ratio: 1 })
          await shot(page, `${name}-${type}`)
        }
      })
    }
  })
}

const POSITIONS = ["Artikel", "Adjektiv", "Nomen", "Verb", "Adverb"]
const IDEAS = { "ist gesund": 6, "spart geld": 6, "keine abgase und kein lärm im quartier": 4, bewegung: 3, "man kommt schneller an als mit dem bus": 1 }
/** One reveal of each question type, filled as a class would. */
const sentenceChunks = ["Im Winter", "fahren wir", "mit dem Zug", "in die Berge"]
const REVEALS: Record<string, object> = {
  choice: { question: "Wie heisst die Bundesstadt der Schweiz?", answers: ["Zürich", "Bern", "Genf", "Basel"], solutions: [1], responses: { 0: 12, 1: 114, 2: 4, 3: 1 } },
  boolean: { question: "Die Schweiz hat vier offizielle Landessprachen.", answers: ["Wahr", "Falsch"], solutions: [0], responses: { 0: 21, 1: 3 } },
  "multiple-select": { question: "Welche Zahlen sind Primzahlen?", answers: ["2", "3", "4", "6"], solutions: [0, 1], responses: { 0: 20, 1: 18, 2: 2 } },
  poll: { question: "Welche Jahreszeit magst du am liebsten?", answers: ["Frühling", "Sommer", "Herbst", "Winter"], responses: { 0: 4, 1: 12, 2: 3, 3: 5 } },
  confidence: { question: "Wie sicher bist du beim Bruchrechnen?", answers: ["", "", ""], responses: { 0: 12, 1: 8, 2: 4 } },
  slider: { question: "Wie viele Kantone hat die Schweiz?", correct: 26, averageGuess: 22.4, unit: "Kantone" },
  mathematik: { question: "Was ist 6 mal 7?", correctAnswer: "42" },
  "type-answer": { question: "Wie heisst der höchste Berg der Schweiz?", acceptedAnswers: ["Dufourspitze", "Monte Rosa"], matchMode: "normalized", textResponses: { dufourspitze: 9, matterhorn: 5, eiger: 2, dom: 1, "monte rosa": 1 } },
  "sentence-builder": { question: "Bilde einen Satz aus den Wörtern.", correctChunks: sentenceChunks, textResponses: { "im winter fahren wir mit dem zug in die berge": 14, "fahren wir im winter mit dem zug in die berge": 7 } },
  wortarten: { question: "Bestimme die Wortarten im Satz.", correctTokenPos: ["Der", "kleine", "Hund", "bellt", "laut"].map((token, i) => ({ token, pos: POSITIONS[i] })) },
  sequencing: { question: "Bringe die Schritte beim Teekochen in die richtige Reihenfolge.", items: ["Wasser aufkochen", "Tee in die Tasse geben", "Wasser darüber giessen", "Fünf Minuten warten"].map((label, i) => ({ id: String(i), label })), correctOrder: ["0", "1", "2", "3"] },
  "fill-blank": { question: "Ergänze den Satz.", correctOptions: ["Graubünden", "Nordsee"] },
  matching: { question: "Ordne jedem Land seine Hauptstadt zu.", correctMatchPairs: [["Frankreich", "Paris"], ["Deutschland", "Berlin"], ["Italien", "Rom"], ["Österreich", "Wien"]] },
  "drop-pin": { question: "Markiere beide Seen auf der Karte.", dropPin },
  brainstorm: { question: "Nenne einen Vorteil von Velofahren.", textResponses: IDEAS },
  "word-cloud": { question: "Nenne ein Wort, das dir zum Sommer einfällt.", textResponses: { sonne: 6, glace: 4, badi: 3, ferien: 3, meer: 2, wärme: 1, wassermelone: 1, sonnencreme: 1, zelten: 1, velotour: 1, grillieren: 1, gewitter: 1 } },
  "micro-lesson": { question: "Wusstest du das?", answers: ["Der Aletschgletscher ist der grösste Gletscher der Alpen.", "Er ist rund zwanzig Kilometer lang und liegt im Wallis."] },
}

const SPECIAL_ANSWERS = [
  { type: "slider", question: "Wie viele Kantone hat die Schweiz?", fields: { min: 1, max: 50, unit: "Kantone" } },
  { type: "mathematik", question: "Was ist 6 mal 7?", fields: {} },
  { type: "type-answer", question: "Wie heisst der höchste Berg der Schweiz?", fields: {} },
  { type: "wortarten", question: "Bestimme die Wortarten im Satz.", fields: { tokens: ["Der", "kleine", "Hund", "bellt", "laut."], disabledTokens: [0], posSet: ["Nomen", "Adjektiv", "Verb", "Adverb"] } },
  { type: "sentence-builder", question: "Bilde einen Satz.", fields: { shuffledChunks: ["in die Berge", "mit dem Zug", "fahren wir", "Im Winter"] } },
  { type: "sequencing", question: "Bringe die Schritte beim Teekochen in die richtige Reihenfolge.", fields: { shuffledItems: [{ id: "c", label: "Tee ziehen lassen" }, { id: "a", label: "Wasser aufkochen" }, { id: "b", label: "Tee aufgiessen" }] } },
  { type: "fill-blank", question: "Ergänze den Satz.", fields: { segments: ["Die Hauptstadt ist ", "."], slotOptions: [["Bern", "Rom"]] } },
  { type: "matching", question: "Ordne jedem Land seine Hauptstadt zu.", fields: { matchItems: [{ label: "Schweiz", options: ["Bern", "Paris"] }, { label: "Frankreich", options: ["Bern", "Paris"] }] } },
  { type: "drop-pin", question: "Markiere beide Seen auf der Karte.", fields: { media: { type: "image", url: dropPin.imageUrl } } },
  { type: "brainstorm", question: "Nenne einen Vorteil von Velofahren.", fields: { answers: Object.keys(IDEAS).slice(0, 3) } },
  { type: "word-cloud", question: "Nenne ein Wort, das dir zum Sommer einfällt.", fields: { answers: ["Badi", "Glace", "Ferien"] } },
  { type: "micro-lesson", question: "Wusstest du das?", fields: { answers: ["Der Aletschgletscher ist der grösste Gletscher der Alpen.", "Er ist rund zwanzig Kilometer lang und liegt im Wallis."] } },
]

/** What the last row cannot read: small, cut off or covered texts. Sizes in px of a picture 1366 wide. */
const unreadable = (page: Page) => page.evaluate(() => {
  const texts: { text: string; owner: Element; boxes: DOMRect[] }[] = []
  const found: string[] = []
  const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const owner = walker.currentNode.parentElement!
    const text = walker.currentNode.textContent!.trim()
    if (!text || !owner.checkVisibility({ visibilityProperty: true }) || owner.closest('[data-testid="presenter-toolbar"], .sr-only, button')) continue
    const size = parseFloat(getComputedStyle(owner).fontSize) * 1366 / innerWidth
    if (size < 25.95) found.push(`${text}: ${Math.round(size)}px`)
    const range = document.createRange()
    range.selectNodeContents(walker.currentNode)
    texts.push({ text, owner, boxes: [...range.getClientRects()] })
  }
  for (const { text, owner, boxes } of texts) {
    for (const { left, right, top, bottom } of boxes) {
      for (const [x, y] of [[left + 2, top + 4], [right - 2, bottom - 4]]) {
        const hit = document.elementFromPoint(x!, y!)
        if (!hit || !(hit.contains(owner) || owner.contains(hit))) found.push(`${text}: covered`)
      }
      for (let box = owner.parentElement; box; box = box.parentElement) {
        const { overflowY } = getComputedStyle(box)
        const frame = box.getBoundingClientRect()
        if (overflowY !== "visible" && (top + 3 < frame.top || bottom - 3 > frame.bottom)) found.push(`${text}: cut off`)
      }
      for (const other of texts) {
        if (other.text !== text && other.boxes.some((box) =>
          Math.min(right, box.right) - Math.max(left, box.left) > 2 && Math.min(bottom, box.bottom) - Math.max(top, box.top) > 8)) found.push(`${text}: on ${other.text}`)
      }
    }
  }
  return [...new Set(found)]
})

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) {
  for (const beamer of [false, true]) {
    test.describe(`large numbers on the ${beamer ? "beamer" : "host"} at ${width}x${height}`, () => {
      test.use({ viewport: { width, height } })
      test.beforeEach(({ page }) => useAppFont(page))
      const reveal = (page: Page, correct: number, unit: string | undefined, averageGuess: number) =>
        show(page, "SHOW_RESPONSES", { ...responses, type: "slider", question: "Wie gross ist diese Zahl?", correct, unit, averageGuess }, beamer)
      const fontSize = (page: Page, number: string) => page.locator(".stage-board-below").getByText(number).first()
        .evaluate(el => parseFloat(getComputedStyle(el).fontSize))

      test("a long unit and the average stay in view", async ({ page }) => {
        for (const [correct, unit, average, number] of [
          [384_400, "Kilometer", 402_000, "384’400"], [434_335, "Quadratkilometer", 512_000, "434’335"],
          [41_285, "Quadratkilometer", 38_500, "41’285"], [8_849, "Meter über Meer in Nepal", 9_120, "8849"],
        ] as const) {
          await reveal(page, correct, unit, average)
          await expect(page.getByText(/^Schnitt der Schätzungen/)).toContainText(unit)
          await shot(page, `n335-zahl-${beamer ? "beamer" : "host"}-${correct}`)
          expect.soft(await unreadable(page), number).toEqual([])
          expect.soft(await page.locator(".stage-board-field").last().evaluate(el => el.scrollHeight - el.clientHeight), number).toBeLessThanOrEqual(0)
          // Still the largest text of the board by far.
          expect.soft(await fontSize(page, number), number).toBeGreaterThan(height * 0.2)
        }
      })

      test("a number that has its room keeps its size", async ({ page }) => {
        for (const [correct, unit, average, number] of [
          [1291, undefined, 1310, "1291"], [26, "Kantone", 22.4, "26"], [12, "Mitgliedstaaten", 14.5, "12"], [7.5, "Liter pro Tag", 6.2, "7,5"],
          [4478, "Meter über Meer", 4300, "4478"], [1500, "Millionen Jahre", 1720, "1500"],
          [8_700_000, "Einwohner", 9_100_000, "8’700’000"], [149_600_000, "km", 151_000_000, "149’600’000"],
        ] as const) {
          await reveal(page, correct, unit, average)
          await expect(page.getByText(/^Schnitt der Schätzungen/)).toBeVisible()
          expect.soft(await unreadable(page), number).toEqual([])
          expect.soft(await fontSize(page, number), number).toBeCloseTo(Math.min(height * 0.34, width * 0.22, width * 1.25 / number.length), 0)
        }
      })
    })
  }
}

for (const [width, height] of [[1366, 768], [1920, 1080], [1024, 768], [960, 540]]) {
  for (const beamer of [false, true]) {
    test.describe(`reveal on the ${beamer ? "beamer" : "host"} at ${width}x${height}`, () => {
      test.use({ viewport: { width, height } })
      test.beforeEach(({ page }) => useAppFont(page))

      if (!beamer && width === 960) {
        test("a number with a long unit and no average stays in view", async ({ page }) => {
          const prompt = "Wie hoch ist der höchste Berg der Erde, gemessen vom Meeresspiegel bis zum Gipfel an der Grenze zwischen Nepal und China?"
          const unit = "Meter über Meer in Nepal"
          const reveal = (question: string) => show(page, "SHOW_RESPONSES", {
            ...responses, type: "slider", question, correct: 8_849, unit,
          })
          const number = page.locator("[data-stage-number]")
          const fontSize = () => number.evaluate(el => parseFloat(getComputedStyle(el).fontSize))

          await reveal(prompt)
          await expect(page.getByText(unit, { exact: true })).toBeVisible()
          await shot(page, "n338-short-question")
          expect(await fontSize()).toBeCloseTo(height * 0.34, 1)

          const paragraphs = Array(5).fill(prompt)
          await reveal(paragraphs.join("\n\n"))
          await expect(page.getByRole("heading", { name: paragraphs.join(" "), exact: true })).toBeVisible()
          await expect(page.getByText(/^Schnitt der Schätzungen/)).toHaveCount(0)
          await shot(page, "n338-long-question")
          const bottom = await number.evaluate(el => {
            const range = document.createRange()
            range.selectNodeContents(el)
            return range.getBoundingClientRect().bottom
          })
          expect(bottom).toBeLessThanOrEqual(height)
          expect(await unreadable(page)).toEqual([])
        })
      }

      for (const [type, data] of Object.entries(REVEALS)) {
        test(`the last row reads the whole ${type} reveal`, async ({ page }) => {
          await show(page, "SHOW_RESPONSES", { ...responses, type, ...data }, beamer)
          await expect(page.getByRole("heading").first()).toBeInViewport({ ratio: 1 })
          if (type === "drop-pin") await expect(page.getByTestId("drop-pin-reveal").locator("img")).toBeInViewport({ ratio: 1 })
          await shot(page, `a014-${beamer ? "beamer" : "host"}-${type}`)
          if (type === "word-cloud") {
            const word = page.getByText("sonne", { exact: true })
            expect(await word.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(width * 0.05)
          }
          if (type === "drop-pin") {
            const image = await page.getByTestId("drop-pin-reveal").locator("img").boundingBox()
            expect(image!.height).toBeGreaterThan(height * 0.5)
          }
          if (type === "confidence") {
            for (const label of [de.confidence.medium, de.confidence.low]) {
              expect(await page.getByText(label, { exact: true }).evaluate(el => {
                const range = document.createRange()
                range.selectNodeContents(el)
                return range.getBoundingClientRect().height / parseFloat(getComputedStyle(el).fontSize)
              })).toBeLessThan(1.5)
            }
          }
          expect(await unreadable(page)).toEqual([])
          expect(await page.getByTestId("responses-view").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
          for (const board of await page.getByTestId("responses-view").locator(".stage-board").all()) {
            expect(await board.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
          }
        })
      }

      test("Z042C shows the entire option bank at the editor limits", async ({ page }) => {
        const words = ["Bern", "Chur", "Uri", "Zug", "Basel", "Genf", "Thun", "Olten", "Luzern", "Brig", "Biel", "Aarau"]
        const chunks = ["auf dem Weg zur Schule", "heute", "früh", "wir", "hören", "die", "Vögel", "und",
          "im Wald", "sehen", "drei", "kleine", "Füchse", "hinter", "den", "Bäumen"]
        const items = Array.from({ length: 16 }, (_, i) => ({ id: String(i), label: `Tasse ${i + 1} mit Tee füllen` }))
        const blanks = { segments: ["In ", " und ", ", bei ", " sowie ", ", in ", ", bei ", ", in ", " und ", "."], slotOptions: Array(8).fill(words) }
        const question = "Welche Antwort passt?"
        for (const media of [undefined, { type: "image", url: dropPin.imageUrl }]) {
          for (const [type, fields, count] of [
            ["sentence-builder", { shuffledChunks: chunks }, 16],
            ["sequencing", { shuffledItems: items }, 16],
            ["fill-blank", blanks, 96],
            ["matching", { matchItems: words.map((_, i) => ({ label: `Ort ${i + 1}`, options: words })) }, 24],
            ["sequencing", { shuffledItems: items.slice(0, 8) }, 8],
          ] as const) {
            const name = `${beamer ? "beamer" : "host"}-${type}-${count}-${media ? "bild" : "text"}`
            await show(page, "SELECT_ANSWER", { type, question, time: 125, totalPlayer: 40, media, ...fields }, beamer, "de", true)
            const options = page.locator(".stage-board-below li")
            await expect(options).toHaveCount(count)
            await shot(page, name)
            expect.soft(await unreadable(page), name).toEqual([])
            expect.soft(await options.evaluateAll(nodes => nodes.filter(node => {
              const rect = node.getBoundingClientRect()
              return !rect.width || !rect.height || rect.top < 0 || rect.bottom > innerHeight + 1 || rect.left < 0 || rect.right > innerWidth + 1
                || getComputedStyle(node).visibility !== "visible"
            }).length), name).toBe(0)
            expect.soft(await options.last().evaluate(node => node.getBoundingClientRect().right), name).toBeCloseTo(width, 0)
            if (media) {
              const image = (await page.getByRole("img", { name: question }).boundingBox())!
              const board = (await page.locator(".stage-board").boundingBox())!
              expect.soft(image.height, name).toBeGreaterThanOrEqual(count === 8 ? board.height / 3 : 48)
            }
          }
        }
        for (const [type, solution, count] of [
          ["sequencing", { items, correctOrder: items.map(item => item.id) }, 16],
          ["matching", { correctMatchPairs: words.map((word, i) => [`Ort ${i + 1}`, word]) }, 12],
          ["fill-blank", { correctOptions: words.slice(0, 8) }, 8],
        ] as const) {
          await show(page, "SHOW_RESPONSES", { ...responses, question, type, ...solution }, beamer)
          await expect(page.locator(".stage-board-below li:visible")).toHaveCount(count)
          await shot(page, `${beamer ? "beamer" : "host"}-${type}-loesung`)
          expect.soft(await unreadable(page), type).toEqual([])
        }
        await show(page, "SHOW_RESPONSES", { ...responses, question, type: "sentence-builder", correctChunks: chunks }, beamer)
        await expect(page.locator(".stage-board-below").getByText(chunks.join(" "), { exact: true })).toBeInViewport({ ratio: 1 })
        await shot(page, `${beamer ? "beamer" : "host"}-sentence-builder-loesung`)
        expect(await unreadable(page)).toEqual([])
        await show(page, "SELECT_ANSWER", {
          type: "fill-blank", question, time: 30, ...blanks,
          slotOptions: Array(8).fill(words.map(word => `Eine sehr lange Antwort aus der Stadt ${word}`)),
        }, beamer, "de", true)
        await expect(page.getByText("Alle Wörter stehen auf dem Handy")).toBeInViewport({ ratio: 1, timeout: 1000 })
        await shot(page, `${beamer ? "beamer" : "host"}-hinweis`)
        expect(await unreadable(page)).toEqual([])
      })

      test("special answer phases show the same readable stage header", async ({ page }) => {
        const optionSelectors: Partial<Record<string, string>> = {
          "sentence-builder": ".stage-board-below li",
          sequencing: ".stage-board-below li",
          matching: '[data-testid="slot-board"] ul:last-child li',
          "fill-blank": ".stage-board-below li",
          wortarten: ".stage-board-below li",
        }
        for (const { type, question, fields } of SPECIAL_ANSWERS) {
          await show(page, "SELECT_ANSWER", { ...fields, type, question, cooldown: 125, time: 125, totalPlayer: 40, answeredCount: 19 }, beamer, "fr", true)
          await expect(page.getByRole("heading", { name: question }), type).toBeInViewport({ ratio: 1 })
          await shot(page, `z042-answers-${beamer ? "beamer" : "host"}-${type}`)
          await expect(page.getByRole("timer"), type).toHaveText("125 s")
          await expect(page.getByTestId("time-bar-track"), type).toHaveCSS("width", `${width}px`)
          expect.soft(await unreadable(page), type).toEqual([])
          const field = page.locator(".stage-board-below")
          if (type === "drop-pin") {
            expect.soft((await field.boundingBox())!.height).toBeLessThanOrEqual(5)
          }
          if (["mathematik", "type-answer", "brainstorm", "word-cloud"].includes(type)) {
            expect.soft(await field.innerText(), type).toContain("téléphone")
          }
          if (type === "slider") {
            expect.soft(await field.getByText("26", { exact: true }).evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(height * 0.06 - 0.1)
          }
          if (type === "fill-blank") {
            const blank = field.getByText("?", { exact: true })
            await expect.soft(blank).toBeVisible({ timeout: 500 })
            if (await blank.count()) expect((await paint(blank)).fill).toBe((await paint(blank)).accent)
          }
          if (type === "wortarten") {
            await expect.soft(field.getByText("Hund", { exact: true })).toHaveCSS("text-decoration-line", "underline", { timeout: 500 })
            await expect.soft(field.getByText("Der", { exact: true })).toHaveCSS("text-decoration-line", "none", { timeout: 500 })
            expect.soft(await field.locator("li").allTextContents()).toEqual(["Nom", "Adjectif", "Verbe", "Adverbe"])
          }
          const options = optionSelectors[type]
          if (options) {
            const items = page.locator(options)
            expect(await items.count(), type).toBeGreaterThan(0)
            for (const [index, item] of (await items.all()).entries()) {
              await expect.soft(item, type).toHaveCSS("border-top-left-radius", "0px", { timeout: 500 })
              const colours = await paint(item)
              expect.soft(colours.fill, type).toBe(colours.answers[index % 4])
            }
            const last = (await items.last().boundingBox())!
            expect.soft(last.y + last.height, type).toBeCloseTo(height, 0)
            expect.soft(last.x + last.width, type).toBeCloseTo(width, 0)
          }
        }
      })

      test("projector solution is a field and tile symbols match the capital letters", async ({ page }) => {
        await show(page, "SHOW_RESPONSES", { ...responses, type: "slider", ...REVEALS.slider }, beamer)
        const value = page.getByText("26 Kantone", { exact: true })
        const question = page.getByRole("heading").first()
        await expect(value).toBeInViewport({ ratio: 1 })
        expect(await value.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(
          2 * await question.evaluate(el => parseFloat(getComputedStyle(el).fontSize)),
        )
        expect((await value.boundingBox())!.x).toBeCloseTo((await question.boundingBox())!.x, 0)
        const solutionField = page.locator(".stage-board-below")
        await expect(solutionField.getByText(de.slider.correctAnswer)).toBeVisible()
        const field = await paint(solutionField)
        expect(contrastRatio(field.text, field.ground)).toBeGreaterThanOrEqual(4.5)

        await show(page, "SHOW_RESPONSES", { ...responses, type: "choice", ...REVEALS.choice }, beamer)
        for (const tile of await page.getByTestId("response-tiles").locator("[data-tile]").all()) {
          const ratio = await tile.evaluate(el => {
            const shape = el.querySelector("svg")!
            const letter = el.querySelector("[data-tile-text]")!
            return shape.getBoundingClientRect().height / parseFloat(getComputedStyle(letter).fontSize)
          })
          expect(ratio).toBeCloseTo(0.94, 1)
        }
      })

      test("a stored order and a stored pin still reveal in Chinese", async ({ page }) => {
        const labels = ["烧水", "把茶叶放进杯里", "倒入热水", "等五分钟", "取出茶叶"]
        await show(page, "SHOW_RESPONSES", {
          ...responses, type: "sequencing", question: "按照正确的顺序泡茶。",
          items: labels.map((label, i) => ({ id: String(i), label })).reverse(),
          correctOrder: labels.map((_, i) => String(i)),
        }, beamer, "zh")
        const ordered = page.locator(".stage-board-below ol li")
        await expect(ordered).toHaveText(labels.map((label, i) => `${i + 1}${label}`))
        expect(await unreadable(page)).toEqual([])
        await shot(page, `z042-zh-${beamer ? "beamer" : "host"}-sequencing`)

        await show(page, "SHOW_RESPONSES", {
          ...responses, type: "drop-pin", question: "在图上选出正确的位置。",
          media: { url: dropPin.imageUrl }, correctAnswer: "2 zone(s)", correctHotspotIndex: 0,
        }, beamer, "zh")
        const image = page.locator(".stage-board-below img")
        await expect(image).toHaveJSProperty("naturalWidth", 200)
        await expect(image).toBeInViewport({ ratio: 1 })
        const picture = await image.boundingBox()
        expect(picture!.x + picture!.width / 2).toBeCloseTo(width / 2, 0)
        await expect(page.locator(".stage-board-below")).not.toContainText("zone(s)")
        expect(await unreadable(page)).toEqual([])
        await shot(page, `z042-zh-${beamer ? "beamer" : "host"}-drop-pin`)
        await show(page, "SHOW_RESPONSES", {
          ...responses, type: "drop-pin", question: "在图上选出正确的位置。",
          dropPin: { ...dropPin, hotspotSpace: "frame" },
        }, beamer, "zh")
        const zone = page.getByTestId("drop-pin-reveal-zone-0")
        await expect(zone).toBeInViewport({ ratio: 1 })
        const frame = (await page.getByTestId("drop-pin-reveal").locator("img").boundingBox())!
        expect(frame.width / frame.height).toBeCloseTo(16 / 9, 2)
        expect((await zone.boundingBox())!.x).toBeCloseTo(frame.x + frame.width * 0.1, 0)
      })

      test("a whole class of different answers leaves the question and the solution on screen", async ({ page }) => {
        const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`Antwort Nummer ${i + 1} der Klasse`, 1]))
        const sentence = "Der Aletschgletscher ist der grösste Gletscher der Alpen und liegt im Wallis. "
        for (const [type, solution] of [["type-answer", "Dufourspitze"], ["sentence-builder", sentenceChunks.join(" ")], ["brainstorm"], ["word-cloud"], ["micro-lesson"]] as const) {
          await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type], textResponses: many, ...(type === "micro-lesson" && { answers: Array(6).fill(sentence.repeat(3)) }) }, beamer)
          await expect(page.getByText(type === "micro-lesson" ? /Aletschgletscher/ : "Antwort Nummer 1 der Klasse", { exact: type !== "micro-lesson" }).first(), type).toBeInViewport()
          await expect(page.getByRole("heading").first(), type).toBeInViewport({ ratio: 1 })
          if (solution) await expect(page.getByText(solution, { exact: true }), type).toBeInViewport({ ratio: 1 })
          expect((await page.getByRole("heading").first().boundingBox())!.y, type).toBeGreaterThanOrEqual(beamer ? 0 : 76)
          await shot(page, `a014-viele-${beamer ? "beamer" : "host"}-${type}`)
          if (type === "word-cloud" || type === "brainstorm") {
            expect(await unreadable(page)).toEqual([])
            const visible = await page.locator("[data-ranking-row]:visible").count()
            expect.soft(visible, type).toBeGreaterThanOrEqual(7)
            await expect(page.locator(".stage-board-below p")).toContainText(`und ${30 - visible} weitere Antworten`)
            const short = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`Wort ${i + 1}`, 1]))
            await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type], textResponses: short }, beamer)
            await expect(page.getByText("Wort 1", { exact: true })).toBeVisible()
            await shot(page, `${beamer ? "beamer" : "host"}-kurz-${type}`)
            expect.soft(await page.locator("[data-ranking-row]:visible").count(), type).toBe(30)
            expect.soft(await unreadable(page)).toEqual([])
          }
        }
      })

      test("lists as many whole answers as fit, the most frequent first, and counts the rest", async ({ page }) => {
        const answers = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`Antwort Nummer ${i + 1} der Klasse`, i === count - 1 ? 4 : 1]))
        for (const type of ["type-answer", "sentence-builder", "brainstorm"]) {
          await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type], textResponses: answers(30) }, beamer)
          const rows = page.locator("[data-ranking-row]")
          await expect(rows, type).toHaveCount(30)
          const hint = page.getByText(/^und \d+ weitere Antworten$/)
          await expect(hint, type).toBeInViewport({ ratio: 1 })
          await shot(page, `a014-weitere-${beamer ? "beamer" : "host"}-${type}`)
          const shown = await rows.evaluateAll((els) => els
            .filter((el) => getComputedStyle(el).visibility === "visible")
            .map((el) => {
              const { top, bottom } = el.getBoundingClientRect()
              const frame = el.parentElement!.parentElement!.getBoundingClientRect()
              return { text: el.firstElementChild!.textContent, bottom, height: bottom - top, whole: top >= frame.top - 1 && bottom <= frame.bottom + 1 }
            }))
          await expect(hint, type).toHaveText(`und ${30 - shown.length} weitere Antworten`)
          expect(shown[0]!.text, type).toBe("Antwort Nummer 30 der Klasse")
          expect(shown.filter(({ whole }) => !whole), type).toEqual([])
          // The hint follows the last row, and no further row had room above it.
          const { bottom, height } = shown.at(-1)!
          const { y } = (await hint.boundingBox())!
          expect(y - bottom, type).toBeGreaterThanOrEqual(0)
          expect(y - bottom, type).toBeLessThan(height + 24)

          if (!beamer) {
            await rows.first().evaluate((el) => el.parentElement!.parentElement!.scrollTo(0, 9999))
            await expect(rows.last(), type).toBeInViewport({ ratio: 1 })
            await expect(hint, type).toHaveCount(0)
          }
          await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type], textResponses: answers(3) }, beamer)
          await expect(rows, type).toHaveCount(3)
          for (const row of await rows.all()) await expect(row, type).toBeInViewport({ ratio: 1 })
          await expect(page.getByText(/weitere Antwort/), type).toHaveCount(0)
        }
      })

      if (width >= 1366) test("Höhepunkte der Runde: Motiv mit stabilem Glyphenrückfall", async ({ page }) => {
        // Keep the first award on screen while checking the image and its fallback.
        await show(page, "SHOW_ROUND_RECAP", { round: 1, roundRecap: [
          { key: "fastest_finger", winnerName: "Lena", value: 1500 }, { key: "rank_climber", winnerName: "Mia", value: 3 },
        ] }, beamer, "de", true, { round: 1, step: 0, paused: true })
        const recap = page.getByTestId("recap-sequence")
        await expect(recap.getByText("Lena", { exact: true })).toBeInViewport({ ratio: 1 })
        const motif = recap.locator('img[alt=""]')
        await expect(motif).toBeVisible()
        await expect.poll(() => motif.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
        const size = await motif.boundingBox()
        expect(size!.width).toBeCloseTo(height * 0.36, 1)
        const glyph = recap.locator("svg:visible")
        await expect(glyph).toHaveCount(0)
        await shot(page, `a014-${beamer ? "beamer" : "host"}-rueckblick`)
        expect(await unreadable(page)).toEqual([])

        if (width === 1366) {
          await page.setViewportSize({ width: 844, height: 390 })
          const label = recap.getByText(de.roundRecap.fastest_finger, { exact: true })
          const winner = recap.getByText("Lena", { exact: true })
          await expect(motif).toBeVisible()
          await expect(motif).toHaveCSS("width", "128px")
          await expect(motif).toHaveCSS("height", "128px")
          expect(Math.abs((await label.boundingBox())!.y - (await winner.boundingBox())!.y)).toBeLessThanOrEqual(1)
          await page.setViewportSize({ width: 375, height: 450 })
          await expect(motif).toHaveCSS("width", "64px")
          await expect(motif).toHaveCSS("height", "64px")
          await page.setViewportSize({ width, height })
          // The compact image stays visible until the recap moves back into the stage portal.
          await expect.poll(async () => (await motif.boundingBox())?.width).toBe(size!.width)
        }

        await motif.dispatchEvent("error")
        await expect(motif).toHaveCount(0)
        await expect(glyph).toHaveCount(1)
        expect(await glyph.boundingBox()).toEqual(size)
        const ink = await glyph.evaluate((el) => {
          const probe = document.createElement("i")
          probe.style.color = "var(--color-field-ink)"
          el.parentElement!.append(probe)
          const expected = getComputedStyle(probe).color
          probe.remove()
          return { colour: getComputedStyle(el).color, expected }
        })
        expect(ink.colour).toBe(ink.expected)
      })
    })
  }
}

const LONG_LESSON = [
  "Wasser im Glas ist flüssig.", "Ein Teil verdunstet.", "Wasser steigt als Dampf auf.", "Oben ist die Luft kälter.",
  "Der Dampf kühlt dort ab.", "Es entstehen kleine Tropfen.", "Viele Tropfen bilden eine Wolke.", "Der Wind trägt sie weiter.",
  "Die Tropfen wachsen.", "Grosse Tropfen fallen als Regen.", "Manche fallen als Schnee.", "Schnee sammelt sich auf Bergen.",
  "Im Frühling schmilzt er.", "Wasser fliesst in Bächen ab.", "Bäche fliessen in Flüsse.", "Ein Teil versickert im Boden.",
  "Quellen bringen es zurück.", "Flüsse münden ins Meer.", "Die Sonne wärmt das Meer.", "Der Kreislauf beginnt neu.",
].map((line, i) => `${i + 1}. ${line}`)
/** 100 words, the most the server accepts. Word 84 is "Wandergruppe". */
const LONG_PAIRS = `Der/Artikel neugierige/Adjektiv Pfadfinder/Nomen zeichnet/Verb die/Artikel Karte/Nomen und/Konjunktion beobachtet/Verb
  die/Artikel Vögel/Nomen am/Präposition Fluss/Nomen Seine/Pronomen jüngere/Adjektiv Schwester/Nomen erklärt/Verb ihm/Pronomen
  die/Artikel Schilder/Nomen auf/Präposition dem/Artikel Weg/Nomen und/Konjunktion zählt/Verb die/Artikel bunten/Adjektiv Häuser/Nomen
  Ein/Artikel freundlicher/Adjektiv Nachbar/Nomen bringt/Verb frisches/Adjektiv Wasser/Nomen weil/Konjunktion die/Artikel beiden/Pronomen
  seit/Präposition dem/Artikel Aufbruch/Nomen fast/Adverb nichts/Pronomen getrunken/Verb haben/Verb Nach/Präposition einer/Artikel
  langen/Adjektiv Rast/Nomen folgen/Verb sie/Pronomen dem/Artikel schmalen/Adjektiv Weg/Nomen über/Präposition die/Artikel Brücke/Nomen
  auf/Präposition der/Pronomen bereits/Adverb mehrere/Pronomen Schülerinnen/Nomen auf/Präposition ihre/Pronomen Lehrperson/Nomen warten/Verb
  Die/Artikel Lehrperson/Nomen öffnet/Verb den/Artikel Rucksack/Nomen verteilt/Verb reife/Adjektiv Äpfel/Nomen und/Konjunktion lobt/Verb
  heute/Adverb besonders/Adverb laut/Adverb und/Konjunktion herzlich/Adverb die/Artikel ganze/Adjektiv müde/Adjektiv kleine/Adjektiv
  Wandergruppe/Nomen Danach/Adverb singen/Verb alle/Pronomen ein/Artikel fröhliches/Adjektiv Lied/Nomen und/Konjunktion laufen/Verb
  langsam/Adverb zum/Präposition kleinen/Adjektiv Bahnhof/Nomen neben/Präposition dem/Artikel alten/Adjektiv Schulhaus/Nomen`
  .split(/\s+/).map((pair) => { const [token, pos] = pair.split("/"); return { token: token!, pos: pos! } })

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) {
  for (const beamer of [true, false]) {
    test.describe(`N315 long contents on the ${beamer ? "beamer" : "host"} at ${width}x${height}`, () => {
      test.use({ viewport: { width, height } })
      test.beforeEach(({ page }) => useAppFont(page))
      const screen = beamer ? "beamer" : "host"

      test("a lesson of 20 short lines ends on the screen in the question and in the reveal", async ({ page }) => {
        const question = "Wie funktioniert der Wasserkreislauf?"
        for (const status of ["SELECT_ANSWER", "SHOW_RESPONSES"]) {
          const phase = status === "SELECT_ANSWER" ? "frage" : "aufloesung"
          await show(page, status, { ...responses, type: "micro-lesson", question, time: 60, totalPlayer: 24, answers: [LONG_LESSON.join("\n")] }, beamer, "de", true)
          const last = page.getByTestId("microlesson-container").getByText("Der Kreislauf beginnt neu.")
          await expect(last, phase).toBeInViewport({ ratio: 1 })
          await expect(page.getByRole("heading", { name: question }), phase).toBeInViewport({ ratio: 1 })
          await shot(page, `n315-merktext-${phase}-${screen}`)
          expect(await unreadable(page), phase).toEqual([])
        }
      })

      test("a short lesson keeps its size, and a wide formula never covers a second column", async ({ page }) => {
        const formula = "\\(\\frac{Verdunstung + Niederschlag + Abfluss + Versickerung + Speicher}{Sonne + Wind + Luft + Meer + Berge + Seen}\\)"
        for (const [name, answers] of [
          ["kurz", ["Der Aletschgletscher ist der grösste Gletscher der Alpen.", "Er ist rund zwanzig Kilometer lang und liegt im Wallis."]],
          ["formel", [...LONG_LESSON.slice(0, 14), formula]],
        ] as const) {
          await show(page, "SHOW_RESPONSES", { ...responses, type: "micro-lesson", question: "Wusstest du das?", answers }, beamer)
          const text = page.getByTestId("microlesson-container").locator("p")
          await expect(text).toContainText(name === "kurz" ? "Wallis" : "Verdunstung")
          await expect(text).toBeInViewport({ ratio: 1 })
          await expect(text).toHaveCSS("column-count", "auto")
          if (name === "kurz") await expect(text).not.toHaveAttribute("style", /font-size/)
          await shot(page, `n315-merktext-${name}-${screen}`)
        }
      })

      for (const [name, pairs, question] of [
        ["84 words", LONG_PAIRS.slice(0, 84), "Bestimme die Wortarten im Text."],
        ["100 words", LONG_PAIRS, "Bestimme die Wortarten im Text."],
        ["100 words below a long question", LONG_PAIRS, "Bestimme die Wortarten im Text über den Ausflug der Klasse. ".repeat(5).trim()],
        ["100 long words", LONG_PAIRS.map(({ token }) => ({ token: `${token}${"überwachungsaufgabe".repeat(2)}`, pos: "Nomen" })), "Bestimme die Wortarten im Text."],
      ] as const) {
        test(`the solution of ${name} ends with its last pair or with the number of the missing ones`, async ({ page }) => {
          await show(page, "SHOW_RESPONSES", { ...responses, type: "wortarten", question, correctTokenPos: pairs }, beamer)
          const rows = page.locator(".stage-board-below div:has(> span + span + span)")
          await expect(rows).toHaveCount(pairs.length)
          await page.evaluate(() => document.fonts.ready)
          const more = page.getByText(/^und \d+ weiteres? W[oö]rt(er)?$/)
          if (name === "84 words") {
            await expect(more).toHaveCount(0)
            await expect(rows.last()).toHaveText("Wandergruppe · Nomen")
            await expect(rows.last()).toBeInViewport({ ratio: 1 })
          }
          if (name === "100 long words") await expect(more).toBeInViewport({ ratio: 1 })
          await shot(page, `n315-wortarten-${name.replaceAll(" ", "-")}-${screen}`)
          const shown = await rows.evaluateAll((all) => all.filter((row) => getComputedStyle(row).visibility === "visible").length)
          expect(shown).toBeGreaterThan(10)
          if (shown < pairs.length) await expect(more).toHaveText(new RegExp(`^und ${pairs.length - shown} `))
          else await expect(more).toHaveCount(0)
          await expect(page.getByRole("heading").first()).toBeInViewport({ ratio: 1 })
          expect(await unreadable(page)).toEqual([])
          if (!beamer && shown < pairs.length) {
            // The host reaches the missing words with the wheel.
            await rows.first().hover()
            await page.mouse.wheel(0, 10_000)
            await expect(rows.last()).toBeInViewport({ ratio: 1 })
            await expect(rows.last()).toBeVisible()
            await expect(more).toHaveCount(0)
          }
        })
      }
    })
  }
}

test.describe("richtig ist ohne Farbe erkennbar", () => {
  test.use({ viewport: { width: 1920, height: 1080 } })
  test.beforeEach(({ page }) => useAppFont(page))

  const colours = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => {
    const style = getComputedStyle(el)
    const probe = document.createElement("i")
    el.parentElement!.append(probe)
    const token = (name: string) => {
      probe.style.color = `var(${name})`
      return getComputedStyle(probe).color
    }
    const result = {
      background: style.backgroundColor, color: style.color, opacity: style.opacity, border: `${style.borderTopWidth} ${style.borderTopColor}`,
      ink: token("--ink"), surface: token("--surface"), right: token("--board-right"), rightText: token("--board-right-fg"),
    }
    probe.remove()
    return result
  })

  test("in den Balken", async ({ page }) => {
    await show(page, "SHOW_RESPONSES", { ...responses, type: "choice", ...REVEALS.choice }, true)
    const right = page.getByTestId("distribution-bar-1")
    await expect(right).toBeVisible()
    const bar = await colours(page, '[data-testid="distribution-bar-1"]')
    expect(bar.border).toMatch(/^0px/)
    expect(bar.opacity).toBe("1")
    const wrong = await colours(page, '[data-testid="distribution-bar-0"]')
    expect(wrong.border).toMatch(/^0px/)
    expect(wrong.opacity).toBe("0.34")
    const mark = await colours(page, ':has(> [data-testid="distribution-bar-1"]) .lucide-check')
    expect(mark).toMatchObject({ background: "rgba(0, 0, 0, 0)", color: mark.ink })
    // The mark stands beside the count, not on a line of its own.
    const label = right.locator("..").locator(":scope > span")
    const [count, check] = await Promise.all([label.getByText("114"), label.locator("svg.lucide-check")].map((part) => part.boundingBox()))
    expect(Math.abs(count!.y + count!.height / 2 - check!.y - check!.height / 2)).toBeLessThanOrEqual(2)
  })

  for (const type of ["type-answer", "sentence-builder"]) {
    test(`in der Liste bei ${type}`, async ({ page }) => {
      await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type] }, true)
      const row = "[data-ranking-row]:has(.lucide-check)"
      await expect(page.locator(row).first()).toBeVisible()
      const right = await colours(page, row)
      expect(right).toMatchObject({ background: right.right, color: right.rightText })
      const mark = await colours(page, `${row} .lucide-check`)
      expect(mark).toMatchObject({ background: "rgba(0, 0, 0, 0)", color: right.rightText })
    })
  }

  test("bei der Lösungszahl und über der Lösung", async ({ page }) => {
    for (const type of ["slider", "mathematik"]) {
      await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type] }, true)
      const heading = page.getByRole("heading").first()
      const solution = page.getByText(type === "slider" ? "26 Kantone" : "42", { exact: true })
      await expect(solution).toBeInViewport({ ratio: 1 })
      const size = (part: Locator) => part.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      // The solution is the largest text, what the class guessed stays small below it.
      expect(await size(solution), type).toBeGreaterThan(await size(heading) * 1.5)
      if (type === "slider") expect(await size(page.getByText(/^Schnitt der Schätzungen/))).toBeLessThan(await size(heading))
    }
    for (const type of ["fill-blank", "drop-pin"]) {
      await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type] }, true)
      await expect(page.locator(".lucide-check")).toBeVisible()
      const mark = await colours(page, ".lucide-check")
      expect(mark, type).toMatchObject({
        background: "rgba(0, 0, 0, 0)",
        color: type === "drop-pin" ? mark.ink : mark.rightText,
      })
    }
  })
})

async function checkMap(page: Page) {
  const map = page.getByTestId("drop-pin-reveal")
  const first = page.getByTestId("drop-pin-reveal-zone-0")
  await expect(page.getByTestId("drop-pin-reveal-zone-1")).toBeInViewport()
  const original = await first.evaluate(el => getComputedStyle(el).borderTopColor)
  await page.evaluate(() => document.documentElement.style.setProperty("--state-correct", "var(--color-primary)"))
  const themed = await first.evaluate(el => getComputedStyle(el).borderTopColor)
  expect(themed).not.toBe(original)
  await expect(first.locator("span")).toHaveCSS("background-color", themed)
  await expect(first.locator("span")).toHaveCSS("opacity", "0.2")
  await page.evaluate(() => document.documentElement.style.removeProperty("--state-correct"))
  const image = await map.locator("img").boundingBox()
  const zone = await first.boundingBox()
  if (!zone || !image) throw new Error("Missing target or image")
  // The 1:2 portrait fills the height of the 16:9 frame.
  const width = image.height / 2
  const left = image.x + (image.width - width) / 2
  expect(Math.abs(zone.x - left - width * 0.1)).toBeLessThanOrEqual(2)
  expect(Math.abs(zone.y - image.y - image.height * 0.2)).toBeLessThanOrEqual(2)
  expect(Math.abs(zone.width - width * 0.3)).toBeLessThanOrEqual(2)
  expect(Math.abs(zone.height - image.height * 0.4)).toBeLessThanOrEqual(2)
  const pin = page.getByTestId("drop-pin-reveal-pin")
  await expect(pin).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText("zone(s)")
  expect.soft(await map.textContent()).toContain("2 Trefferbereiche")
}

const phones = [[375, 667, 2], [390, 844, 3], [440, 956, 3]]
for (const [width, height, dpr] of [...phones, [820, 1180, 1], [1366, 768, 1], [1920, 1080, 1]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: dpr })

    if (width === 375) {
      for (const hotspotSpace of ["image", "frame"]) {
        test(`drop-pin preview recovers from a broken ${hotspotSpace}-space image`, async ({ page }) => {
          const question = { type: "drop-pin", hotspotSpace }
          const image = page.locator("[data-pin-space] img")
          await show(page, "preview", { ...question, media: { type: "image", url: "data:image/png;base64,AA==" } })
          await expect(image).toHaveCSS("display", "none")
          await show(page, "preview", { ...question, media: { type: "image", url: dropPin.imageUrl } })
          await expect(image).toBeVisible()
          await expect(image).toHaveJSProperty("naturalWidth", 200)
        })
      }
    }

    if (width >= 1366) {
      test("a missing stage map replaces the solution hint and recovers with a valid image", async ({ page }) => {
        const question = { ...responses, question: "Wo ist A oder B?", type: "drop-pin" }
        await show(page, "SHOW_RESPONSES", {
          ...question, dropPin: { ...dropPin, imageUrl: "/missing-map.png" },
        }, true)
        const reveal = page.getByTestId("drop-pin-reveal")
        await expect(reveal.getByRole("alert")).toHaveText(de.dropPin.imageFailed)
        await expect(reveal).not.toContainText(de.dropPin.correctLocation)
        await expect(reveal.locator("svg, img:visible")).toHaveCount(0)
        await expect(reveal.getByTestId("drop-pin-reveal-zone-0")).toHaveCount(0)

        await show(page, "SHOW_RESPONSES", { ...question, dropPin }, true)
        await expect(reveal.getByText(de.dropPin.correctLocation, { exact: false })).toBeVisible()
        await expect(reveal.getByTestId("drop-pin-reveal-zone-0")).toBeVisible()
        await expect(reveal.getByRole("alert")).toHaveCount(0)
      })
    }

    test("presenter reveals zones, word pairs and confidence", async ({ page }) => {
      const beamer = width >= 1366 || width === 375
      await show(page, "SHOW_RESPONSES", { ...responses, question: "Wo ist A oder B?", type: "drop-pin", dropPin }, beamer)
      await checkMap(page)
      await shot(page, "zones")

      await show(page, "SHOW_RESPONSES", {
        ...responses, question: "Welche Wortarten sind das?", type: "wortarten",
        correctAnswer: "Artikel, Nomen, Verb, Adverb",
        correctTokenPos: [
          { token: "Der", pos: "Artikel" }, { token: "Hund", pos: "Nomen" },
          { token: "bellt", pos: "Verb" }, { token: "heute", pos: "Adverb" },
        ],
      }, beamer)
      const word = page.getByText("Hund", { exact: true })
      await expect(word).toBeInViewport()
      const pos = word.locator("..").getByText("Nomen")
      await expect(pos).toBeInViewport()
      if (width >= 1366) {
        for (const item of [word, pos]) {
          expect(await item.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28)
        }
      }
      await shot(page, "words")

      await show(page, "SHOW_RESPONSES", { ...responses, type: "confidence", question: de.confidence.prompt, responses: { 0: 3, 1: 1 } }, beamer)
      await expect(page.getByText(de.confidence.low, { exact: true })).toBeInViewport()
      await expect(page.getByTestId("responses-view").getByText("0", { exact: true })).toHaveCSS("opacity", "1")
      await shot(page, "confidence")
    })

    if (width === 1366) {
      const longPairs = [
        "Donaudampfschifffahrtsgesellschaft", "Rindfleischetikettierungsüberwachungsaufgaben",
        "Verkehrsinfrastrukturfinanzierung", "Geschwindigkeitsbegrenzungsschild",
        "Kraftfahrzeughaftpflichtversicherung", "Wohngebäudeversicherungspolice",
        "Wasseraufbereitungsanlagenüberwachung", "Lebensmittelunverträglichkeitsprüfung",
        "Elektrizitätsversorgungsunternehmen", "Telekommunikationsdienstleistungen",
        "Kindertagesstättenverwaltung", "Schulbibliotheksbenutzungsordnung",
        "Binnenschifffahrtsverkehrsregelung", "Photovoltaikanlagenbetreiber",
        "Stromnetzanschlussbedingungen", "Rettungshubschrauberlandeplatz",
        "Krankenhausfinanzierungsgesetz", "Straßenverkehrszulassungsordnung",
        "Lebensmittelkennzeichnungsverordnung", "Wasserschutzgebietsverordnung",
      ].map(token => ({ token, pos: "Substantiv" }))
      const shortPairs = [
        { token: "Der", pos: "Artikel" },
        { token: "kleine", pos: "Adjektiv" },
        { token: "braune", pos: "Adjektiv" },
        { token: "Hund", pos: "Nomen" },
        { token: "läuft", pos: "Verb" },
        { token: "heute", pos: "Adverb" },
        { token: "sehr", pos: "Adverb" },
        { token: "schnell", pos: "Adjektiv" },
        { token: "über", pos: "Präposition" },
        { token: "die", pos: "Artikel" },
        { token: "weite", pos: "Adjektiv" },
        { token: "grüne", pos: "Adjektiv" },
        { token: "Wiese", pos: "Nomen" },
        { token: "und", pos: "Konjunktion" },
        { token: "bellt", pos: "Verb" },
        { token: "laut", pos: "Adverb" },
        { token: "vor", pos: "Präposition" },
        { token: "dem", pos: "Artikel" },
        { token: "alten", pos: "Adjektiv" },
        { token: "Tor", pos: "Nomen" },
      ]
      const mediumPairs = [
        "Verkehrsteilnehmer", "Fussgängerstreifen", "Lastwagenchauffeur",
        "Geschwindigkeitslimite", "Verkehrskontrolle", "Blinkersignal", "Spurwechsel",
      ].map(token => ({ token, pos: "Substantiv" }))
      const mixedPairs = [...shortPairs, ...shortPairs.slice(0, 19), { token: "Geschwindigkeitsbegrenzung", pos: "Nomen" }]

      for (const { pairs, name, minFont, columns, grid, lang = "de" } of [
        { pairs: longPairs.slice(0, 7), name: "7 long", minFont: 24, columns: 2, grid: true },
        { pairs: longPairs.slice(0, 16), name: "16 long", minFont: 24, columns: 2, grid: true },
        { pairs: longPairs, name: "20 long", minFont: 20, columns: 2, grid: true },
        { pairs: longPairs.slice(0, 19).map(({ token }) => ({ token, pos: "Nomen" })), name: "19 translated", minFont: 20, columns: 2, grid: true, lang: "es" },
        { pairs: shortPairs.slice(0, 13), name: "13 short", minFont: 36, columns: 3 },
        { pairs: mediumPairs, name: "7 medium", minFont: 36, columns: 2 },
        { pairs: shortPairs, name: "20 short", minFont: 30, columns: 3 },
        { pairs: mixedPairs, name: "40 mixed", minFont: 30, columns: 3 },
      ]) {
        for (const beamer of [true, false]) {
          test(`wortarten fits ${name} pairs on ${beamer ? "beamer" : "host"}`, async ({ page }) => {
            const question = grid
              ? "Welche Wortarten gehören zu diesen langen zusammengesetzten Wörtern?"
              : "Welche Wortarten gehören zu diesem langen Satz?"
            await show(page, "SHOW_RESPONSES", {
              ...responses, question, type: "wortarten", correctTokenPos: pairs,
            }, beamer, lang)
            const heading = page.getByRole("heading", { name: question })
            const title = page.getByText((lang === "es" ? es : de).reveal.correctAnswer, { exact: true })
            const header = title.locator("..")
            const card = header.locator("..")
            await expect(title).toBeVisible()
            await page.evaluate(() => document.fonts.ready)
            await expect(heading).toBeInViewport({ ratio: 1 })
            await expect(card).toBeInViewport({ ratio: 1 })
            if (!beamer) {
              const toolbar = (await page.getByTestId("presenter-toolbar").boundingBox())!
              expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height)
            }

            const layout = card.locator("[data-stage-pairs]")
            await expect(layout).toHaveCSS("display", grid ? "grid" : "flex")
            const rendered = await layout.locator(":scope > div").evaluateAll(items => items.map(item => {
              const { y } = item.getBoundingClientRect()
              const [word, , pos] = Array.from(item.children)
              const font = Math.min(parseFloat(getComputedStyle(word).fontSize), parseFloat(getComputedStyle(pos).fontSize))
              return { y, font, token: word.textContent, pos: pos.textContent }
            }))
            const expected = lang === "es" ? pairs.map(({ token }) => ({ token, pos: "Sustantivo" })) : pairs
            expect(rendered.map(({ token, pos }) => ({ token, pos }))).toEqual(expected)
            expect(Math.min(...rendered.map(({ font }) => font))).toBeGreaterThanOrEqual(minFont)
            const rows = new Map<number, number>()
            for (const { y } of rendered) rows.set(y, (rows.get(y) ?? 0) + 1)
            const widestRow = Math.max(...rows.values())
            if (grid) expect(widestRow).toBe(columns)
            else expect(widestRow).toBeGreaterThanOrEqual(columns)
            expect(await card.evaluate(el => el.scrollHeight === el.clientHeight && el.scrollWidth === el.clientWidth)).toBe(true)
          })
        }
      }
    }
  })
}
