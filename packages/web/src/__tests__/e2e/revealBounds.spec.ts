// Browser checks without a server. Set STAGE_SHOTS_DIR to keep the CSS-pixel screenshots.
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
            import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
            import Result from "@razzoozle/web/features/game/components/states/Result"
            import Responses from "@razzoozle/web/features/game/components/states/Responses"
            import RoundRecap from "@razzoozle/web/features/game/components/states/RoundRecap"
            import Answers from "@razzoozle/web/features/game/components/states/Answers"
            import { PhoneSoloFinish } from "@razzoozle/web/features/game/phone/solo/PhoneSoloFinish"
            import SubmitPage from "@razzoozle/web/features/submission/SubmitPage/SubmitPage"
            import QuestionPreview from "@razzoozle/web/features/quizz/components/QuestionPreview"
            import { useDisplayTypeScale } from "@razzoozle/web/features/game/hooks/useDisplayTypeScale"
            import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
            import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
            import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
            import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
            import i18n from "@razzoozle/web/i18n"

            function Kiosk({ children }) {
              useDisplayTypeScale()
              return h("div", { className: "display-kiosk cream-field relative h-dvh w-dvw overflow-hidden" },
                h("div", { className: "display-stage h-full w-full" }, children))
            }

            const root = createRoot(document.getElementById("root"))
            useManagerStore.setState({ gameId: "game-1", inviteCode: "123456", players: [] })
            usePlayerStore.setState({ gameId: "game-1", player: { username: "Lena", points: 0 } })
            useQuestionStore.setState({ questionStates: { current: 1, total: 6 } })
            window.showReveal = async ({ status, data, beamer, lang, presenter }) => {
              await i18n.changeLanguage(lang)
              await i18n.loadNamespaces(["errors", "game", "quizz", "manager", "display"])
              if (status === "preview") return root.render(h(QuestionPreview, { question: data }))
              if (status === "submit") return root.render(h(SubmitPage))
              if (status === "solo") return root.render(h(PhoneSoloFinish, {
                leaderboard: [], playerName: "Lena", points: 100, onReplay: () => {},
                answers: [{ questionIndex: 0, correct: true, points: 100, achievements: [] }],
              }))
              const manager = status === "SHOW_RESPONSES" || presenter
              useAnswerStore.getState().setSubmittedChunks(data.submittedChunks)
              const view = { SHOW_RESPONSES: Responses, SHOW_ROUND_RECAP: RoundRecap, SELECT_ANSWER: Answers }[status] ?? Result
              const content = h(view, { data, audience: "player", controls: !beamer })
              const stage = h(GameWrapper, {
                key: status + data.type, statusName: status,
                manager, controls: !beamer, managerKioskFullBleed: beamer, onNext: () => {},
              }, content)
              root.render(beamer ? h(Kiosk, null, stage) : stage)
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
  for (const file of bundle.output) {
    if (file.type === "chunk") fixture.js += file.code
    else if (file.fileName.endsWith(".css")) fixture.css += String(file.source)
  }
})

test.beforeEach(async ({ page }) => {
  const url = "https://reveal.invalid/"
  await page.route("**/*", (route) => route.request().url() === url
    ? route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="de"><meta name="viewport" content="width=device-width"><body><div id="root"></div></body></html>' })
    : route.abort())
  await page.goto(url)
  await page.addStyleTag({ content: fixture.css })
  await page.addScriptTag({ type: "module", content: fixture.js })
  await page.waitForFunction(() => "showReveal" in window)
})

/** index.html sets the letters of the app, the fixture has none. */
const useAppFont = (page: Page) => page.evaluate(() => document.body.classList.add("font-display"))

async function show(page: Page, status: string, data: object, beamer = false, lang = "de", presenter = false) {
  await page.evaluate((options) =>
    (window as unknown as { showReveal: (_: unknown) => Promise<void> }).showReveal(options),
  { status, data, beamer, lang, presenter })
}

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const dir = process.env.STAGE_SHOTS_DIR
  if (dir) await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`), scale: "css", animations: "disabled" })
}

const responses = { answers: [], solutions: [], responses: {} }
const result = { correct: true, message: "game:correct", points: 100, myPoints: 100, rank: 2, aheadOfMe: "Anna", playerCount: 3 }
const dropPin = {
  imageUrl: "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="400"><rect width="200" height="400" opacity=".05"/><text x="32" y="122" font-size="40">A</text><text x="133" y="313" font-size="36">B</text></svg>',
  ),
  hotspotSpace: "image",
  hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, { x: 0.65, y: 0.7, w: 0.2, h: 0.1 }],
}

/** Colours as painted: the ground is the nearest fill below the element. */
const paint = (target: Locator) => target.evaluate((element) => {
  const { color, backgroundColor, borderTopColor, borderTopWidth } = getComputedStyle(element)
  const hex = (css: string) => `#${css.match(/[\d.]+/g)!.slice(0, 3).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`
  const clear = (css: string) => /, 0\)$/.test(css)
  let below: Element | null = element
  while (below && clear(getComputedStyle(below).backgroundColor)) below = below.parentElement
  const probe = document.body.appendChild(document.createElement("i"))
  const token = (name: string) => {
    probe.style.color = `var(${name})`
    return getComputedStyle(probe).color
  }
  const painted = {
    text: hex(color), ground: hex(getComputedStyle(below ?? document.documentElement).backgroundColor),
    fill: backgroundColor, clear: clear(backgroundColor),
    edge: borderTopColor, edgeClear: clear(borderTopColor), edgeWidth: parseFloat(borderTopWidth),
    ink: token("--ink"), answer1: token("--answer-1"), answer2: token("--answer-2"),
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

for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080], [3840, 2160], [390, 844]]) {
  test.describe(`${width}x${height} polish`, () => {
    test.use({ viewport: { width, height } })

    for (const lang of ["de", "fr"]) {
      test(`reveal screenshots in ${lang}`, async ({ page }) => {
        const player = width === 390
        const name = `pb2-${lang}`
        const strings = lang === "fr" ? fr : de
        const chunks = lang === "fr" ? ["Le petit chien", "aboie devant la maison."] : ["Der kleine Hund", "bellt vor dem Haus."]
        if (player) {
          await show(page, "SHOW_RESULT", { ...result, type: "sentence-builder", correctChunks: chunks }, false, lang)
          await expect(page.getByText(chunks[1], { exact: true })).toBeInViewport()
          const title = page.getByText(strings.sentenceBuilder.correctSentence, { exact: true })
          await expect(title.locator("../../..")).toHaveCSS("opacity", "1")
          await shot(page, `${name}-chips`)
          return
        }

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
        await expect(correctTile.getByText("B", { exact: true })).toBeVisible()
        await expect(correctTile.locator(".lucide-check")).toBeVisible()
        await expect(correctTile.locator("..")).toHaveCSS("opacity", "1")
        await expect(wrongTile.getByText("A", { exact: true })).toBeVisible()
        await expect(wrongTile.locator(".lucide-x")).toBeVisible()
        // The right tile keeps its colour inside a thick frame, the wrong one has neither.
        const [right, wrong] = [await paint(correctTile), await paint(wrongTile)]
        expect(right.fill).toBe(right.answer2)
        expect(right.edge).toBe(right.ink)
        expect(right.edgeWidth).toBeGreaterThanOrEqual(5)
        expect([wrong.clear, wrong.edgeClear]).toEqual([true, true])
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
          await expect(page.getByText(chunks[1], { exact: true })).toBeInViewport({ ratio: 1 })
          await shot(page, `${name}-${type}`)
        }
      })
    }
  })
}

const POSITIONS = ["Artikel", "Adjektiv", "Nomen", "Verb", "Adverb"]
const IDEAS = { "ist gesund": 6, "spart geld": 6, "keine abgase und kein lärm im quartier": 4, bewegung: 3, "man kommt schneller an als mit dem bus": 1 }
/** One reveal of each question type, filled as a class would. */
const REVEALS: Record<string, object> = {
  choice: { question: "Wie heisst die Bundesstadt der Schweiz?", answers: ["Zürich", "Bern", "Genf", "Basel"], solutions: [1], responses: { 0: 12, 1: 114, 2: 4, 3: 1 } },
  boolean: { question: "Die Schweiz hat vier offizielle Landessprachen.", answers: ["Wahr", "Falsch"], solutions: [0], responses: { 0: 21, 1: 3 } },
  "multiple-select": { question: "Welche Zahlen sind Primzahlen?", answers: ["2", "3", "4", "6"], solutions: [0, 1], responses: { 0: 20, 1: 18, 2: 2 } },
  poll: { question: "Welche Jahreszeit magst du am liebsten?", answers: ["Frühling", "Sommer", "Herbst", "Winter"], responses: { 0: 4, 1: 12, 2: 3, 3: 5 } },
  confidence: { question: "Wie sicher bist du beim Bruchrechnen?", answers: ["", "", ""], responses: { 0: 12, 1: 8, 2: 4 } },
  slider: { question: "Wie viele Kantone hat die Schweiz?", correct: 26, averageGuess: 22.4, unit: "Kantone" },
  mathematik: { question: "Was ist 6 mal 7?", correctAnswer: "42" },
  "type-answer": { question: "Wie heisst der höchste Berg der Schweiz?", acceptedAnswers: ["Dufourspitze", "Monte Rosa"], matchMode: "normalized", textResponses: { dufourspitze: 9, matterhorn: 5, eiger: 2, dom: 1, "monte rosa": 1 } },
  "sentence-builder": { question: "Bilde einen Satz aus den Wörtern.", correctChunks: ["Im Winter", "fahren wir", "mit dem Zug", "in die Berge"], textResponses: { "im winter fahren wir mit dem zug in die berge": 14, "fahren wir im winter mit dem zug in die berge": 7 } },
  wortarten: { question: "Bestimme die Wortarten im Satz.", correctTokenPos: ["Der", "kleine", "Hund", "bellt", "laut"].map((token, i) => ({ token, pos: POSITIONS[i] })) },
  sequencing: { question: "Bringe die Schritte beim Teekochen in die richtige Reihenfolge.", items: ["Wasser aufkochen", "Tee in die Tasse geben", "Wasser darüber giessen", "Fünf Minuten warten"].map((label, i) => ({ id: String(i), label })), correctOrder: ["0", "1", "2", "3"] },
  "fill-blank": { question: "Ergänze den Satz.", correctOptions: ["Graubünden", "Nordsee"] },
  matching: { question: "Ordne jedem Land seine Hauptstadt zu.", correctMatchPairs: [["Frankreich", "Paris"], ["Deutschland", "Berlin"], ["Italien", "Rom"], ["Österreich", "Wien"]] },
  "drop-pin": { question: "Markiere beide Seen auf der Karte.", dropPin },
  brainstorm: { question: "Nenne einen Vorteil von Velofahren.", textResponses: IDEAS },
  "word-cloud": { question: "Nenne ein Wort, das dir zum Sommer einfällt.", textResponses: { sonne: 6, glace: 4, badi: 3, ferien: 3, meer: 2, wärme: 1, wassermelone: 1, sonnencreme: 1, zelten: 1, velotour: 1, grillieren: 1, gewitter: 1 } },
  "micro-lesson": { question: "Wusstest du das?", answers: ["Der Aletschgletscher ist der grösste Gletscher der Alpen.", "Er ist rund zwanzig Kilometer lang und liegt im Wallis."] },
}

/** What the last row cannot read: small, cut off or covered texts. Sizes in px of a picture 1366 wide. */
const unreadable = (page: Page) => page.evaluate(() => {
  const texts: { text: string; owner: Element; boxes: DOMRect[] }[] = []
  const found: string[] = []
  const walker = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const owner = walker.currentNode.parentElement!
    const text = walker.currentNode.textContent!.trim()
    if (!text || !owner.checkVisibility() || owner.closest('[data-testid="presenter-toolbar"], .sr-only, button')) continue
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

for (const [width, height] of [[1366, 768], [1920, 1080]]) {
  for (const beamer of [false, true]) {
    test.describe(`reveal on the ${beamer ? "beamer" : "host"} at ${width}x${height}`, () => {
      test.use({ viewport: { width, height } })
      test.beforeEach(({ page }) => useAppFont(page))

      for (const [type, data] of Object.entries(REVEALS)) {
        test(`the last row reads the whole ${type} reveal`, async ({ page }) => {
          await show(page, "SHOW_RESPONSES", { ...responses, type, ...data }, beamer)
          await expect(page.getByRole("heading").first()).toBeInViewport({ ratio: 1 })
          await shot(page, `a014-${beamer ? "beamer" : "host"}-${type}`)
          expect(await unreadable(page)).toEqual([])
          expect(await page.getByTestId("responses-view").evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
        })
      }

      test("a whole class of different answers leaves the question and the solution on screen", async ({ page }) => {
        const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`Antwort Nummer ${i + 1} der Klasse`, 1]))
        const sentence = "Der Aletschgletscher ist der grösste Gletscher der Alpen und liegt im Wallis. "
        for (const [type, solution] of [["type-answer", "Dufourspitze"], ["sentence-builder", "in die Berge"], ["brainstorm"], ["word-cloud"], ["micro-lesson"]] as const) {
          await show(page, "SHOW_RESPONSES", { ...responses, type, ...REVEALS[type], textResponses: many, ...(type === "micro-lesson" && { answers: Array(6).fill(sentence.repeat(3)) }) }, beamer)
          await expect(page.getByText(type === "micro-lesson" ? /Aletschgletscher/ : "Antwort Nummer 1 der Klasse", { exact: type !== "micro-lesson" }).first(), type).toBeInViewport()
          await expect(page.getByRole("heading").first(), type).toBeInViewport({ ratio: 1 })
          if (solution) await expect(page.getByText(solution, { exact: true }), type).toBeInViewport({ ratio: 1 })
          expect((await page.getByRole("heading").first().boundingBox())!.y, type).toBeGreaterThanOrEqual(beamer ? 0 : 76)
          await shot(page, `a014-viele-${beamer ? "beamer" : "host"}-${type}`)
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

      test("Höhepunkte der Runde: ruhig, ein Symbol in der Farbe der Szene", async ({ page }) => {
        await show(page, "SHOW_ROUND_RECAP", { round: 1, roundRecap: [
          { key: "fastest_finger", winnerName: "Lena", value: 1500 }, { key: "rank_climber", winnerName: "Mia", value: 3 },
        ] }, beamer, "de", true)
        const recap = page.getByTestId("recap-sequence")
        await expect(recap.getByText("Lena", { exact: true })).toBeInViewport({ ratio: 1 })
        await expect(recap.locator("svg")).toHaveCount(1)
        const ink = await recap.locator("svg").evaluate((el) => {
          const probe = document.createElement("i")
          probe.style.color = "var(--scene-fg)"
          el.parentElement!.append(probe)
          const expected = getComputedStyle(probe).color
          probe.remove()
          return { colour: getComputedStyle(el).color, expected }
        })
        expect(ink.colour).toBe(ink.expected)
        await shot(page, `a014-${beamer ? "beamer" : "host"}-rueckblick`)
        expect(await unreadable(page)).toEqual([])
      })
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
    expect(bar.border).toBe(`2px ${bar.ink}`)
    expect(bar.opacity).toBe("1")
    const wrong = await colours(page, '[data-testid="distribution-bar-0"]')
    expect(wrong.border).toMatch(/^0px/)
    expect(wrong.opacity).toBe("0.34")
    const mark = await colours(page, ':has(> [data-testid="distribution-bar-1"]) .lucide-check')
    expect(mark).toMatchObject({ background: mark.ink, color: mark.surface })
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
      expect(mark).toMatchObject({ background: mark.ink, color: mark.surface })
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
      expect(mark, type).toMatchObject({ background: mark.ink, color: mark.surface })
    }
  })
})

async function checkMap(page: Page, player: boolean) {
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
  if (player) {
    const point = await pin.boundingBox()
    if (!point) throw new Error("Missing player pin")
    expect(Math.abs(point.x + point.width / 2 - left - width * 0.25)).toBeLessThanOrEqual(2)
    expect(Math.abs(point.y + point.height / 2 - image.y - image.height * 0.45)).toBeLessThanOrEqual(2)
  } else await expect(pin).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText("zone(s)")
  expect.soft(await map.textContent()).toContain("2 Trefferbereiche")
}

const phones = [[375, 667, 2], [390, 844, 3], [440, 956, 3]]
for (const [width, height, dpr] of [...phones, [820, 1180, 1], [1366, 768, 1], [1920, 1080, 1]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: dpr })

    if (width === 375) {
      test("a place that needs two lines stays centred", async ({ page }) => {
        await show(page, "SHOW_RESULT", { ...result, aheadOfMe: "Alexandra Magdalena" })
        const lines = await page.getByText("Alexandra Magdalena").evaluate((place) => {
          const range = document.createRange()
          range.selectNodeContents(place)
          const rows = new Map<number, { left: number; right: number }>()
          for (const { top, left, right } of range.getClientRects()) {
            const row = rows.get(Math.round(top))
            rows.set(Math.round(top), { left: Math.min(left, row?.left ?? left), right: Math.max(right, row?.right ?? right) })
          }
          return [...rows.values()].map(({ left, right }) => (left + right) / 2)
        })
        expect(lines).toHaveLength(2)
        for (const centre of lines) expect(Math.abs(centre - width / 2)).toBeLessThanOrEqual(4)
      })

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

    test("presenter reveals zones, word pairs and confidence", async ({ page }) => {
      const beamer = width >= 1366 || width === 375
      await show(page, "SHOW_RESPONSES", { ...responses, question: "Wo ist A oder B?", type: "drop-pin", dropPin }, beamer)
      await checkMap(page, false)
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

            const layout = header.locator("xpath=following-sibling::div")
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

    if (width > 820) return

    if (width < 820) {
      test("player sees rank and three rewards above the footer without scrolling", async ({ page }) => {
        const chunks = ["Der Hund", "spielt", "im tiefen", "Schnee."]
        await show(page, "SHOW_RESULT", {
          ...result, type: "sentence-builder", correctChunks: chunks, submittedChunks: chunks,
          achievements: ["first_correct", "speed_demon", "sharpshooter"],
        })
        await expect(page.getByText("Der Hund", { exact: true })).toHaveCount(1)
        await expect(page.getByText("Du bist auf dem 2. Platz, hinter Anna")).toBeInViewport({ ratio: 1 })
        const rewards = page.getByTestId("answer-result").getByRole("listitem")
        await expect(rewards).toHaveCount(3)
        const footer = (await page.getByTestId("player-footer").boundingBox())!
        for (const reward of await rewards.all()) {
          await expect(reward).toBeInViewport({ ratio: 1 })
          const box = (await reward.boundingBox())!
          expect(box.y + box.height).toBeLessThanOrEqual(footer.y)
        }
      })
    }

    test("player sees the pin and centered solution chips", async ({ page }) => {
      await show(page, "SHOW_RESULT", { ...result, type: "drop-pin", dropPin: { ...dropPin, playerPin: { x: 0.25, y: 0.45 } } })
      await checkMap(page, true)
      await expect(page.getByText("Du bist auf dem 2. Platz, hinter Anna")).toBeInViewport({ ratio: 1 })
      await shot(page, "pin")
      await show(page, "SHOW_RESULT", { ...result, type: "sentence-builder", correctChunks: ["Der", "Hund", "bellt."] })
      const chip = page.getByText("Hund", { exact: true })
      await expect(chip).toBeInViewport()
      await shot(page, "chips")
      const { offset, fill, expected } = await chip.evaluate(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const text = range.getBoundingClientRect()
        const box = el.getBoundingClientRect()
        const probe = document.createElement("div")
        probe.style.backgroundColor = "var(--state-correct)"
        el.append(probe)
        const expected = getComputedStyle(probe).backgroundColor
        probe.remove()
        return { offset: (text.top + text.bottom - box.top - box.bottom) / 2, fill: getComputedStyle(el).backgroundColor, expected }
      })
      expect.soft(Math.abs(offset)).toBeLessThanOrEqual(2)
      expect(fill).toBe(expected)
    })

    test("matching, empty leaderboard and missing name", async ({ page }) => {
      await show(page, "SELECT_ANSWER", {
        question: "Ordne die Hauptstädte zu.", type: "matching", time: 30, cooldown: 30,
        matchItems: ["Schweiz", "Frankreich"].map(label => ({ label, options: ["Bern", "Paris"] })),
      })
      await expect(page.getByText(de.matching.fillAllSlots)).toBeInViewport()
      await shot(page, "matching")
      await show(page, "solo", {})
      await expect(page.getByTestId("solo-finished-score")).toContainText("100")
      await expect(page.getByTestId("solo-finished-restart")).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole("button", { name: de.solo.soloLeaderboard })).toHaveCount(0)
      await shot(page, "empty")
      const lang = width === 390 ? "fr" : "de"
      await show(page, "submit", {}, false, lang)
      await page.getByRole("button", { name: lang === "fr" ? "Envoyer la question" : "Frage einreichen" }).click()
      await expect(page.getByRole("alert")).toBeInViewport()
      await shot(page, "name")
    })
  })
}

test.describe("360x640 phone", () => {
  test.use({ viewport: { width: 360, height: 640 } })

  test("marks each part of the answer with an icon, on one line and inside the screen", async ({ page }) => {
    const partial = { ...result, correct: false, partial: true, message: "game:wrong", points: 500 }
    const long = "Donaudampfschifffahrtsgesellschaftskapitänsmütze"
    for (const { name, chunks, solution, rows } of [
      { name: "blanks", chunks: ["Frankreich und Italien", "im Winterschlaf", "Eichhörnchen"], solution: { correctOptions: ["Frankreich und Italien", "im Sommer", "Eichhörnchen"] }, rows: 1 },
      { name: "sentence", chunks: ["Der kleine Hund", "bellt laut", "vor dem Haus."], solution: { correctChunks: ["Der kleine Hund", "vor dem Haus.", "bellt laut"] }, rows: 1 },
      { name: "order", chunks: ["b", "a"], solution: { correctOrder: ["a", "b"], items: [{ id: "a", label: "Der Samen keimt in der Erde" }, { id: "b", label: "Die Blume blüht" }] }, rows: 1 },
      { name: "long", chunks: [long, "kurz"], solution: { correctOptions: [long, "lang"] }, rows: 2 },
    ]) {
      await show(page, "SHOW_RESULT", { ...partial, type: name, ...solution, submittedChunks: chunks })
      const chips = page.locator("[data-testid=answer-result] span:has(> .sr-only)")
      await expect(chips).toHaveCount(chunks.length)
      for (const chip of await chips.all()) {
        await expect(chip.locator(".lucide-check, .lucide-x")).toBeVisible()
        const box = await chip.evaluate((el) => {
          const text = el.querySelector("span:not(.sr-only)")!
          return {
            left: el.getBoundingClientRect().left,
            right: el.getBoundingClientRect().right,
            clipped: text.scrollWidth > text.clientWidth + 1,
            lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)),
          }
        })
        expect(box.left, name).toBeGreaterThanOrEqual(0)
        expect(box.right, name).toBeLessThanOrEqual(360)
        expect(box.clipped, name).toBe(false)
        expect(box.lines, name).toBeLessThanOrEqual(rows)
      }
      await shot(page, `rga-${name}`)
    }
  })

  test("number field keeps room for the sign button", async ({ page }) => {
    await show(page, "SELECT_ANSWER", { question: "3 − 7 = ?", type: "mathematik", time: 30, cooldown: 30 })
    const field = page.getByTestId("mathematik-input")
    const sign = page.getByRole("button", { name: de.mathematik.toggleSign })
    const { width, height } = (await sign.boundingBox())!
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    await field.fill("4")
    await sign.click()
    await expect(field).toHaveValue("-4")
    await expect(field).toBeFocused()
    await shot(page, "rga-sign")
  })

  test("the next lesson slide starts at its top with the focus on it", async ({ page }) => {
    const slide = "Ein langer Satz über Tiere im Winter. ".repeat(30)
    await show(page, "SELECT_ANSWER", { question: "Winter", type: "micro-lesson", time: 60, cooldown: 60, answers: [`Eins. ${slide}`, `Zwei. ${slide}`] })
    await page.getByTestId("microlesson-slide-s1").evaluate((el) => el.scrollIntoView({ block: "end" }))
    const counter = page.getByText("Abschnitt", { exact: false }).first()
    await expect(counter).not.toBeInViewport()
    await page.getByTestId("microlesson-next").click()
    await expect(page.getByTestId("microlesson-slide-s2")).toBeFocused()
    await expect(page.getByText("Abschnitt 2 von 2")).toBeInViewport({ ratio: 1 })
    await shot(page, "rga-lesson")
  })
})
