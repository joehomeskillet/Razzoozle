import { randomUUID } from "node:crypto"
import { expect, test as base, type Page } from "@playwright/test"
import { io, type Socket } from "socket.io-client"
import { QUESTION_TYPES } from "../../packages/common/src/constants"
import fixture from "../fixtures/all-types-quiz.json" with { type: "json" }
import { login } from "./editor"
import { pickOption } from "./flower-battle"

// The isolated Rust server has no Caddy to strip /_rust from the socket path.
async function directSocket(page: Page) {
  await page.addInitScript(() => {
    if (location.origin !== "http://127.0.0.1:33530") return
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(String(url).replace("/_rust/socket.io/", "/socket.io/"), protocols)
      }
    }
  })
}

export interface Child {
  id: number
  displayName: string
  symbols: string[]
}

// Keep sequencing before the interruption. Use the test server's own picture.
export const questions = fixture.questions.map((q) => ({
  ...q, time: 60, cooldown: 3,
  ...(q.media && {
    media: { ...q.media, url: new URL("/og-image.webp", process.env.E2E_BASE_URL).href },
    question: "Markiere die Bildmitte.",
    hotspots: [{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }],
  }),
  ...(q.type === "micro-lesson" && { answers: q.answers!.slice(0, 1) }),
}))
questions.splice(1, 0, ...questions.splice(questions.findIndex((q) => q.type === "sequencing"), 1))

export async function answer(page: Page, q: (typeof questions)[number], retry: boolean) {
  const byId = (id: string) => page.getByTestId(id)
  // The next step takes a tap only after the lock against double taps.
  const tapStep = async (id: string) => {
    await page.waitForTimeout(350)
    await byId(id).click()
  }
  switch (q.type) {
    case "choice":
    case "boolean":
    case "poll":
      return byId(`solo-choice-tile-${q.type === "choice" && !retry ? 1 : 0}`).click()
    case "sequencing":
      for (const id of q.correctOrder!) {
        const label = q.items!.find((item) => item.id === id)!.label
        await page.locator('[data-testid^="solo-sequencing-bank-"]').getByText(label, { exact: true }).click()
      }
      return byId("solo-sequencing-submit").click()
    case "slider":
      await byId("solo-slider-input").fill("7")
      return byId("solo-slider-submit").click()
    case "multiple-select":
      for (const i of q.solutions!) await byId(`solo-multiple-select-tile-${i}`).click()
      return byId("solo-multiple-select-submit").click()
    case "sentence-builder":
      for (const word of q.chunks!) {
        await page.locator('[data-testid^="solo-sentence-builder-bank-"][aria-pressed="false"]').getByText(word, { exact: true }).first().click()
      }
      return byId("solo-sentence-builder-submit").click()
    case "type-answer":
      await byId("solo-type-answer-input").fill("Paris")
      return byId("solo-type-answer-submit").click()
    case "mathematik":
      await byId("mathematik-input").fill("42")
      return byId("mathematik-submit").click()
    case "wortarten":
      for (const [i, pos] of q.solutions!.entries()) {
        await tapStep(`solo-wortarten-pos-${i}-${q.posSet![pos]}`)
      }
      return tapStep("solo-wortarten-submit")
    case "brainstorm":
    case "word-cloud":
      await byId(`${q.type}-input`).fill("Sonnenblume")
      return byId(`${q.type}-submit`).click()
    case "confidence":
      return byId("confidence-option-high").click()
    case "micro-lesson":
      return byId("solo-microlesson-next").click()
    case "fill-blank":
    case "matching":
      for (const [i, slot] of (q.slots ?? q.leftItems!).entries()) {
        await page.waitForTimeout(350)
        await pickOption(page, i, slot.options[slot.correctIndex], "solo-")
      }
      return tapStep("solo-slot-submit")
    case "drop-pin": {
      const image = byId("solo-hotspot-image")
      await expect.poll(() => image.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
      await image.click()
      return byId("solo-hotspot-submit").click()
    }
    default:
      throw new Error(`Unknown question type: ${q.type}`)
  }
}

function request<T>(socket: Socket, event: string, reply: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const errors = ["connect_error", "manager:unauthorized", "manager:errorMessage", "class:error", "quizz:error"]
    const timer = setTimeout(fail, 10_000)
    function cleanup() {
      clearTimeout(timer)
      socket.off(reply, done)
      for (const error of errors) socket.off(error, fail)
    }
    function done(result: T) {
      cleanup()
      resolve(result)
    }
    function fail() {
      cleanup()
      reject(new Error(`Console request failed: ${event} (expected ${reply})`))
    }
    socket.once(reply, done)
    for (const error of errors) socket.once(error, fail)
    if (event === "connect") socket.connect()
    else if (payload === undefined) socket.emit(event)
    else socket.emit(event, payload)
  })
}

interface Classroom {
  classId: number
  className: string
  title: string
  quizId: string
  children: Child[]
  childPage: () => Promise<Page>
  editQuiz: (question: string) => Promise<void>
}

export const test = base.extend<{ classroom: Classroom }>({
  classroom: async ({ browser, page, baseURL }, use) => {
    expect(questions.map((q) => q.type).sort()).toEqual([...QUESTION_TYPES].sort())
    await login(page)
    await directSocket(page)
    await page.goto("/manager/config/play")
    const sessionToken = await page.evaluate(() => JSON.parse(sessionStorage.getItem("razzoozle_auth_state")!).token)
    const socket = io(baseURL!, {
      auth: { sessionToken, clientId: randomUUID() },
      autoConnect: false, reconnection: false, transports: ["websocket"],
    })
    const connect = async () => {
      if (!socket.connected) await request(socket, "connect", "connect")
    }
    const setClasses = async (klassenEnabled: boolean) => {
      // A config the server began to build earlier, as after a deletion, can arrive first.
      await expect.poll(async () => (await request<{ klassenEnabled: boolean }>(
        socket, "manager:setGameConfig", "manager:config", { klassenEnabled },
      )).klassenEnabled).toBe(klassenEnabled)
    }
    const suffix = randomUUID().slice(0, 8)
    const className = `Klasse ${suffix}`
    const title = `Quiz ${suffix}`
    const children: Child[] = []
    const pages: Page[] = []
    let classId: number | undefined
    let quizId: string | undefined
    let restoreClasses = false
    try {
      await connect()
      const config = await request<{ klassenEnabled: boolean }>(socket, "manager:getConfig", "manager:config")
      restoreClasses = !config.klassenEnabled
      if (restoreClasses) await setClasses(true)
      classId = (await request<{ id: number }>(socket, "class:create", "class:createSuccess", { name: className })).id
      for (const firstName of ["Anna", "Beat", "Cleo"]) {
        children.push(await request<Child>(socket, "class:createStudent", "class:studentCreated", {
          firstName, lastName: "Test", classIds: [classId],
        }))
      }
      const saved = await request<{ id: string }>(socket, "quizz:save", "quizz:saveSuccess", { subject: title, questions })
      quizId = saved.id
      await use({
        classId, className, title, quizId, children,
        async childPage() {
          const child = await browser.newPage({ locale: "de-CH", viewport: { width: 390, height: 844 } })
          pages.push(child)
          await directSocket(child)
          return child
        },
        async editQuiz(question) {
          await connect()
          await request(socket, "quizz:update", "quizz:updateSuccess", {
            id: quizId, subject: title, questions: [{ ...questions[0], question }],
          })
        },
      })
    } finally {
      // A failed assertion can leave an assignment behind, blocking quiz deletion.
      const cleanup = async (action: () => Promise<void>) => {
        try {
          await action()
        } catch (error) {
          expect.soft(false, `Cleanup failed: ${String(error)}`).toBe(true)
        }
      }
      await cleanup(async () => {
        await Promise.all(pages.filter((p) => !p.isClosed()).map((p) => p.context().close()))
      })
      await cleanup(connect)
      if (quizId) await cleanup(async () => {
        const headers = { "X-Manager-Token": sessionToken }
        const response = await page.request.get("/api/assignment", { headers, params: { quizzId: quizId! } })
        expect(response.status()).toBe(200)
        for (const item of (await response.json()).assignments) {
          if (item.quizzId === quizId && item.classId === classId) {
            expect((await page.request.delete(`/api/assignment/${item.id}`, { headers })).status()).toBe(204)
          }
        }
        await request(socket, "quizz:delete", "quizz:deleteSuccess", quizId)
      })
      if (children.length) await cleanup(async () => {
        const studentIds = children.map((c) => c.id)
        const deleted = await request<{ succeeded: number[] }>(
          socket, "class:bulkDeleteStudent", "class:bulkStudentDeleted", { studentIds },
        )
        expect(deleted.succeeded.sort()).toEqual(studentIds.sort())
      })
      if (classId) await cleanup(async () => { await request(socket, "class:delete", "class:deleteSuccess", classId) })
      if (restoreClasses) await cleanup(() => setClasses(false))
      socket.disconnect()
    }
  },
})
