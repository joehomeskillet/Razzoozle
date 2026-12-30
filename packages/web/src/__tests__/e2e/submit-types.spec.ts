import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test } from "@playwright/test"
import tailwindcss from "@tailwindcss/vite"
import { build } from "vite"

import { EVENTS } from "../../../../common/src/constants"
import { submissionFormValidator } from "../../../../common/src/validators/submission"

const WEB = fileURLToPath(new URL("../../../", import.meta.url))
const ENTRY = "\0submit-types-fixture"
const SOCKET = "\0submit-types-socket"
const FIXTURE_URL = "https://submit-types-fixture.invalid/submit"

const types = [
  "choice", "boolean", "multiple-select", "poll", "word-cloud", "brainstorm",
  "confidence", "micro-lesson", "slider", "type-answer", "sentence-builder",
] as const

let js = ""
let css = ""

test.beforeAll(async () => {
  test.setTimeout(180_000)
  const bundle = await build({
    root: WEB,
    configFile: false,
    envDir: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@razzoozle/web/features/game/contexts/socket-context": SOCKET,
        "@razzoozle/web": join(WEB, "src"),
        "@razzoozle/common": join(WEB, "../common/src"),
      },
    },
    plugins: [tailwindcss(), {
      name: "submit-types-fixture",
      resolveId: (id) => id === ENTRY || id === SOCKET ? id : undefined,
      load(id) {
        if (id === SOCKET) return `
          window.sent = []
          export const socketClient = {
            connected: true,
            emit(event, payload) { window.sent.push({ event, payload }) },
          }
          export const useSocket = () => ({ socket: socketClient, isConnected: true })
          export const useEvent = () => {}
        `
        if (id === ENTRY) return `
          import "@razzoozle/web/index.css"
          import { createElement } from "react"
          import { createRoot } from "react-dom/client"
          import SubmitPage from "@razzoozle/web/features/submission/SubmitPage/SubmitPage"
          import i18n from "@razzoozle/web/i18n"

          await i18n.loadNamespaces(["quizz", "errors", "game", "submit", "manager"])
          createRoot(document.getElementById("root")).render(createElement(SubmitPage))
        `
      },
    }],
    build: {
      write: false,
      assetsInlineLimit: Infinity,
      target: ["chrome100", "ios16.0"],
      rolldownOptions: { input: ENTRY, output: { codeSplitting: false } },
    },
  })
  if (!("output" in bundle)) throw new Error("Expected a single bundle")
  for (const file of bundle.output) {
    if (file.type === "chunk") js = file.code
    else if (file.fileName.endsWith(".css")) css = String(file.source)
  }
})

test("submit_sends_all_eleven_types", async ({ page }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.route("**/*", (route) => route.request().url() === FIXTURE_URL
    ? route.fulfill({ contentType: "text/html", body: '<!doctype html><div id="root"></div>' })
    : route.abort())

  const script = js
  const style = css
  const field = (path: string) => page.locator(`[data-issue-path="${path}"]`)
  for (const type of types) {
    await test.step(type, async () => {
      await page.goto(FIXTURE_URL)
      await page.addStyleTag({ content: style })
      await page.addScriptTag({ type: "module", content: script })
      await page.getByTestId("question-type-trigger").click()
      await expect(page.getByTestId(/^question-type-option-/)).toHaveCount(types.length)
      await page.getByTestId(`question-type-option-${type}`).click()
      // The dialog hands the focus on once it is gone. Typing before that lands in the wrong field.
      await expect(type === "choice" ? page.getByTestId("question-type-trigger") : field("question")).toBeFocused()
      await field("submittedBy").fill("Alex")
      await field("question").fill("Test question")
      // A memo has only its display time.
      if (type === "micro-lesson") await expect(field("cooldown")).toHaveCount(0)
      else await field("cooldown").fill("6")
      await field("time").fill("23")

      if (type === "choice" || type === "multiple-select" || type === "poll") {
        await field("answers.0").fill("A")
        await field("answers.1").fill("B")
        if (type === "multiple-select") await field("answers.2").fill("C")
      }
      if (type === "choice" || type === "boolean" || type === "multiple-select") {
        await field("solutions.0").click()
        if (type === "multiple-select") await field("solutions.1").click()
      }
      if (type === "micro-lesson") await field("answers.0").fill("Test lesson")
      if (type === "type-answer") await field("acceptedAnswers.0").fill("Test answer")
      if (type === "sentence-builder") await field("sentenceDraft").fill("The cat sleeps.")
      if (type === "slider") {
        await field("min").fill("1")
        await field("max").fill("10")
        await field("correct").fill("5")
        await field("step").fill("1")
      }

      await page.locator('button[aria-busy="false"]').click()
      const sent = await page.evaluate((event) => {
        const { sent } = window as unknown as { sent: { event: string; payload: unknown }[] }
        return sent.filter((message) => message.event === event)
      }, EVENTS.MANAGER.SUBMIT_QUESTION)
      expect(sent).toHaveLength(1)
      const payload = submissionFormValidator.parse(sent[0].payload)
      expect(payload.question.type ?? "choice").toBe(type)
      expect(payload).toMatchObject({
        submittedBy: "Alex",
        question: { question: "Test question", cooldown: type === "micro-lesson" ? 5 : 6, time: 23 },
      })
      expect(await page.evaluate(() => Object.keys(localStorage)
        .filter((key) => key.startsWith('["razzoozle:editor-draft",')))).toEqual([])
    })
  }
})
