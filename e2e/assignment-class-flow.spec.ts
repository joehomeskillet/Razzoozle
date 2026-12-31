import { execSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { expect, type Locator, type Page } from "@playwright/test"
import { UNSCORED_QUESTION_TYPES } from "../packages/common/src/constants"
import { assignmentRoutes } from "../packages/common/src/validators/assignment"
import { answer, questions, test, type Child } from "./helpers/assignment"
import { button } from "./helpers/editor"

test.use({ locale: "de-CH", timezoneId: "Europe/Zurich", trace: "off", screenshot: "off", video: "off" })
test.setTimeout(300_000)

const half = Math.floor(questions.length / 2)
const sizes = [[320, 568], [390, 844], [1366, 768]]
const next = (page: Page, index: number) =>
  button(page, index === questions.length - 1 ? "Auftrag abschliessen" : "Weiter")

async function capture(page: Page, screen: string, action: Locator) {
  await expect(action).toBeVisible({ timeout: 12_000 })
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await action.click({ trial: true })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(document.getAnimations()
        .filter((animation) => animation.playState === "running" && Number(animation.effect?.getComputedTiming().endTime) < 2000)
        .map((animation) => animation.finished.catch(() => {})))
    })
    await page.screenshot({ path: `/nvmetank1/build/razzoozle-xmas/out/r9e1/${screen}-${width}x${height}.png` })
    const issues = await page.evaluate(() => {
      const problems: string[] = []
      const controls = 'button, [role="button"], [role="option"], input, select, summary'
      if (document.documentElement.scrollWidth > innerWidth) problems.push("horizontal scroll")
      for (const el of document.querySelectorAll<HTMLElement>(controls + ", h1, h2, p")) {
        const { width, height, left, right } = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        // A heading can be for screen readers only on a low screen.
        if (width <= 1 || height <= 1 || style.visibility === "hidden" || el.closest(".sr-only")) continue
        const small = el.matches(controls) && (width < 44 || height < 44)
        const clipped = ["clip", "hidden"].includes(style.overflowY) && el.scrollHeight > el.clientHeight
        if (small || clipped || left < 0 || right > innerWidth || el.scrollWidth > el.clientWidth + 1) {
          problems.push(`${el.tagName} ${el.id || el.getAttribute("role") || ""} ${width}×${height} at ${left}`)
        }
      }
      return problems
    })
    expect.soft(issues, `${screen} at ${width}×${height}`).toEqual([])
    await expect.soft(action).toBeInViewport({ ratio: 1 })
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

async function enterPin(page: Page, child: Child, shots = false) {
  const name = page.getByRole("option").filter({ hasText: child.displayName })
  if (shots) await capture(page, "name", name)
  await name.click()
  await page.locator("#emoji-pin-1").click()
  const picker = page.getByRole("listbox", { name: "Emoji-Auswahl" })
  if (shots) await capture(page, "pin", picker.getByRole("option").first())
  for (const symbol of child.symbols) {
    await picker.getByText(symbol, { exact: true }).click()
  }
  // Only take pictures with empty PIN fields.
  if (shots) {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await button(page, "Anmelden").click({ trial: true })
      await expect(button(page, "Anmelden")).toBeInViewport({ ratio: 1 })
    }
  }
}

// Parse the raw wire responses with the strict schemas before the client can
// discard extra fields. Verdict.correct is allowed, question solutions are not.
async function signIn(page: Page, child: Child, mode: "open" | "capture" | "closed" = "open") {
  await enterPin(page, child, mode === "capture")
  const response = page.waitForResponse("**/api/assignment/*/login")
  await button(page, "Anmelden").click()
  const session = assignmentRoutes.login.response.parse(await (await response).json())
  if (mode !== "closed") expect(session.review).toBeNull()
  await expect(page.getByRole("heading", { name: `Hallo ${child.displayName}` })).toBeVisible()
  return session
}

async function start(page: Page, label: string) {
  const response = page.waitForResponse("**/api/assignment/*/attempt")
  await button(page, label).click()
  return assignmentRoutes.attempt.response.parse(await (await response).json())
}

const unscored = new Set<string>(UNSCORED_QUESTION_TYPES)

async function play(page: Page, from: number, to: number, mode: "first" | "capture" | "retry" = "first") {
  const retry = mode === "retry"
  for (let index = from; index < to; index++) {
    const q = questions[index]
    await test.step(`Question ${index + 1}: ${q.type}`, async () => {
      await expect(page.getByText(`Frage ${index + 1} von ${questions.length}`, { exact: true })).toBeVisible()
      await expect(page.getByTestId("question-text")).toContainText(q.question, { timeout: 12_000 })
      const captureChoice = index === 0 && mode === "capture"
      if (captureChoice) await capture(page, "question", page.getByTestId("solo-choice-tile-1"))
      const response = page.waitForResponse("**/api/assignment/*/answer")
      await answer(page, q, retry)
      const verdict = assignmentRoutes.answer.response.parse(await (await response).json())
      const correct = unscored.has(q.type) ? null : !(retry && index === 0)
      expect(verdict).toEqual({ questionIndex: index, correct, points: correct === null ? null : correct ? 1000 : 0, stored: false })
      await expect(next(page, index)).toBeVisible()
      await expect(page.getByTestId("solo-solution")).toHaveCount(0)
      if (captureChoice) {
        await expect(page.getByTestId("solo-note")).toContainText("Richtig")
        await capture(page, "verdict", next(page, index))
      }
      if (index < to - 1) await next(page, index).click()
    })
  }
}

/** The server gets the answer, only its reply is lost. The fields stay locked, because the first answer counts. */
async function playWithLostReply(page: Page, index: number) {
  const q = questions[index]
  await test.step(`Question ${index + 1}: ${q.type}, the reply is lost`, async () => {
    await expect(page.getByTestId("question-text")).toContainText(q.question, { timeout: 12_000 })
    await page.route("**/api/assignment/*/answer", async (route) => {
      expect((await route.fetch()).status()).toBe(200)
      await route.abort()
    }, { times: 1 })
    await answer(page, q, false)
    const again = button(page, "Nochmals senden")
    await expect(again).toBeVisible()
    // Nothing else on the board can be used.
    await expect(page.locator("[data-phone-board] :is(button, input):enabled")).toHaveCount(1)
    const response = page.waitForResponse("**/api/assignment/*/answer")
    await again.click()
    expect(assignmentRoutes.answer.response.parse(await (await response).json())).toMatchObject({ questionIndex: index, stored: true })
    await next(page, index).click()
  })
}

async function submit(page: Page, number: number) {
  const response = page.waitForResponse("**/api/assignment/*/submit")
  await next(page, questions.length - 1).click()
  const result = assignmentRoutes.submit.response.parse(await (await response).json())
  expect(result.review).toBeNull()
  const correct = number === 1 ? 12 : 11
  expect(result.outcome).toMatchObject({ number, correctCount: correct, score: correct * 1000, answeredCount: questions.length })
  await expect(page.getByRole("heading", { name: "Abgegeben" })).toBeVisible()
  const score = page.getByText("von 12 richtig", { exact: true })
  await expect(score).toBeVisible()
  await expect(score.locator("..").getByText(String(correct), { exact: true })).toBeVisible()
  await expect(page.getByText(`${number === 1 ? 100 : 92} %`, { exact: true })).toBeVisible()
  await expect(button(page, "Lösungen ansehen")).toHaveCount(0)
  return result.outcome
}

// Compare both stores to the anonymous state without printing any stored values.
const storage = (page: Page) => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))

async function logout(page: Page, before: string, screen: "overview" | "question" | "result") {
  const response = page.waitForResponse("**/api/assignment/*/logout")
  const action = screen === "result" ? "Fertig" : "Abmelden"
  await button(page, action).click()
  if (screen === "question") {
    await page.getByRole("alertdialog").getByRole("button", { name: action }).click()
  }
  expect((await response).status()).toBe(204)
  await expect(page.getByText(/Du bist abgemeldet/)).toBeVisible()
  expect(await storage(page) === before, "No name, token or answers in localStorage or sessionStorage").toBe(true)
}

async function freeModes(page: Page, quizId: string, title: string, locked: boolean) {
  for (const mode of ["solo", "practice", "study"]) {
    await test.step(`${mode} is ${locked ? "locked" : "available"} for a visitor`, async () => {
      const response = page.waitForResponse(`**/api/quizz/${quizId}/${mode === "study" ? "study" : "solo"}`)
      await page.goto(`/quizz/${quizId}/${mode}`)
      expect((await response).status()).toBe(locked ? 403 : 200)
      const message = page.getByText("Dieses Quiz ist gerade als Auftrag ausgeteilt.", { exact: true })
      if (locked) await expect(message).toBeVisible()
      else {
        await expect(page.getByText(title, { exact: true })).toBeVisible()
        await expect(message).toHaveCount(0)
      }
    })
  }
}

test("Class assignment from handout to deletion on a shared device", async ({ page: teacher, classroom }) => {
  const { classId, className, title, quizId, children: [a, b, c], childPage } = classroom
  const link = await test.step("Hand out the quiz with a deadline and two attempts", async () => {
    await teacher.goto("/manager/config/play")
    await teacher.getByRole("textbox", { name: "Quiz suchen" }).fill(title)
    await teacher.getByText(title, { exact: true }).click()
    await teacher.getByTestId("play-assignment-btn").click()
    const dialog = teacher.getByRole("dialog")
    await dialog.getByLabel("Klasse", { exact: true }).selectOption(String(classId))
    await dialog.getByLabel("Versuche je Person").selectOption("2")
    const response = teacher.waitForResponse("**/api/assignment")
    await button(teacher, "Auftrag erstellen").click()
    const summary = assignmentRoutes.create.response.parse(await (await response).json())
    expect(summary).toMatchObject({
      state: "open", maxAttempts: 2, showSolutions: true, rosterCount: 3, questionCount: questions.length,
    })
    expect(summary.deadline).toBeGreaterThan(Date.now())
    const url = new URL(`/quizz/${quizId}/assignment/${summary.id}`, teacher.url()).href
    await expect(dialog.getByText(url, { exact: true }).last()).toBeVisible()
    await button(teacher, "Fertig").click()
    return url
  })
  const visitor = await childPage()
  await freeModes(visitor, quizId, title, true)
  const attemptId = await test.step("A answers the first half and closes the browser context", async () => {
    const first = await childPage()
    await first.goto(link)
    await signIn(first, a, "capture")
    await capture(first, "overview", button(first, "Starten"))
    const attempt = await start(first, "Starten")
    await play(first, 0, half, "capture")
    await first.context().close()
    return attempt.attemptId
  })
  const bDevice = await childPage()
  await test.step("B has a separate session with no attempt yet", async () => {
    await bDevice.goto(link)
    await expect(bDevice.getByRole("option")).toHaveCount(3)
    const clean = await storage(bDevice)
    await signIn(bDevice, b)
    await expect(button(bDevice, "Starten")).toBeVisible()
    await logout(bDevice, clean, "overview")
  })
  const shared = await childPage()
  await shared.goto(link)
  await expect(shared.getByRole("option")).toHaveCount(3)
  const before = await storage(shared)
  await signIn(shared, a)
  await expect(shared.getByText(`Du bist bei Frage ${half + 1} von ${questions.length}.`)).toBeVisible()
  const resumed = await start(shared, "Weitermachen")
  expect(resumed.attemptId).toBe(attemptId)
  await expect(shared.getByText(questions[half].question, { exact: true })).toBeVisible()
  await test.step("Restart the isolated server while A is on the first unanswered question", async () => {
    const restart = process.env.E2E_RESTART_CMD
    if (restart) execSync(`rtk ${restart}`, { stdio: "ignore", timeout: 60_000 })
    else test.info().annotations.push({ type: "restart", description: "E2E_RESTART_CMD missing, restart omitted" })
  })
  await play(shared, half, half + 1)
  await logout(shared, before, "question")

  await test.step("B uses A's tab and saves exactly one answer", async () => {
    await button(shared, "Anmelden").click()
    const session = await signIn(shared, b)
    expect(session.open).toBeNull()
    expect(session.outcomes).toEqual([])
    await expect(shared.getByText(a.displayName, { exact: false })).toHaveCount(0)
    await expect(shared.getByText("Versuch 1 von 2")).toBeVisible()
    const attempt = await start(shared, "Starten")
    expect(attempt.answers).toEqual([])
    await play(shared, 0, 1)
    await logout(shared, before, "question")
  })

  const row = (name: string) => teacher.getByRole("button").filter({ hasText: name })
  await test.step("Five bad PINs lock C until the teacher unlocks the account", async () => {
    const personal = await childPage()
    await personal.goto(link)
    const wrong = c.symbols[0] === "🐱" ? "🐶" : "🐱"
    await enterPin(personal, { ...c, symbols: Array(4).fill(wrong) })
    for (let i = 1; i <= 5; i++) {
      const response = personal.waitForResponse("**/api/assignment/*/login")
      await button(personal, "Anmelden").click()
      const failed = await response
      if (i === 5) {
        // Keep exercising unlock and the rest of the assignment even if the notice is missing.
        expect.soft({
          status: failed.status(), retry: failed.headers()["retry-after"], body: await failed.json(),
        }).toEqual({ status: 429, retry: "60", body: { error: "locked", retryAfterSeconds: 60 } })
        await expect.soft(personal.getByRole("alert")).toContainText(/Warte \d+\sSekunden/)
      } else {
        expect(failed.status()).toBe(403)
        expect(await failed.json()).toEqual({ error: "invalid" })
      }
    }
    await teacher.goto("/manager/config/results")
    await button(teacher, "Aufträge").click()
    await row(title).click()
    await button(teacher, "Entsperren").click()
    await expect(button(teacher, "Entsperren")).toHaveCount(0)
    await personal.reload()
    await signIn(personal, c)
    await expect(button(personal, "Starten")).toBeVisible()
  })

  const final = await childPage()
  await final.goto(link)
  await expect(final.getByRole("option")).toHaveCount(3)
  const clean = await storage(final)
  const best = await test.step("A keeps the sequencing verdict after restart and submits twice", async () => {
    const session = await signIn(final, a)
    expect(session.open?.answers).toHaveLength(half + 1)
    const open = await start(final, "Weitermachen")
    expect(open.attemptId).toBe(attemptId)
    expect(open.answers).toContainEqual({ questionIndex: 1, correct: true, points: 1000 })
    await playWithLostReply(final, half + 1)
    await play(final, half + 2, questions.length)
    const first = await submit(final, 1)
    await capture(final, "result", button(final, "Nochmals versuchen"))
    const second = await start(final, "Nochmals versuchen")
    expect(second.answers).toHaveLength(0)
    await play(final, 0, questions.length, "retry")
    await submit(final, 2)
    await expect(button(final, "Nochmals versuchen")).toHaveCount(0)
    await logout(final, clean, "result")
    return first
  })

  await test.step("The report and downloaded CSV count A's better first attempt, B is still working", async () => {
    await button(teacher, "Aktualisieren").click()
    await expect(row(a.displayName)).toContainText("Versuche 2 / 2")
    await expect(row(a.displayName)).toContainText("100 %")
    await expect(row(b.displayName)).toContainText("Begonnen")
    await expect(row(c.displayName)).toContainText("Nicht begonnen")
    await row(a.displayName).click()
    await expect(teacher.getByRole("heading", { name: /^Versuch 1 · .*12 von 12 richtig · 100 %/ })).toBeVisible()
    await expect(teacher.getByRole("heading", { name: /^Versuch 2 · .*11 von 12 richtig · 92 %/ })).toBeVisible()
    const download = teacher.waitForEvent("download")
    await button(teacher, "CSV herunterladen").click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^auftrag-quiz-\w+-klasse-\w+-\d{4}-\d{2}-\d{2}\.csv$/)
    const csv = await readFile(await file.path(), "utf8")
    const [header, ...rows] = csv.split("\r\n")
    const columns = questions.map((_, i) => `"F${i + 1}"`)
    expect(header).toBe('\uFEFF"Klasse","Name","Zustand","Versuche","Punkte","Maximum","Prozent","Abgegeben am",' + columns.join(","))
    const submittedAt = new Date(best.submittedAt).toLocaleString("sv-SE", {
      timeZone: "Europe/Zurich", dateStyle: "short", timeStyle: "short",
    })
    const scores = questions.map((q) => unscored.has(q.type) ? '""' : '"1000"').join(",")
    const empty = ',""'.repeat(4 + questions.length)
    expect(rows.sort()).toEqual([
      `"${className}","${a.displayName}","Abgegeben","2","12000","12000","100","${submittedAt}",${scores}`,
      `"${className}","${b.displayName}","Begonnen","0"${empty}`,
      `"${className}","${c.displayName}","Nicht begonnen","0"${empty}`,
      "",
    ].sort())
  })

  const replacement = "Diese Frage kam erst nach dem Austeilen dazu."
  await test.step("B resumes on a separate device and still sees the original quiz after an edit", async () => {
    await classroom.editQuiz(replacement)
    await button(bDevice, "Anmelden").click()
    const session = await signIn(bDevice, b)
    expect(session.open?.answers).toHaveLength(1)
    const attempt = await start(bDevice, "Weitermachen")
    expect(attempt.questions.map((q) => q.question)).toEqual(questions.map((q) => q.question))
    await expect(bDevice.getByTestId("question-text")).toHaveText(questions[1].question)
    await bDevice.context().close()
  })

  await test.step("Closing counts B's single answer as a submission", async () => {
    await button(teacher, "Jetzt schliessen").click()
    const report = teacher.waitForResponse("**/api/assignment/*/results")
    await teacher.getByRole("alertdialog").getByRole("button", { name: "Schliessen" }).click()
    const { students } = assignmentRoutes.results.response.parse(await (await report).json())
    expect(students.find((student) => student.studentId === b.id)?.attempts).toMatchObject([
      { answeredCount: 1, endedByDeadline: true, score: 1000 },
    ])
    await expect(row(b.displayName)).toContainText("Abgegeben")
    await row(b.displayName).click()
    await expect(teacher.getByRole("heading", { name: /1 von 12 richtig .*zur Frist beendet/ })).toBeVisible()
    await expect(teacher.getByText("—", { exact: true })).toHaveCount(questions.length - 1)
  })

  await test.step("A can review the original solutions and the answers from the best attempt", async () => {
    await button(final, "Anmelden").click()
    await signIn(final, a, "closed")
    await button(final, "Lösungen ansehen").click()
    const review = final.getByTestId("assignment-review")
    await expect(review.getByRole("heading")).toHaveText(questions.map((q) => q.question))
    await expect(review).toContainText("Deine Antwort: Mars")
    await expect(review).toContainText("Richtig ist: Mars")
    const sequence = review.getByRole("listitem").nth(1)
    await expect(sequence.getByText("richtig", { exact: true })).toBeVisible()
    await expect(sequence).toContainText("Deine Antwort: Boil water, Pour hot water, Add tea bag")
    await capture(final, "solutions", button(final, "Zurück"))
  })
  await freeModes(visitor, quizId, title, false)
  await expect(visitor.getByText(replacement, { exact: true })).toBeVisible()

  await test.step("Deleting the assignment invalidates the handout link", async () => {
    await button(teacher, "Aufträge").last().click()
    await row(title).locator("..").getByRole("button", { name: "Weitere Optionen" }).click()
    await teacher.getByRole("menuitem", { name: "Löschen", exact: true }).click()
    const confirm = teacher.getByRole("alertdialog")
    await expect(confirm).toContainText(title)
    await confirm.getByRole("button", { name: "Löschen" }).click()
    await expect(row(title)).toHaveCount(0)
    const response = visitor.waitForResponse("**/api/assignment/*")
    await visitor.goto(link)
    expect((await response).status()).toBe(404)
    await expect(visitor.getByText("Dieser Auftrag wurde nicht gefunden.")).toBeVisible()
  })
})
