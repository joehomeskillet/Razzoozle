import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { expect, test, type Page } from "@playwright/test"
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
          import { useEffect } from "react"
          window.sent = []
          export const socketClient = {
            connected: true,
            timeout() { return this },
            emit(event, payload, ack) {
              window.sent.push({ event, payload })
              if (ack) ack(null, {ok: true})
            },
          }
          export const useSocket = () => ({ socket: socketClient, isConnected: true })
          export const useEvent = (event, callback) => useEffect(() => {
            const receive = e => callback(e.detail)
            window.addEventListener(event, receive)
            return () => window.removeEventListener(event, receive)
          }, [event, callback])
        `
        if (id === ENTRY) return `
          import "@razzoozle/web/index.css"
          import { createElement } from "react"
          import { createRoot } from "react-dom/client"
          import { createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
          import { Route as submit } from "@razzoozle/web/pages/submit/index"
          import { Route as preview } from "@razzoozle/web/pages/party/editor"
          import i18n from "@razzoozle/web/i18n"

          await i18n.changeLanguage("de")
          await i18n.loadNamespaces(["quizz", "errors", "game", "submit", "manager"])
          const root = createRootRoute()
          const child = (route, path) => route.update({ path, getParentRoute: () => root })
          const router = createRouter({ routeTree: root.addChildren([child(submit, "/submit"), child(preview, "/party/editor")]) })
          createRoot(document.getElementById("root")).render(createElement(RouterProvider, {router}))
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

async function open(page: Page, width: number, link = "") {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 768 })
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname
    if (path === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: js })
    if (path === "/fixture.css") return route.fulfill({ contentType: "text/css", body: css })
    if (path !== "/submit" && path !== "/party/editor") return route.abort()
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="de"><head>
      <meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/fixture.css">
      </head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>` })
  })
  await page.goto(FIXTURE_URL + link)
}

const field = (page: Page, path: string) => page.locator(`[data-issue-path="${path}"]`)
const next = (page: Page) => page.getByTestId("submit-next").click()
const choose = (page: Page, type: string) => page.getByTestId("question-type-option-" + type).click()
const sent = (page: Page) => page.evaluate((event) =>
  (window as unknown as { sent: { event: string; payload: { id: string } }[] }).sent
    .filter(item => item.event === event).map(item => item.payload), EVENTS.MANAGER.SUBMIT_QUESTION)
const stored = (page: Page) => page.evaluate(() => localStorage.getItem("razzoozle.submit.draft"))
const resume = async (page: Page) => {
  await page.reload()
  await page.getByRole("button", { name: "Entwurf fortsetzen" }).click()
}
const send = async (page: Page) => {
  await expect(field(page, "submittedBy")).toHaveValue("")
  await field(page, "submittedBy").fill("Anna")
  await page.getByTestId("submit-send").click()
  const bodies = await sent(page)
  expect(bodies).toHaveLength(1)
  return bodies[0]
}

test("language_options_stay_readable_with_white_answer_text", async ({ page }) => {
  await open(page, 390, "#token=teacher-test")
  // A school design with dark answer tiles sets this on the root, as the theme does.
  await page.evaluate(() => document.documentElement.style.setProperty("--answer-text", "#FFFFFF"))
  await page.getByRole("combobox", { name: "Sprache" }).click()
  const options = page.getByRole("option")
  await expect(options).toHaveCount(6)
  const ratios = await options.evaluateAll((items) => items.map((item) => {
    const luminance = (color: string) => {
      const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map((value) => {
        const channel = Number(value) / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    let surface: Element = item
    while (getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement!
    const [dark, light] = [getComputedStyle(item).color, getComputedStyle(surface).backgroundColor]
      .map(luminance).sort((a, b) => a - b)
    return (light + 0.05) / (dark + 0.05)
  }))
  for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5)
})

test("phone_back_key_goes_one_step", async ({ page }) => {
  await open(page, 390, "#token=teacher-test")
  await choose(page, "choice")
  await expect(field(page, "question")).toBeFocused()
  await field(page, "question").fill("Which animal?")
  await next(page)
  await expect(field(page, "answers.0")).toBeFocused()
  await field(page, "answers.0").fill("Fox")
  await page.goBack()
  await expect(field(page, "question")).toHaveValue("Which animal?")
  await next(page)
  await expect(field(page, "answers.0")).toHaveValue("Fox")
  await next(page)
  await field(page, "answers.1").fill("Cat")
  await next(page)
  await expect(page.frameLocator("iframe").locator('[data-mark="right"]')).toHaveText("Fox")
  await next(page)
  await field(page, "submittedBy").fill("Alex")
  await page.getByTestId("submit-send").click()
  const bodies = await sent(page)
  expect(bodies).toEqual([expect.objectContaining({ token: "teacher-test" })])
  expect(page.url()).toBe(FIXTURE_URL)
  await page.evaluate(({ event, id }) => window.dispatchEvent(new CustomEvent(event, { detail: { id } })),
    { event: EVENTS.MANAGER.SUBMIT_SUCCESS, id: bodies[0].id })
  await page.getByRole("button", { name: "Weitere Frage einreichen" }).click()
  expect(await stored(page)).toBeNull()
  await choose(page, "choice")
  await field(page, "question").fill("Next question?")
  await page.goBack()
  await expect(page.getByTestId("question-type-option-choice")).toBeVisible()
})

for (const action of ["Entwurf fortsetzen", "Neu anfangen"]) {
  test("phone_back_after_reload " + action, async ({ page }) => {
    await open(page, 390, "#token=teacher-test")
    await choose(page, "choice")
    await field(page, "question").fill("Which animal?")
    await next(page)
    await field(page, "answers.0").fill("Fox")
    await next(page)
    await page.reload()
    await page.getByRole("button", { name: action }).click()
    if (action === "Neu anfangen") {
      await choose(page, "choice")
      await field(page, "question").fill("Next question?")
    } else await expect(field(page, "question")).toHaveValue("Which animal?")
    await page.goBack()
    await expect(page.getByTestId("question-type-option-choice")).toBeVisible()
  })
}

test("retry_after_reload_keeps_the_id_and_answer_order_until_an_edit", async ({ page }) => {
  await open(page, 390, "#token=draft-owner")
  await choose(page, "choice")
  await field(page, "question").fill("Which animal?")
  await next(page)
  await field(page, "answers.0").fill("Fox")
  await next(page)
  await field(page, "answers.1").fill("Cat")
  const finish = async () => {
    // Seed zero swaps both answers. A nonzero random value keeps TanStack history keys nonempty.
    await page.evaluate(() => { Math.random = () => 1e-10 })
    await next(page)
    await next(page)
    return send(page)
  }
  const first = await finish()
  expect(first).toMatchObject({ id: expect.any(String), question: { answers: ["Cat", "Fox"] } })
  expect(JSON.parse((await stored(page))!)).toMatchObject({ id: first.id, mixed: true })
  expect(await stored(page)).not.toMatch(/Anna|draft-owner/)
  await resume(page)
  await next(page)
  await next(page)
  expect(await finish()).toEqual(first)
  await page.setViewportSize({ width: 1366, height: 768 })
  await resume(page)
  await page.locator("#submit-category").selectOption("history")
  expect(await stored(page)).not.toContain(first.id)
  const changed = await send(page)
  expect(changed.id).not.toBe(first.id)
  await resume(page)
  await field(page, "question").fill("Which pet?")
  expect(await stored(page)).not.toContain(changed.id)
  expect((await send(page)).id).not.toBe(changed.id)
})

for (const type of ["boolean", "choice"]) {
  test("retry_on_phone_after_laptop_submission " + type, async ({ page }) => {
    await open(page, 1366)
    await choose(page, type)
    await field(page, "question").fill("Which animal?")
    if (type === "choice") {
      await field(page, "answers.0").fill("Fox")
      await field(page, "answers.1").fill("Cat")
    }
    await field(page, "solutions.0").click()
    const first = await send(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await resume(page)
    await next(page)
    if (type === "boolean") await field(page, "solutions.0").click()
    else {
      await next(page)
      await next(page)
    }
    await next(page)
    expect(await send(page)).toEqual(first)
  })
}

test("empty_types_do_not_create_drafts_but_answers_and_zero_do", async ({ page }) => {
  await open(page, 1366)
  await field(page, "submittedBy").fill("Anna")
  await page.locator("#submit-category").selectOption("history")
  for (const type of ["type-answer", "boolean", "slider"]) {
    await choose(page, type)
    expect(await stored(page), type).toBeNull()
  }
  await field(page, "correct").fill("0")
  expect(await stored(page)).toContain('"correct":0')
  await choose(page, "sentence-builder")
  await page.getByRole("button", { name: "Typ wechseln" }).click()
  expect(await stored(page)).toBeNull()
  await field(page, "sentenceDraft").fill("Der Fuchs schläft.")
  expect(await stored(page)).toContain("Der Fuchs schläft.")
})

for (const switchLanguage of [false, true]) {
  test(`leaving sentence builder clears the default prompt (language switch: ${switchLanguage})`, async ({ page }) => {
    await open(page, 1366)
    await choose(page, "sentence-builder")
    await expect(field(page, "question")).toHaveValue("Bau den Satz")
    if (switchLanguage) {
      await page.getByRole("combobox", { name: "Sprache" }).click()
      await page.getByRole("option", { name: "English" }).click()
      await expect(page.locator("html")).toHaveAttribute("lang", "en")
    }
    await choose(page, "poll")
    await expect(field(page, "question")).toHaveValue("")
    expect(await stored(page)).toBeNull()

    await choose(page, "sentence-builder")
    await field(page, "question").fill("Welches Tier schläft?")
    await choose(page, "poll")
    await expect(field(page, "question")).toHaveValue("Welches Tier schläft?")
    expect(await stored(page)).toContain("Welches Tier schläft?")
  })
}

test("leaving sentence builder clears the default prompt after restoring a draft", async ({ page }) => {
  await open(page, 1366)
  await choose(page, "sentence-builder")
  await field(page, "sentenceDraft").fill("Der Fuchs schläft.")
  await resume(page)
  await page.getByRole("combobox", { name: "Sprache" }).click()
  await page.getByRole("option", { name: "English" }).click()
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await choose(page, "poll")
  await page.getByRole("button", { name: "Change type" }).click()
  await expect(field(page, "question")).toHaveValue("")
  expect(await stored(page)).toBeNull()
})

test("the edit summary omits empty poll answers", async ({ page }) => {
  await open(page, 390)
  await choose(page, "poll")
  await field(page, "question").fill("Was mögt ihr?")
  await next(page)
  await field(page, "answers.0").fill("Sport")
  await field(page, "answers.1").fill("Musik")
  await next(page)
  await page.getByTestId("submit-edit").click()
  await expect(page.getByTestId("edit-content")).toHaveText("Antworten Sport, Musik")
})

test("the edit summary omits empty free-text variants", async ({ page }) => {
  await open(page, 390)
  await choose(page, "type-answer")
  await field(page, "question").fill("Wie heisst die Bundesstadt?")
  await next(page)
  await field(page, "acceptedAnswers.0").fill("Bern")
  await next(page)
  await page.getByTestId("submit-edit").click()
  await expect(page.getByTestId("edit-right")).toHaveText("Richtige Antwort Bern")
})

test("correcting the estimate after clearing it keeps the manual scale", async ({ page }) => {
  await open(page, 390)
  await choose(page, "slider")
  await field(page, "question").fill("In welchem Jahr war die Mondlandung?")
  await next(page)
  await field(page, "correct").fill("1969")
  await next(page)
  await field(page, "min").fill("1900")
  await field(page, "max").fill("2000")
  await next(page)
  await page.getByTestId("submit-edit").click()
  await page.getByTestId("edit-right").click()
  await field(page, "correct").fill("")
  await field(page, "correct").fill("1968")
  await next(page)
  await expect(page.frameLocator("iframe").locator("[data-phone-board]").first()).toBeVisible()
  await next(page)
  expect(await send(page)).toMatchObject({ question: { correct: 1968, min: 1900, max: 2000 } })
})

test("resume_or_discard_a_local_draft_without_the_name_or_token", async ({ page }) => {
  await open(page, 1366, "#token=draft-owner")
  await choose(page, "type-answer")
  await field(page, "question").fill("Welches Tier?")
  await field(page, "acceptedAnswers.0").fill("Fuchs")
  await page.locator("#submit-category").selectOption("history")
  await field(page, "submittedBy").fill("Anna")
  expect(await stored(page)).toContain("Fuchs")
  expect(await stored(page)).not.toMatch(/Anna|draft-owner/)
  await resume(page)
  await expect(field(page, "question")).toHaveValue("Welches Tier?")
  await expect(field(page, "acceptedAnswers.0")).toHaveValue("Fuchs")
  await expect(page.locator("#submit-category")).toHaveValue("history")
  await expect(field(page, "submittedBy")).toHaveValue("")
  await page.reload()
  await page.getByRole("button", { name: "Neu anfangen" }).click()
  await expect(field(page, "question")).toHaveValue("")
  expect(await stored(page)).toBeNull()
})

test("four_right_answers_skip_wrong_and_clearing_one_reopens_a_slot", async ({ page }) => {
  await open(page, 390)
  await choose(page, "multiple-select")
  await field(page, "question").fill("Farben?")
  await next(page)
  await field(page, "answers.0").fill("Rot")
  await next(page)
  await expect(page.getByRole("alert")).toHaveCount(1)
  for (const [i, text] of ["Rot", "Grün", "Blau", "Gelb"].entries()) await field(page, "answers." + i).fill(text)
  await next(page)
  await page.getByTestId("submit-edit").click()
  await expect(page.getByTestId("edit-wrong")).toHaveCount(0)
  await page.getByTestId("edit-right").click()
  await field(page, "answers.2").fill("")
  await next(page)
  await page.getByTestId("submit-edit").click()
  await page.getByTestId("edit-wrong").click()
  await expect(page.getByTestId(/^answer-input-/)).toHaveCount(1)
  await field(page, "answers.2").fill("Fuchs")
  await next(page)
  await expect(page.frameLocator("iframe").locator('[data-mark="right"]')).toHaveCount(3)
})

for (const width of [390, 1366]) {
  test("submit_sends_all_eleven_types " + width, async ({ page }) => {
    test.setTimeout(120_000)
    await open(page, width)
    const phone = width < 768
    const advance = async () => { if (phone) await next(page) }
    const fill = (path: string, text: string) => field(page, path).fill(text)
    for (const type of types) {
      await test.step(type, async () => {
        if (type !== "choice") {
          await page.evaluate(() => localStorage.clear())
          await page.goto(FIXTURE_URL)
        }
        await expect(page.getByTestId(/^question-type-option-/)).toHaveCount(11)
        await choose(page, type)
        await expect(field(page, "time")).toHaveCount(0)
        await expect(field(page, "cooldown")).toHaveCount(0)
        if (type === "sentence-builder") {
          await fill("sentenceDraft", "The cat sleeps.")
          await expect(field(page, "question")).not.toHaveValue("")
          await advance()
        } else {
          await fill("question", "Test question")
          await advance()
        }
        if (type === "choice" || type === "multiple-select" || type === "poll") {
          await fill("answers.0", "A")
          if (type === "choice") await advance()
          await fill("answers.1", "B")
          if (!phone && type !== "poll") await field(page, "solutions.0").click()
          if (type === "multiple-select") {
            if (!phone) await field(page, "solutions.1").click()
            await advance()
          }
          await advance()
        }
        if (type === "boolean") await field(page, "solutions.0").click()
        if (type === "micro-lesson") {
          await fill("answers.0", "Test lesson\n\nSecond part")
          await advance()
        }
        if (type === "type-answer") {
          await fill("acceptedAnswers.0", "Test answer")
          await advance()
        }
        if (type === "slider") {
          await fill("correct", "26")
          await advance()
          await expect(field(page, "max")).toHaveValue("50")
          await advance()
        }
        await expect(page.frameLocator("iframe").locator("[data-phone-board]").first()).toBeVisible()
        if (!phone) {
          const overflow = await page.locator("main,aside").evaluateAll(nodes =>
            nodes.filter(el => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth).map(el => el.tagName))
          expect(overflow, type).toEqual([])
        }
        await advance()
        await fill("submittedBy", "Alex")
        await page.locator("#submit-category").selectOption("history")
        await page.getByTestId("submit-send").click()
        const bodies = await sent(page)
        expect(bodies).toHaveLength(1)
        const data = submissionFormValidator.parse(bodies[0])
        expect(data).toMatchObject({ submittedBy: "Alex", category: "history", question: { time: 20, cooldown: 5 } })
        expect(data.question.type ?? "choice").toBe(type)
        if (type === "micro-lesson") expect(data.question.answers).toEqual(["Test lesson", "Second part"])
        if (type === "sentence-builder") expect(data.question.chunks).toEqual(["The", "cat", "sleeps."])
        if (type === "choice") expect(data.question.answers?.[data.question.solutions![0]]).toBe("A")
        if (type === "multiple-select") expect(data.question.solutions).toHaveLength(2)
      })
    }
  })
}

for (const width of [390, 1366]) {
  test("thanks_start_at_the_left_without_the_type_list " + width, async ({ page }) => {
    const phone = width < 768
    await open(page, width)
    const option = page.getByTestId("question-type-option-brainstorm")
    await expect(option).toHaveCSS("border-bottom-width", "2px")
    await expect(option).toHaveCSS("border-radius", "0px")
    await choose(page, "brainstorm")
    await field(page, "question").fill("Welche Tiere kennst du?")
    if (phone) for (const _ of ["preview", "name"]) await next(page)
    const { id } = await send(page)
    await page.evaluate(({ event, id }) => window.dispatchEvent(new CustomEvent(event, { detail: { id } })),
      { event: EVENTS.MANAGER.SUBMIT_SUCCESS, id })
    const heading = page.getByRole("heading", { name: "Danke, Anna!" })
    await expect(heading).toBeFocused()
    await expect(phone ? page.getByTestId("phone-figure") : page.locator('[data-figures="duo"] svg')).toBeVisible()
    const again = page.getByRole("button", { name: "Weitere Frage einreichen" })
    const lefts = await Promise.all([
      heading, page.getByText("Deine Frage wurde eingereicht und wird geprüft."), again,
    ].map(async part => {
      await expect(part).toHaveCSS("text-align", part === again ? "center" : "start")
      return (await part.boundingBox())!.x
    }))
    // A quiet link shows no edge, so its text stands at the left.
    lefts.push(await page.getByRole("link", { name: "Zur Startseite" }).evaluate(link => {
      const text = document.createRange()
      text.selectNodeContents(link)
      return text.getBoundingClientRect().x
    }))
    expect(new Set(lefts).size).toBe(1)
    // The side inset of the other boards.
    if (phone) expect(lefts[0]).toBe(20)
    await expect(page.getByTestId(/^question-type-option-/)).toHaveCount(0)
    await expect(page.getByRole("complementary")).toHaveCount(0)
    await again.click()
    await expect(page.getByTestId(/^question-type-option-/)).toHaveCount(11)
  })
}

test("preview_without_answers_shows_four_quiet_fields", async ({ page }) => {
  await open(page, 1366)
  const fields = page.frameLocator("iframe").locator(".phone-board-below button")
  for (const type of ["choice", "multiple-select", "poll", "sentence-builder"]) {
    await choose(page, type)
    // The fields of the type before stay in the page, hidden, until the next ones have loaded.
    await expect.poll(() => fields.evaluateAll(nodes => nodes.map(el => {
      const { width, height } = el.getBoundingClientRect()
      return [getComputedStyle(el).backgroundColor, width > 190 && height > 48]
    })), type).toEqual(Array(4).fill(["rgb(255, 255, 255)", true]))
    // Only to look at: nobody hears four answers without a text.
    const board = page.frameLocator("iframe").locator(".phone-board-below")
    await expect(board.getByRole("button"), type).toHaveCount(0)
    await expect(board.getByRole("img"), type).toHaveCount(0)
  }
  await choose(page, "choice")
  await field(page, "answers.0").fill("Fuchs")
  await field(page, "answers.1").fill("Wal")
  await expect(fields).toHaveText(["Fuchs", "Wal"])
})

test("guest_preview_is_silent", async ({ page }) => {
  test.setTimeout(75_000)
  const requests: string[] = []
  page.on("request", request => {
    if (/quizz-preview|socket\.io|\/ws\b/.test(request.url())) requests.push(request.url())
  })
  page.on("websocket", socket => requests.push(socket.url()))
  await open(page, 1366)
  const frame = page.frameLocator("iframe")
  for (const type of types) {
    await choose(page, type)
    await field(page, "question").fill("Preview " + type)
    await expect(frame.getByText("Preview " + type, { exact: false }).first()).toBeVisible()
    await expect(frame.locator("input:enabled, button:enabled, textarea:enabled")).toHaveCount(0)
    expect(await page.evaluate(() => (window as unknown as { sent: unknown[] }).sent)).toEqual([])
  }
  await page.waitForTimeout(25_000)
  expect(requests).toEqual([])
  expect(await sent(page)).toHaveLength(0)
  for (const context of page.frames()) {
    expect(await context.evaluate(() => (window as unknown as { sent: unknown[] }).sent)).toEqual([])
  }
})
