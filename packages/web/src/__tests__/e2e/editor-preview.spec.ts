// «Ansehen» in the real app without a server: the projector and the phone in their frames,
// answers on the phone, and the way back to the open question.
// Set EP_SHOTS_DIR to keep screenshots.
import { join } from "node:path"
import { expect, test, type FrameLocator, type Page } from "@playwright/test"
import { EVENTS, QUESTION_TYPES } from "../../../../common/src/constants"
import common from "../../locales/de/common.json" with { type: "json" }
import game from "../../locales/de/game.json" with { type: "json" }
import quizz from "../../locales/de/quizz.json" with { type: "json" }
import { DESIGN_VIEW } from "./fixtures/ansichten"
import { buildApp, open, SIZES } from "./fixtures/app"

// oxlint-disable-next-line typescript/no-explicit-any
type Question = Record<string, any>
const { preview, canvas } = quizz
const { result } = game.phone
const RETRY = common.offlinePage.action

const choice = (question: string): Question =>
  ({ type: "choice", question, answers: ["Zürich", "Bern", "", ""], solutions: [1], cooldown: 5, time: 5 })
const four = ["Eins?", "Zwei?", "Drei?", "Vier?"].map(choice)

/** What build_select_answer_data (rust/server/src/socket/lifecycle/payloads.rs) sends of a question. */
const selectOf = (q: Question) => ({
  question: q.question, bonus: q.bonus, practice: q.practice, answers: q.answers, media: q.media, time: q.time, totalPlayer: 1,
  type: q.type, min: q.min, max: q.max, step: q.step, unit: q.unit,
  shuffledChunks: q.type === "sentence-builder" ? q.chunks?.toReversed() : undefined,
  shuffledItems: q.type === "sequencing" ? q.items?.map(({ id, label }: Question) => ({ id: `v2:${id}`, label })).toReversed() : undefined,
  sentence: q.sentence, tokens: q.tokens, posSet: q.posSet, disabledTokens: q.disabledTokens, segments: q.segments,
  slotOptions: q.slots?.map(({ options }: Question) => options),
  matchItems: q.leftItems?.map(({ label, options }: Question) => ({ label, options })),
  hotspotSpace: q.hotspotSpace,
})

/** Like check_answer_response (rust/server/src/http/solo.rs) for the types these tests answer. */
const verdictOf = ({ question: q, answerId, answerText }: Question) => {
  const correct = q.type === "sequencing" ? answerText === JSON.stringify(q.correctOrder.map((id: string) => `v2:${id}`))
    // By place, also where the right option is empty.
    : q.type === "fill-blank" ? answerText === JSON.stringify(q.slots.map(({ correctIndex }: Question) => correctIndex))
    : Boolean(q.solutions?.includes(answerId))
  const correctAnswer = q.solutions?.map((index: number) => q.answers[index]).join(", ")
  return { correct, points: correct ? 1000 : 0, ...(!correct && correctAnswer && { correctAnswer }) }
}

interface Editor {
  stage: FrameLocator
  phone: FrameLocator
  /** Bodies of the checked answers. */
  checks: Question[]
  /** Addresses of all requests, those of the frames included. */
  requests: string[]
  errors: string[]
  /** How the server hands out the next questions. */
  server: { held?: Promise<void>; status?: number }
}

async function openEditor(
  page: Page, questions: Question[], { viewport = SIZES.presenter, held }: { viewport?: { width: number; height: number }; held?: Promise<void> } = {},
): Promise<Editor> {
  const checks: Question[] = []
  const requests: string[] = []
  const errors: string[] = []
  const server: Editor["server"] = {}
  page.on("request", (request) => requests.push(request.url()))
  page.on("pageerror", (error) => errors.push(String(error)))
  page.on("console", (message) => {
    // Without a server there is no theme either.
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text())
  })
  await open(page, {
    id: "", name: "", audience: "presenter", path: "/manager/quizz/quiz-1", content: [], settle: 0,
    shows: "#quizz-subject-input", beforeOpen: DESIGN_VIEW.beforeOpen,
    act: async (page, { receive }) => {
      await page.route("**/api/quizz-preview", async (route) => {
        const { held, status = 200 } = server
        await held
        await route.fulfill({ status, json: { select: selectOf(route.request().postDataJSON().question) } }).catch(() => {})
      })
      await page.route("**/api/quizz-preview/check-answer", async (route) => {
        checks.push(route.request().postDataJSON())
        const verdict = verdictOf(checks.at(-1)!)
        await held
        // The editor may have moved on and dropped the request.
        await route.fulfill({ json: verdict }).catch(() => {})
      })
      await receive(EVENTS.MANAGER.CONFIG, { quizz: [], results: [], submissions: [], klassenEnabled: true })
      await receive(EVENTS.QUIZZ.DATA, { id: "quiz-1", subject: "Geografie", questions })
    },
  }, "", viewport)
  return {
    stage: page.frameLocator(`iframe[title="${preview.stage}"]`),
    phone: page.frameLocator(`iframe[title="${preview.phone}"]`),
    checks, requests, errors, server,
  }
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const questionField = (page: Page) => page.getByRole("textbox", { name: canvas.questionText, exact: true })
const tile = (phone: FrameLocator, index: number) => phone.getByTestId(`solo-choice-tile-${index}`)
const frames = (page: Page) => page.frames().filter((frame) => /\/(?:display|party)\/editor$/.test(frame.url()))
const shoot = async (page: Page, name: string) => {
  if (!process.env.EP_SHOTS_DIR) return
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(process.env.EP_SHOTS_DIR, `${name}.png`) })
}

test.beforeAll(async () => {
  test.setTimeout(300_000)
  await buildApp()
})
test.beforeEach(() => test.setTimeout(90_000))

test("look_and_back_is_two_clicks", async ({ page }) => {
  const { stage, phone, checks, requests, errors } = await openEditor(page, four)
  await button(page, "Frage 4").click()
  await questionField(page).fill("Wie heisst die Bundesstadt?")

  await button(page, preview.open).click()
  await expect(stage.getByTestId("question-text")).toHaveText("Wie heisst die Bundesstadt?")
  await expect(phone.getByTestId("question-text")).toHaveText("Wie heisst die Bundesstadt?")
  // Empty answers fall away as in the game.
  await expect(phone.getByRole("button")).toHaveCount(2)
  await expect(stage.getByText("Frage 4 von 4")).toBeVisible()
  await expect(phone.getByText("Frage 4 von 4")).toBeVisible()
  await expect(stage.getByRole("timer")).toHaveCount(1)
  await expect(phone.getByRole("timer")).toHaveCount(1)
  await shoot(page, "ansehen-1366x768")
  const board = stage.locator(".stage-board")
  await expect.soft(board.locator(".stage-board-field").first().getByTestId("question-text")).toBeVisible()
  await expect.soft(board.locator(".stage-board-below").getByTestId("answer-btn-1")).toHaveText("Bern", { useInnerText: true })
  await expect.soft(stage.getByTestId("time-bar-track")).toHaveCSS("width", "1366px")
  await tile(phone, 1).click()
  await expect(phone.getByTestId("solo-note")).toHaveText(result.right, { useInnerText: true })
  await expect(phone.getByRole("timer")).toHaveCount(0)
  await shoot(page, "richtig-1366x768")

  await button(page, preview.back).click()
  await expect(questionField(page)).toBeFocused()
  await expect(questionField(page)).toHaveValue("Wie heisst die Bundesstadt?")
  await expect(button(page, "Frage 4")).toHaveAttribute("aria-current", "true")
  await expect(page.locator("iframe")).toHaveCount(0)
  expect(checks).toHaveLength(1)
  const sent = await page.evaluate(() => (window as unknown as { game: { sent: [string][] } }).game.sent.map(([event]) => event))
  expect(sent).toContain(EVENTS.QUIZZ.GET)
  expect(sent).not.toContain(EVENTS.QUIZZ.UPDATE)
  expect(requests.filter((url) => /solo-score|\/api\/quizz\//.test(url))).toEqual([])
  expect(errors).toEqual([])
})

test("sequence_on_question_four", async ({ page }) => {
  const labels = ["Morgen", "Mittag", "Abend"]
  const { phone, checks } = await openEditor(page, [...four.slice(0, 3), {
    type: "sequencing", question: "Was kommt zuerst?", items: labels.map((label) => ({ id: label, label })), correctOrder: labels, cooldown: 5, time: 5,
  }])
  await button(page, "Frage 4").click()
  await button(page, preview.open).click()
  for (const run of [1, 2]) {
    for (const label of labels) await phone.getByRole("button", { name: label }).click()
    await phone.getByTestId("solo-sequencing-submit").click()
    await expect(phone.getByTestId("solo-note")).toHaveText(result.right, { useInnerText: true })
    expect(checks).toHaveLength(run)
    if (run === 2) break
    await button(page, preview.again).click()
    await expect(phone.getByTestId("solo-note")).toHaveCount(0)
    await expect(phone.locator('[aria-pressed="true"]')).toHaveCount(0)
  }
})

test("nothing_happens_by_itself", async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  const { phone, checks, requests } = await openEditor(page, four, { held })
  await button(page, preview.open).click()
  await expect(tile(phone, 1)).toBeEnabled()
  // What makes the socket of a page reconnect on its own.
  expect(frames(page)).toHaveLength(2)
  for (const frame of frames(page)) {
    await frame.evaluate(() => {
      window.dispatchEvent(new Event("online"))
      window.dispatchEvent(new PageTransitionEvent("pageshow"))
      document.dispatchEvent(new Event("visibilitychange"))
    })
  }
  // The time to answer is five seconds.
  await page.waitForTimeout(8000)
  expect(checks).toEqual([])
  await expect(tile(phone, 1)).toBeEnabled()
  for (const frame of frames(page)) {
    expect(await frame.evaluate(() => {
      const { connected, sent } = (window as unknown as { game: { connected: () => boolean; sent: unknown[] } }).game
      return [connected(), sent]
    })).toEqual([false, []])
  }
  expect(requests.filter((url) => url.includes("socket.io"))).toEqual([])

  await tile(phone, 1).click()
  await expect(tile(phone, 1)).toBeDisabled()
  await expect.poll(() => checks.length).toBe(1)
  await button(page, canvas.next).click()
  await expect(phone.getByTestId("question-text")).toHaveText("Zwei?")
  release()
  await page.waitForTimeout(500)
  await expect(phone.getByTestId("solo-note")).toHaveCount(0)
  await expect(tile(phone, 1)).toBeEnabled()
})

test("unfinished_question_can_be_previewed: without a solution", async ({ page }) => {
  const { phone, errors } = await openEditor(page, [{ ...four[0], solutions: [] }])
  await button(page, preview.open).click()
  await tile(phone, 0).click()
  await expect(phone.getByText(preview.noSolution)).toBeVisible()
  await expect(phone.getByText(result.wrong, { exact: true })).toHaveCount(0)
  await shoot(page, "ohne-loesung")
  expect(errors).toEqual([])
})

test("missing_solution_is_never_right: a gap whose right option is empty", async ({ page }) => {
  const { phone, checks } = await openEditor(page, [{
    type: "fill-blank", question: "Was fehlt?", segments: ["Die Bundesstadt heisst", "."], slots: [{ options: ["Basel", ""], correctIndex: 1 }], cooldown: 5, time: 5,
  }])
  await button(page, preview.open).click()
  // The tiles are mixed, so find the empty one by what it does not say.
  const empty = phone.getByTestId(/^solo-slot-option-0-/).filter({ hasNotText: "Basel" })
  await expect(empty).toHaveCount(1)
  await empty.click()
  // The step takes no second tap at once.
  await page.waitForTimeout(400)
  await phone.getByTestId("solo-slot-submit").click()
  await expect(phone.getByText(preview.noSolution)).toBeVisible()
  await expect(phone.getByTestId("solo-note")).toHaveCount(0)
  expect(checks).toEqual([])
})

test("old_question_goes: a slow or failing server never leaves the last question on show", async ({ page }) => {
  const { stage, phone, checks, server } = await openEditor(page, four)
  await button(page, preview.open).click()
  await expect(tile(phone, 1)).toBeEnabled()
  let release = () => {}
  server.held = new Promise<void>((resolve) => { release = resolve })
  await button(page, canvas.next).click()
  for (const title of [preview.stage, preview.phone]) {
    await expect(page.locator(`iframe[title="${title}"]`).locator("..")).toHaveAttribute("inert")
  }
  await expect(phone.getByTestId("question-text")).toHaveCount(0)
  await expect(stage.getByTestId("question-text")).toHaveCount(0)
  release()
  await expect(phone.getByTestId("question-text")).toHaveText("Zwei?")
  await expect(stage.getByTestId("question-text")).toHaveText("Zwei?")
  await expect(tile(phone, 1)).toBeEnabled()

  server.held = undefined
  server.status = 503
  await button(page, canvas.next).click()
  await expect(page.getByRole("alert")).toHaveText(quizz.editor.loadError)
  await expect(phone.getByTestId("question-text")).toHaveCount(0)
  await shoot(page, "fehler-503")
  server.status = 200
  await button(page, RETRY).click()
  await expect(phone.getByTestId("question-text")).toHaveText("Drei?")
  await expect(page.getByRole("alert")).toHaveCount(0)
  await tile(phone, 1).click()
  await expect(phone.getByTestId("solo-note")).toHaveText(result.right, { useInnerText: true })
  expect(checks).toHaveLength(1)
})

test("a quick server never lets a screen go empty between two questions", async ({ page }) => {
  const { stage, phone } = await openEditor(page, four)
  await button(page, preview.open).click()
  await expect(tile(phone, 1)).toBeEnabled()
  await expect(stage.getByTestId("question-text")).toHaveText("Eins?")
  for (const frame of frames(page)) {
    await frame.evaluate(() => {
      const seen = { empty: 0 }
      Object.assign(window, { seen })
      const look = () => {
        if (!document.querySelector('[data-testid="question-text"]')) seen.empty += 1
        requestAnimationFrame(look)
      }
      look()
    })
  }
  for (const text of ["Zwei?", "Drei?", "Vier?"]) {
    await button(page, canvas.next).click()
    await expect(phone.getByTestId("question-text")).toHaveText(text)
    await expect(stage.getByTestId("question-text")).toHaveText(text)
  }
  for (const frame of frames(page)) {
    expect(await frame.evaluate(() => (window as unknown as { seen: { empty: number } }).seen.empty)).toBe(0)
  }
})

test("unfinished_question_can_be_previewed: all types without content", async ({ page }) => {
  // As the editor starts a question of the type (buildTypePatch).
  const empty: Record<string, Question> = {
    "slider": { min: 0, max: 100, step: 1, unit: "" },
    "type-answer": { acceptedAnswers: [], matchMode: "normalized" },
    "sentence-builder": { chunks: ["", ""] },
    "sequencing": { items: [], correctOrder: [] },
    "mathematik": { tolerance: 0.1, decimals: 2 },
    "wortarten": { sentence: "", tokens: [], posSet: ["Nomen", "Verb"] },
    "fill-blank": { segments: ["", ""], slots: [{ options: ["", ""], correctIndex: 0 }] },
    "matching": { leftItems: [{ label: "", options: ["", ""], correctIndex: 0 }] },
    "drop-pin": { hotspotSpace: "image" },
    "confidence": {},
  }
  expect(QUESTION_TYPES).toHaveLength(17)
  const { stage, phone, errors } = await openEditor(page, QUESTION_TYPES.map((type) => (
    { type, question: "", cooldown: 5, time: 5, ...(empty[type] ?? { answers: ["", ""], solutions: [] }) }
  )))
  await button(page, preview.open).click()
  for (const [index, type] of QUESTION_TYPES.entries()) {
    if (index) await button(page, canvas.next).click()
    const counter = `Frage ${index + 1} von 17`
    await expect(phone.getByText(counter), type).toBeVisible()
    await expect(phone.locator("[data-phone-board]"), type).toBeVisible()
    await expect(stage.getByText(counter), type).toBeVisible()
    expect(errors, type).toEqual([])
  }
  await expect(button(page, canvas.next)).toBeDisabled()
})

test("goes back with Escape from inside the phone, and has no arrows with one question", async ({ page }) => {
  const { phone } = await openEditor(page, [four[0]!])
  await button(page, preview.open).click()
  await expect(button(page, preview.back)).toBeFocused()
  await expect(button(page, canvas.next)).toHaveCount(0)
  await expect(button(page, canvas.previous)).toHaveCount(0)
  await tile(phone, 0).click()
  await page.keyboard.press("Escape")
  await expect(questionField(page)).toBeFocused()
})

for (const viewport of [
  { width: 1920, height: 1080 }, SIZES.presenter, { width: 1024, height: 768 },
  { width: 960, height: 540 }, { width: 820, height: 1180 }, SIZES.player,
]) {
  const size = `${viewport.width}x${viewport.height}`
  test(`both screens fit at ${size}`, async ({ page }) => {
    const { stage, phone } = await openEditor(page, four, { viewport })
    await button(page, preview.open).click()
    await expect(stage.getByTestId("question-text")).toBeVisible()
    await expect(tile(phone, 1)).toBeVisible()
    await shoot(page, `masse-${size}`)
    const box = async (title: string) => (await page.locator(`iframe[title="${title}"]`).boundingBox())!
    const [projector, handset] = [await box(preview.stage), await box(preview.phone)]
    expect(handset.width).toBeCloseTo(390 * 0.62, 0)
    expect(handset.height).toBeCloseTo(844 * 0.62, 0)
    expect(projector.width).toBeLessThanOrEqual(900.5)
    expect(projector.width / projector.height).toBeCloseTo(1366 / 768, 1)
    expect(projector.x).toBeGreaterThanOrEqual(0)
    expect(projector.x + projector.width).toBeLessThanOrEqual(viewport.width)
    if (viewport.width < 768) {
      expect(handset.y + handset.height).toBeLessThanOrEqual(projector.y)
    } else {
      expect(projector.x + projector.width).toBeLessThanOrEqual(handset.x)
      expect(handset.x + handset.width).toBeLessThanOrEqual(viewport.width)
    }
    if (viewport.width >= 1366) {
      expect(projector.width).toBeGreaterThan(850)
      await expect(page.locator(`iframe[title="${preview.phone}"]`)).toBeInViewport({ ratio: 0.99 })
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    // The frames keep the size of the real screens.
    expect(await frames(page).find((frame) => frame.url().includes("/display/"))!.evaluate(() => [innerWidth, innerHeight])).toEqual([1366, 768])
    expect(await frames(page).find((frame) => frame.url().includes("/party/"))!.evaluate(() => [innerWidth, innerHeight])).toEqual([390, 844])
    for (const control of await page.getByRole("region", { name: preview.open }).getByRole("button").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  })
}

test("the frames show nothing on their own and take nothing from the address", async ({ page }) => {
  await openEditor(page, four)
  for (const path of ["/party/editor", "/display/editor"]) {
    await page.goto(`https://contrast.invalid${path}?payload=${encodeURIComponent(JSON.stringify({ question: "Fremd?" }))}#Fremd`)
    await expect(page.locator("#main")).toBeAttached()
    await page.waitForTimeout(500)
    expect((await page.locator("#main").innerText()).trim()).toBe("")
  }
})
