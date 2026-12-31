// Raz and Zoo look into the boards of a phone, large and cropped. Every text stands and breaks to the
// pixel as it does without them, both eyes are always whole, and none covers a word, a button or a
// picture. The real app without a server. Set PHONE_SHOTS_DIR to keep pictures.
import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { EVENTS } from "../../../../common/src/constants"
import { DEFAULT_THEME } from "../../../../common/src/types/theme"
import type { Ansicht } from "./fixtures/ansichten"
import { buildApp, open } from "./fixtures/app"

// 375 × 553 is the small iPhone while Safari shows its bars.
const portrait = [[375, 553], [360, 640], [375, 667], [390, 844], [440, 956]] as const
const landscape = [844, 390] as const
const laptop = [1366, 768] as const
const languages = ["de", "fr", "zh"] as const
type Language = typeof languages[number]

const board: Ansicht = {
  id: "figures", name: "Figures", audience: "player", shows: "[data-phone-board]", content: [], settle: 0,
}
const gameId = "game-1"

const receive = (page: Page, event: string, ...args: unknown[]) => page.evaluate(([name, list]) => {
  (window as unknown as { game: { receive: (event: string, ...args: unknown[]) => void } }).game.receive(name, ...list)
}, [event, args] as const)

interface Box { left: number, top: number, right: number, bottom: number }
interface Layout {
  texts: { text: string, lines: string[] }[]
  /** What nothing may lie on: letters without the air around them, buttons, links and pictures. */
  content: (Box & { name: string })[]
  figure?: { place: string | null, box: Box, eyes: (Box & { free: boolean })[] }
  /** Where the two fields meet. */
  edge: number
}

/** Reads the page once it has its new size and three readings in a row are equal: letters are fitted and observers have run. */
const readLayout = (page: Page): Promise<Layout> => page.evaluate(async (size) => {
  const round = (value: number) => Math.round(value * 100) / 100
  const boxOf = (element: Element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect()
    return { left, top, right, bottom }
  }
  const read = (): Layout => {
    const texts: Layout["texts"] = []
    const content: Layout["content"] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (walker.nextNode()) {
      const node = walker.currentNode
      const element = node.parentElement!
      const text = node.textContent!.trim()
      if (!text || element.closest(".sr-only, script, style") || getComputedStyle(element).visibility !== "visible") continue
      range.selectNodeContents(node)
      const lines = [...range.getClientRects()].filter(({ width }) => width > 0)
      if (!lines.length) continue
      texts.push({ text, lines: lines.map(({ x, y, width, height }) => [x, y, width, height].map(round).join(" ")) })
      content.push(...lines.map(({ left, top, right, height }) =>
        ({ name: text, left, right, top: top + height * 0.18, bottom: top + height * 0.95 })))
    }
    for (const element of document.querySelectorAll("[data-phone-board] :is(a, button, input, img, [data-field])")) {
      if (getComputedStyle(element).visibility === "visible") content.push({ name: element.tagName, ...boxOf(element) })
    }
    const figure = document.querySelector<SVGElement>('[data-testid="phone-figure"]')
    // Along the rim of an eye nothing lies on it, not even the other figure.
    const eyeOf = (circle: Element) => {
      const { a, b, e: x, f: y } = (circle as SVGCircleElement).getScreenCTM()!
      const r = 34 * Math.hypot(a, b)
      figure!.style.pointerEvents = "auto"
      const free = Array.from({ length: 24 }, (_, i) => i * Math.PI / 12).every((angle) =>
        circle.parentElement!.contains(document.elementFromPoint(x + r * Math.cos(angle), y + r * Math.sin(angle))))
      figure!.style.pointerEvents = ""
      return { ...boxOf(circle), free }
    }
    // Only the hands may lie on the row of the solution.
    if (figure?.getAttribute("data-place") !== "hands") {
      for (const row of document.querySelectorAll(".phone-board-below .phone-strip")) content.push({ name: "row of the solution", ...boxOf(row) })
    }
    return {
      texts, content, edge: document.querySelector(".phone-board-above")!.getBoundingClientRect().bottom,
      ...(figure && { figure: { place: figure.getAttribute("data-place"), box: boxOf(figure), eyes: [...figure.querySelectorAll('circle[r="35"]')].map(eyeOf) } }),
    }
  }
  let last = ""
  let equal = 0
  for (let i = 0; i < 200; i += 1) {
    await new Promise(done => { requestAnimationFrame(() => setTimeout(done, 20)) })
    // A new character, such as the thin space of French numbers, can still wait for its part of the font.
    if (window.innerWidth !== size.width || window.innerHeight !== size.height || document.fonts.status === "loading") continue
    const layout = read()
    const now = JSON.stringify(layout)
    equal = now === last ? equal + 1 : 0
    if (equal === 2) return layout
    last = now
  }
  throw new Error("The page does not come to rest")
}, page.viewportSize()!)

/** What looks different with the figure and without it, although it is not the figure. And an edge that nobody sees: there the body ends in the air. */
async function covered(page: Page, { content, figure: shape, edge }: Layout): Promise<string[]> {
  const figure = page.getByTestId("phone-figure")
  // A button elsewhere can still be fading back from the last tap.
  const reach = (await figure.boundingBox())!
  // Resizing can rasterize a map differently outside the figure's bounds.
  const near = content.map(({ name, left, top, right, bottom }) => ({
    name,
    left: Math.max(left, Math.floor(reach.x)),
    top: Math.max(top, Math.floor(reach.y)),
    right: Math.min(right, Math.ceil(reach.x + reach.width)),
    bottom: Math.min(bottom, Math.ceil(reach.y + reach.height)),
  })).filter(({ left, top, right, bottom }) => right > left && bottom > top)
  const shoot = async () => (await page.screenshot({ animations: "disabled" })).toString("base64")
  const shown = await shoot()
  await figure.evaluate((element) => { (element as unknown as HTMLElement).style.visibility = "hidden" })
  const hidden = await shoot()
  await figure.evaluate((element) => { (element as unknown as HTMLElement).style.visibility = "" })
  const line = shape?.place === "edge" || shape?.place === "hands" ? [(shape.box.left + shape.box.right) / 2, edge].map(Math.round) : null
  return page.evaluate(async ([shots, boxes, line]) => {
    const [a, b] = await Promise.all(shots.map(async (shot) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), (char) => char.charCodeAt(0))]))
      const canvas = Object.assign(document.createElement("canvas"), { width: picture.width, height: picture.height })
      const context = canvas.getContext("2d")!
      context.drawImage(picture, 0, 0)
      return context.getImageData(0, 0, picture.width, picture.height)
    }))
    const colour = (y: number) => String(b.data.slice((y * b.width + line![0]) * 4, (y * b.width + line![0]) * 4 + 3))
    const seen = !line || [-4, -3, -2, -1, 0, 1, 2, 3, 4].some(step => colour(line[1] + step) !== colour(line[1] - 5))
    return [...seen ? [] : ["no edge"], ...boxes.filter(({ left, top, right, bottom }) => {
      for (let y = Math.max(0, Math.ceil(top)); y < Math.min(a.height, Math.floor(bottom)); y += 1) {
        for (let x = Math.max(0, Math.ceil(left)); x < Math.min(a.width, Math.floor(right)); x += 1) {
          const at = (y * a.width + x) * 4
          if ([0, 1, 2].some((channel) => a.data[at + channel] !== b.data[at + channel])) return true
        }
      }
      return false
    }).map(({ name }) => name)]
  }, [[shown, hidden], near, line] as const)
}

/** The design as the server sends it. */
async function setFigures(page: Page, on: boolean) {
  await receive(page, EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, characterMode: on ? "full" : "off" })
  if (!on) await expect(page.getByTestId("phone-figure")).toHaveCount(0)
}

interface Check {
  /** From this height on it stands there on every upright phone. Otherwise only where it has room. */
  sure?: number
  /** Where it stands then: on the lower end, behind an edge, with its hands on one, from above, from the side, beside a number. */
  place?: "floor" | "middle" | "edge" | "hands" | "top" | "side" | "beside"
  /** This board never has one. */
  none?: boolean
}

async function check(page: Page, name: string, language: Language, { sure = Infinity, place, none }: Check = {}) {
  const sizes = [...portrait, landscape, laptop]
  const shown: (Layout & { covered: string[] })[] = []
  const shots = process.env.PHONE_SHOTS_DIR
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    const layout = await readLayout(page)
    if (shots) await page.screenshot({ path: join(shots, `${name}-${language}-${width}x${height}.png`) })
    shown.push({ ...layout, covered: layout.figure ? await covered(page, layout) : [] })
  }
  await setFigures(page, false)
  for (const [index, [width, height]] of sizes.entries()) {
    const at = `${name}, ${language}, ${width}×${height}`
    await page.setViewportSize({ width, height })
    const { texts, figure, covered: lost } = shown[index]
    expect.soft(texts.length, at).toBeGreaterThan(0)
    expect.soft(texts, at).toEqual((await readLayout(page)).texts)
    if (none || height < 480) expect.soft(figure, `${at}: no figure`).toBeUndefined()
    else if (height > width && height >= sure) {
      expect.soft(figure, `${at}: figure`).toBeDefined()
      if (place) expect.soft(figure?.place, `${at}: place`).toBe(place)
    }
    if (!figure) continue
    expect.soft(lost, `${at}: covered`).toEqual([])
    expect.soft(figure.eyes.length, `${at}: eyes`).toBeGreaterThanOrEqual(2)
    for (const eye of figure.eyes) {
      expect.soft(eye.left, `${at}: eye`).toBeGreaterThanOrEqual(Math.max(0, figure.box.left))
      expect.soft(eye.right, `${at}: eye`).toBeLessThanOrEqual(Math.min(width, figure.box.right))
      expect.soft(eye.top, `${at}: eye`).toBeGreaterThanOrEqual(Math.max(0, figure.box.top))
      expect.soft(eye.bottom, `${at}: eye`).toBeLessThanOrEqual(Math.min(height, figure.box.bottom))
      expect.soft(eye.free, `${at}: nothing on the eye`).toBe(true)
    }
  }
  await setFigures(page, true)
}

const result = (data: object) => ({
  name: "SHOW_RESULT",
  data: { correct: false, message: "game:wrong", points: 0, myPoints: 2140, rank: 6, aheadOfMe: null, playerCount: 24, ...data },
})
const right = { correct: true, message: "game:right", points: 977, myPoints: 4635, rank: 1 }
const lake = "Vierwaldstätterseeschifffahrtsgesellschaft, gegründet im Winter 1870 in Luzern am Schwanenplatz"
const results: [name: string, data: object, options?: Check][] = [
  ["right", right, { sure: 640, place: "floor" }],
  ["partial", { partial: true, points: 420, rank: 3, aheadOfMe: "Elif" }, { sure: 640, place: "floor" }],
  ["wrong", { correctAnswer: "Bern" }, { sure: 640, place: "hands" }],
  ["missed", { message: "game:reveal.noAnswer", correctAnswer: "Bern", rank: 9, myPoints: 1630 }, { sure: 640, place: "hands" }],
  ["wrong-long", { correctAnswer: lake }],
  ["wrong-picture", { dropPin: { imageUrl: "/media/karte.svg", hotspotSpace: "image", hotspots: [{ x: 0.3, y: 0.4, w: 0.2, h: 0.2 }] } }],
  ["wrong-order", { items: ["Genf", "Bern", "Luzern", "Chur"].map((label, id) => ({ id: String(id), label })), correctOrder: ["0", "1", "2", "3"] }],
  ["right-without-points", { ...right, points: 0, practice: true }],
  ["right-without-rank", { ...right, points: 0, myPoints: 0, rank: 0 }],
]

// The other kinds of question, with the solution in rows, sentences and maps.
const others: typeof results = [
  ["multiple", { correctAnswer: "Reuss, Tessin" }, { sure: 640, place: "hands" }],
  ["pairs", { partial: true, points: 420, rank: 3, correctMatchPairs: [["Uri", "Altdorf"], ["Waadt", "Lausanne"], ["Jura", "Delsberg"], ["Thurgau", "Frauenfeld"]] }],
  ["gaps", { partial: true, points: 420, rank: 3, correctOptions: ["Bern", "Basel"] }, { sure: 640, place: "floor" }],
  ["words", { partial: true, points: 420, rank: 3, correctTokenPos: [{ token: "Katze", pos: "Nomen" }, { token: "rennt", pos: "Verb" }] }, { sure: 640, place: "floor" }],
  ["sentence", { correctChunks: ["Das", "ist", "eine", "Katze."] }, { sure: 640, place: "side" }],
  ["slider", { ...right, points: 907, correctAnswer: "4634 m" }, { sure: 640, place: "floor" }],
  ["right-long", { ...right, points: 1210, myPoints: 1_234_567, streak: 4, streakBonus: true, correctAnswer: lake }],
  ["poll", { poll: true, message: "game:pollThanks", responses: [11, 7, 4, 2] }, { none: true }],
  ["cloud", { poll: true, message: "game:wordCloud.thanks", textResponses: { Ferien: 4, Glace: 3, Badi: 2 } }, { none: true }],
]

const recap = (correct: number, achievements: string[] = []) => ({ myRecap: { correct, wrong: 12 - correct, achievements } })
const trophies = ["speedy_gonzales", "streak_5", "first_correct", "climber", "lucky_guess"]
const finished = (data: object) => ({
  name: "FINISHED",
  data: {
    subject: "Orte", playerCount: 24, quizId: "orte", studyAllowed: true, endScreen: "full",
    top: ["Lena", "Samuel", "Elif", "Amadou"].map((username, index) => ({ id: String(index), username, points: 9840 - index * 400 })),
    ...data,
  },
})
const finishes: [name: string, data: object, options?: Check][] = [
  ["finish-1", { rank: 1, recap: recap(11, trophies) }, { sure: 640, place: "beside" }],
  ["finish-2", { rank: 2, recap: recap(10) }, { sure: 640, place: "side" }],
  ["finish-3", { rank: 3, recap: recap(9) }, { sure: 640, place: "side" }],
  ["finish-upper", { rank: 9, recap: recap(8, trophies.slice(0, 2)) }, { sure: 640, place: "top" }],
  ["finish-lower", { rank: 17, recap: recap(5) }, { sure: 640, place: "side" }],
  ["finish-lower-10", { rank: 17, playerCount: 30, recap: recap(10) }],
  ["finish-few", { rank: 23, recap: recap(1) }, { sure: 640, place: "top" }],
]

test.beforeAll(async () => {
  test.setTimeout(180_000)
  await buildApp()
})
test.use({ contextOptions: { reducedMotion: "reduce" } })

for (const language of languages) {
  const de = language === "de"

  test(`no text moves on the results in ${language}`, async ({ page }) => {
    test.setTimeout(180_000)
    const first = result(right)
    await open(page, { ...board, status: "SHOW_RESULT", data: first.data }, "", undefined, language)
    for (const [name, data, options] of results) {
      await receive(page, EVENTS.GAME.STATUS, result(data))
      await check(page, name, language, { ...options, sure: de ? options?.sure : undefined })
    }

    // Two items below the place, which arrive after the result.
    const withItems: typeof results = [
      ["right-items", right, { sure: 640, place: "floor" }],
      ["wrong-items", { correctAnswer: "Bern" }, { sure: 640, place: "hands" }],
      // The tile of the trophy is the picture of this board.
      ["right-trophy-items", { ...right, achievements: ["streak_3"] }, { none: true }],
    ]
    for (const [index, [name, data, options]] of withItems.entries()) {
      await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 3 + index, total: 6 })
      await receive(page, EVENTS.GAME.STATUS, result(data))
      for (const [itemId, newCount] of [["skip", 2], ["push-down", 1]]) {
        await receive(page, EVENTS.PLAYER.ITEM_GRANTED, { gameId, itemId, newCount })
      }
      await expect(page.locator("[data-phone-board]").getByRole("status")).toBeVisible()
      await check(page, name, language, { ...options, sure: de ? options?.sure : undefined })
    }
  })

  test(`no text moves on the results of other questions in ${language}`, async ({ page }) => {
    test.setTimeout(180_000)
    await open(page, { ...board, status: "SHOW_RESULT", data: result(right).data }, "", undefined, language)
    for (const [name, data, options] of others) {
      await receive(page, EVENTS.GAME.STATUS, result(data))
      await check(page, name, language, { ...options, sure: de ? options?.sure : undefined })
    }
  })

  test(`no text moves at the end in ${language}`, async ({ page }) => {
    test.setTimeout(180_000)
    await open(page, { ...board, status: "FINISHED", data: finished(finishes[0][1]).data }, "", undefined, language)
    for (const [name, data, options] of finishes) {
      await receive(page, EVENTS.GAME.STATUS, finished(data))
      await check(page, name, language, { ...options, sure: de ? options?.sure : undefined })
    }
    for (const count of [1, 5]) {
      await receive(page, EVENTS.GAME.STATUS, finished({ rank: 1, recap: recap(11, trophies.slice(0, count)) }))
      await page.locator("#finish-trophies").click()
      await check(page, `finish-trophies-${count}`, language, { sure: de ? 640 : undefined })
      await page.goBack()
    }
  })

  test(`no text moves in the collection in ${language}`, async ({ page }) => {
    test.setTimeout(120_000)
    const ids = [...trophies, "streak_3", "streak_10", "sharpshooter", "underdog", "speed_demon"]
    for (const count of [5, 10]) {
      await open(page, {
        ...board, path: "/trophies",
        beforeOpen: async (page) => {
          await page.addInitScript((counts) => localStorage.setItem("rahoot_achievements", counts),
            JSON.stringify(Object.fromEntries(ids.slice(0, count).map(id => [id, 3]))))
        },
      }, "", undefined, language)
      await check(page, `collection-${count}`, language, { sure: count < 10 ? 640 : undefined })
    }
  })

  test(`no text moves when playing alone in ${language}`, async ({ page }) => {
    test.setTimeout(240_000)
    const cities = { type: "choice", answers: ["Zürich", "Bern", "Genf", "Basel"], time: 60, cooldown: 0 }
    const short = "Wie heisst die Bundesstadt der Schweiz?"
    const runs: [name: string, question: object, reply: object, options?: Check][] = [
      ["solo-right", { question: short }, { correct: true, points: 850 }, { sure: 640, place: "edge" }],
      ["solo-wrong", { question: short }, { correct: false, points: 0, correctAnswer: "Bern" }, { sure: 640, place: "side" }],
      ["solo-long", { question: "Welche dieser Städte ist seit dem Mittelalter fast ohne Unterbruch der Sitz des Bundes und liegt in einer Schleife der Aare?" },
        { correct: false, points: 0, correctAnswer: "Bern" }],
      ["solo-picture", { question: short, media: { type: "image", url: "/media/karte.svg" } }, { correct: true, points: 850 }],
      ["solo-text", { question: short, type: "type-answer", answers: undefined }, { correct: false, points: 0, correctAnswer: lake }],
      ["solo-slider", { question: "Wie hoch ist die Dufourspitze?", type: "slider", answers: undefined, min: 0, max: 6000, step: 10, unit: "m" },
        { correct: true, points: 907, correctAnswer: "4634 m" }],
    ]
    await open(page, {
      ...board, path: "/quizz/orte/solo", shows: "input",
      beforeOpen: async (page) => {
        await page.addInitScript(({ questions, replies }) => {
          const load = window.fetch
          window.fetch = async (input, init) => {
            const { pathname } = new URL(input instanceof Request ? input.url : input, location.href)
            const reply = pathname.endsWith("/solo") ? { subject: "Orte", questions, studyAllowed: true }
              : pathname.endsWith("/check-answer") ? replies[JSON.parse(init!.body as string).questionIndex]
              : pathname.endsWith("/solo-score") ? { studyAllowed: true, leaderboard: [{ playerName: "Lena", score: 2607, answeredAt: "2026-12-30", isOwnResult: true }] }
              : undefined
            return reply ? new Response(JSON.stringify(reply), { headers: { "Content-Type": "application/json" } }) : load(input, init)
          }
        }, { questions: runs.map(([, question]) => ({ ...cities, ...question })), replies: runs.map(([, , reply]) => reply) })
      },
    }, "", undefined, language)
    await page.getByRole("textbox").fill("Lena")
    await page.getByRole("textbox").press("Enter")

    for (const [name, question, , options] of runs) {
      const type = (question as { type?: string }).type
      // From the last check. Answering a text or a slider needs an upright window.
      await page.setViewportSize({ width: 390, height: 844 })
      if (type === "type-answer") {
        await page.getByTestId("solo-type-answer-input").fill("Zug")
        await page.getByTestId("solo-type-answer-submit").click()
      } else if (type === "slider") {
        await page.getByTestId("solo-slider-input").press("ArrowRight")
        await page.getByTestId("solo-slider-submit").click()
      } else {
        await page.getByTestId("solo-choice-tile-1").click()
      }
      await expect(page.getByTestId("solo-note")).toBeVisible()
      await check(page, name, language, { ...options, sure: de ? options?.sure : undefined })
      await page.locator("[data-phone-bar] button").last().click()
    }
    await expect(page.getByTestId("solo-finished")).toBeVisible()
    await check(page, "solo-finish", language, { sure: de ? 640 : undefined })
  })

  test(`no text moves while waiting and on notices in ${language}`, async ({ page }) => {
    test.setTimeout(180_000)
    const now = Date.now()
    await open(page, {
      ...board, status: "SELECT_ANSWER",
      data: {
        type: "choice", question: "Wie heisst die Bundesstadt der Schweiz?", answers: ["Zürich", "Bern", "Genf", "Basel"], time: 60, totalPlayer: 24,
        serverNowMs: now, questionStartAtServerMs: now, answerDeadlineAtServerMs: now + 60_000,
      },
    }, "", undefined, language)
    await page.getByRole("button", { name: /Zürich/ }).click()
    const sent = await page.evaluate((event) => JSON.stringify((window as unknown as { game: { sent: unknown[][] } }).game.sent.find(([name]) => name === event)),
      EVENTS.PLAYER.SELECTED_ANSWER)
    await receive(page, EVENTS.PLAYER.ANSWER_ACK, { clientMessageId: /"clientMessageId":"([^"]+)"/.exec(sent)![1], accepted: true })
    await receive(page, EVENTS.GAME.PLAYER_ANSWER, 17)
    await receive(page, EVENTS.GAME.STATUS, { name: "WAIT", data: { text: "game:waitingForAnswers" } })
    await expect(page.getByTestId("answer-submitted")).toBeVisible()
    await check(page, "answered", language, { sure: 640 })
    await receive(page, EVENTS.GAME.STATUS, { name: "PAUSED", data: {} })
    await check(page, "pause", language, { sure: 640 })

    // The solution stands on its tile when the own answer is known.
    await receive(page, EVENTS.GAME.STATUS, result({ correctAnswer: "Bern", correctIndices: [1] }))
    await check(page, "wrong-tile", language, { sure: de ? 640 : undefined, place: "hands" })

    await open(page, { ...board, path: "/gibt-es-nicht" }, "", undefined, language)
    await check(page, "not-found", language, { sure: 640 })
  })
}

test("no text moves on the results with motion", async ({ page }) => {
  test.setTimeout(180_000)
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await open(page, { ...board, status: "PAUSED", data: {} })
  for (const [index, [name, data, options]] of results.slice(0, 4).entries()) {
    await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 3 + index, total: 9 })
    await receive(page, EVENTS.GAME.STATUS, result(data))
    await expect(page.getByTestId("phone-result-wait")).toBeAttached()
    await check(page, `${name}-motion`, "de", options)
  }
})

test("points that count up are measured once at the end, other new texts at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await open(page, { ...board, status: "PAUSED", data: {} })
  await expect(page.getByTestId("phone-figure")).toBeVisible()
  await receive(page, EVENTS.GAME.UPDATE_QUESTION, { current: 3, total: 6 })
  // The test plays the frames of the count, which take the time, and notes the points at each measurement of the board.
  await page.evaluate(() => {
    let start: number | undefined
    const frames: FrameRequestCallback[] = []
    const measured: string[] = []
    const walk = document.createTreeWalker.bind(document)
    document.createTreeWalker = (root, ...rest) => {
      if (root instanceof Element && root.matches(".phone-board-fields")) {
        measured.push(root.querySelector('[data-testid="phone-result-points"] > span')?.firstChild?.textContent ?? "")
      }
      return walk(root, ...rest)
    }
    const next = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (frame) => {
      if (!frame.length) return next(frame)
      start ??= performance.now()
      return -frames.push(frame)
    }
    Object.assign(window, { measured, play: (ms: number) => frames.splice(0).forEach((frame) => frame(start! + ms)) })
  })
  const measured = () => page.evaluate(() => (window as unknown as { measured: string[] }).measured)
  const play = (ms: number) => page.evaluate((ms) => (window as unknown as { play: (ms: number) => void }).play(ms), ms)
  const points = page.getByTestId("phone-result-points").locator("> span")
  const shown = () => points.evaluate((element) => element.firstChild!.textContent!)

  await receive(page, EVENTS.GAME.STATUS, result(right))
  await expect.poll(shown).toBe("+0")
  await readLayout(page)
  const before = (await measured()).length
  for (const ms of [60, 180, 300]) {
    const last = await shown()
    await play(ms)
    await expect.poll(shown).not.toBe(last)
    await readLayout(page)
  }
  expect((await measured()).slice(before)).toEqual([])

  const count = await shown()
  await receive(page, EVENTS.PLAYER.ITEM_GRANTED, { gameId, itemId: "skip", newCount: 2 })
  await expect.poll(async () => (await measured()).at(-1)).toBe(count)
  await readLayout(page)
  const joker = (await measured()).length

  await play(700)
  await expect.poll(shown).toBe("+977")
  const layout = await readLayout(page)
  expect((await measured()).slice(joker)).toEqual(["+977"])
  expect(await covered(page, layout)).toEqual([])
})

test("the figure comes in once when the game ends, and no text moves with it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await open(page, { ...board, status: "FINISHED", data: finished({ rank: 9, recap: recap(8, trophies) }).data })
  const figure = page.getByTestId("phone-figure")
  await expect(figure).toBeVisible()
  const play = (time: number) => figure.evaluate((svg, time) => svg.getAnimations().map((animation) => {
    animation.pause()
    animation.currentTime = time
    return animation.effect!.getComputedTiming().iterations
  }), time)
  expect(await play(0)).toEqual([1])
  const layout = await readLayout(page)
  for (const time of [40, 120]) {
    await play(time)
    expect(await covered(page, layout)).toEqual([])
  }
  await setFigures(page, false)
  expect((await readLayout(page)).texts).toEqual(layout.texts)
  await setFigures(page, true)

  // Back from the ranking it stands still.
  await page.locator("#finish-ranking").click()
  await expect(figure).toHaveCount(0)
  await page.goBack()
  await expect(figure).toBeVisible()
  expect(await figure.evaluate((svg) => svg.getAnimations().length)).toBe(0)
})

for (const [name, theme] of [
  ["off", { characterMode: "off" }], ["reduced", { characterMode: "reduced" }], ["an own logo", { logo: "/media/schule.svg" }], ["an own name", { appTitle: "Schule West" }],
] as const) {
  test(`the boards of a game stay as they were with ${name}`, async ({ page }) => {
    await open(page, { ...board, status: "SHOW_RESULT", data: result(right).data })
    const figure = page.getByTestId("phone-figure")
    await expect(figure).toBeVisible()
    await receive(page, EVENTS.MANAGER.THEME, { ...DEFAULT_THEME, ...theme })
    await expect(figure).toHaveCount(0)
    for (const status of [result({ correctAnswer: "Bern" }), finished(finishes[0][1]), finished(finishes[3][1])]) {
      await receive(page, EVENTS.GAME.STATUS, status)
      await readLayout(page)
      await expect(figure).toHaveCount(0)
    }
    // Reduced keeps the still picture where nothing happens.
    await receive(page, EVENTS.GAME.STATUS, { name: "PAUSED", data: {} })
    await readLayout(page)
    await expect(figure).toHaveCount(name === "reduced" ? 1 : 0)
  })
}
