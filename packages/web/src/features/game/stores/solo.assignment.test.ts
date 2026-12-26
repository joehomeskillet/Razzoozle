// useSoloStore in assignment mode, against the examples of the shared contract.
import examples from "@razzoozle/common/contracts/assignment-examples.json"
import { SOLO_CHECK_ANSWER_TIMEOUT_MS, useSoloStore } from "./solo"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Route = "get" | "login" | "attempt" | "answer" | "submit" | "logout"
const ID = examples.get.request.params.id
const [fresh, resumable, closed, exhausted] = examples.login.success.map(({ body }) => body)
const token = fresh.token

const reply = (status: number, body: unknown) => () =>
  Promise.resolve(status === 204 ? new Response(null, { status }) : Response.json(body, { status }))
const good = (route: Exclude<Route, "logout">, index = 0) => {
  const { status, body } = examples[route].success[index]
  return reply(status, body)
}
const refused = (route: Exclude<Route, "logout">, code: string) => {
  const { status, body } = (examples[route].errors as { status: number; code: string; body: unknown }[])
    .find((error) => error.code === code)!
  return reply(status, body)
}
const offline = () => Promise.reject(new TypeError("Failed to fetch"))

const store = () => useSoloStore.getState()
const storageAccess = vi.fn()
let replies: Partial<Record<Route, (() => Promise<Response>)[]>>
let requests: { route: string; body: Record<string, unknown> | undefined; authorization: string | null }[]

/** Queues the next replies of a route. */
const on = (route: Route, ...next: (() => Promise<Response>)[]) => (replies[route] ??= []).push(...next)
const sent = (route: Route) => requests.filter((request) => request.route === route)

beforeEach(() => {
  replies = {}
  requests = []
  storageAccess.mockClear()
  const storage = { getItem: storageAccess, setItem: storageAccess, removeItem: storageAccess }
  vi.stubGlobal("window", { sessionStorage: storage, localStorage: storage })
  vi.stubGlobal("sessionStorage", storage)
  vi.stubGlobal("localStorage", storage)
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    const route = path === `/api/assignment/${ID}` ? "get" : path.split("/").at(-1)!
    requests.push({
      route,
      body: init.body ? JSON.parse(init.body as string) : undefined,
      authorization: new Headers(init.headers).get("Authorization"),
    })
    const next = replies[route as Route]?.shift()
    if (!next) throw new Error(`Unexpected request to ${path}`)
    return next()
  })
})

afterEach(() => {
  // The next child may sit at the same tab.
  expect(storageAccess).not.toHaveBeenCalled()
  vi.useRealTimers()
  on("logout", reply(204, null))
  store().logoutAssignment()
  vi.unstubAllGlobals()
})

async function login(session: object = fresh) {
  on("login", reply(200, session))
  await store().loginAssignment(ID, "bruchrechnen-1", 7, "🐱🐶🐭🐹")
}

async function play(index = 0) {
  await login()
  on("attempt", good("attempt", index))
  await store().openAttempt()
  useSoloStore.setState({ phase: "answering" })
}

it("plays an attempt from the login to the result without the browser storage", async () => {
  await play()
  expect(sent("login")[0].body).toEqual({ studentId: 7, pin: "🐱🐶🐭🐹" })
  expect(sent("attempt")[0].authorization).toBe(`Bearer ${token}`)

  on("answer", good("answer"), good("answer", 2))
  expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe("scored")
  expect(store()).toMatchObject({ phase: "result", totalPoints: 1000, lastResult: { correct: true, points: 1000 } })
  expect(store().lastResult).not.toHaveProperty("correctAnswer")
  // No streak badges and no trophies.
  expect(store().lastAchievements).toEqual([])

  store().nextQuestion()
  useSoloStore.setState({ phase: "answering" })
  await store().submitAnswer("bruchrechnen-1", { answerId: 1 })
  expect(store().lastResult).toEqual({ correct: false, points: 0, poll: true })
  expect(sent("answer").map(({ body }) => body)).toEqual([
    { attemptId: 19, questionIndex: 0, answerId: 0 }, { attemptId: 19, questionIndex: 1, answerId: 1 },
  ])

  store().nextQuestion()
  on("submit", good("submit"))
  await store().submitAttempt()
  expect(sent("submit")[0].body).toEqual({ attemptId: 19 })
  expect(store()).toMatchObject({
    phase: "finished", scoreSent: true,
    assignment: { open: null, canStart: true, attempts: { used: 1, max: 2 }, outcomes: [{ attemptId: 19 }] },
  })
  // Nothing is sent twice.
  await store().submitAttempt()
  expect(sent("submit")).toHaveLength(1)
})

it.each([
  ["400", refused("answer", "invalid_request"), "refused"],
  ["500", refused("answer", "internal"), "failed"],
  ["an error page of the proxy", reply(502, "Bad Gateway"), "retryable"],
  ["no connection", offline, "retryable"],
] as const)("keeps the question open after %s and shows the stored verdict on the retry", async (_name, failure, outcome) => {
  await play()
  on("answer", failure)
  expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe(outcome)
  expect(store()).toMatchObject({ phase: "answering", currentIndex: 0, answers: [], lastResult: null, error: null })

  // The first reply was lost, not the answer.
  on("answer", good("answer", 1))
  expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe("scored")
  expect(store()).toMatchObject({ phase: "result", answers: [{ questionIndex: 0, correct: true, points: 1000 }] })
})

it("gives up on a hanging answer and can send it again", async () => {
  await play()
  vi.useFakeTimers()
  on("answer", () => new Promise(() => {}))
  const pending = store().submitAnswer("bruchrechnen-1", { answerId: 0 })
  await vi.advanceTimersByTimeAsync(SOLO_CHECK_ANSWER_TIMEOUT_MS)
  expect(await pending).toBe("retryable")
  expect(store()).toMatchObject({ phase: "answering", answers: [] })
})

it("sends a question without an entry as unanswered", async () => {
  await play()
  on("answer", reply(200, { questionIndex: 0, correct: false, points: 0, stored: false }))
  await store().submitAnswer("bruchrechnen-1", { answerText: "[]", missed: true })
  expect(sent("answer")[0].body).toEqual({ attemptId: 19, questionIndex: 0 })
  expect(store().answers).toMatchObject([{ questionIndex: 0, missed: true }])
})

it.each(["login_required", "attempt_not_found"])("asks for a new login after %s and leads back to the open question", async (code) => {
  await play()
  on("answer", refused("answer", code))
  expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe("ignored")
  expect(store()).toMatchObject({
    assignment: null, phase: "idle", questions: [], answers: [], error: `errors:assignments.${code}`,
  })

  await login(resumable)
  expect(store()).toMatchObject({ phase: "question", currentIndex: 1, totalPoints: 1000, error: null })
})

it("shows another child the own overview after a session has ended", async () => {
  await play()
  on("answer", refused("answer", "login_required"))
  await store().submitAnswer("bruchrechnen-1", { answerId: 0 })

  await login({ ...resumable, student: { studentId: 8, displayName: "Ben Kunz" } })
  expect(store()).toMatchObject({ phase: "idle", assignment: { student: { displayName: "Ben Kunz" } } })
})

it("takes over the result of an attempt that was handed in elsewhere", async () => {
  await play()
  on("answer", refused("answer", "attempt_submitted"), refused("answer", "attempt_submitted"))
  on("submit", offline, good("submit"))
  // Without the result there is nothing to show yet.
  expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe("retryable")
  expect(store().phase).toBe("answering")

  expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe("ignored")
  expect(store()).toMatchObject({
    phase: "idle", answers: [],
    assignment: { open: null, attempts: { used: 1, max: 2 }, outcomes: [{ attemptId: 19 }] },
  })
})

describe("when the deadline comes during an attempt", () => {
  beforeEach(async () => {
    await play(1)
    on("answer", refused("answer", "assignment_closed"))
    expect(await store().submitAnswer("bruchrechnen-1", { answerId: 1 })).toBe("ignored")
    expect(store()).toMatchObject({
      phase: "answering", error: "errors:assignments.assignment_closed", answers: [{ questionIndex: 0 }],
    })
  })

  it("shows the result and the solutions", async () => {
    on("attempt", refused("attempt", "closed"))
    on("submit", good("submit", 1))
    await store().openAttempt(false)
    expect(store()).toMatchObject({
      phase: "idle", error: null,
      assignment: {
        state: "closed", open: null, canStart: false, blockedReason: "closed",
        outcomes: [{ attemptId: 19, endedByDeadline: true }],
        review: { answers: [{ questionIndex: 0 }, { questionIndex: 1 }] },
      },
    })
  })

  it("does not hand the attempt in if the teacher has extended the deadline", async () => {
    const deadline = fresh.deadline + 3_600_000
    on("attempt", good("attempt", 1))
    on("get", reply(200, { ...examples.get.success[0].body, deadline }))
    await store().openAttempt(false)
    expect(sent("submit")).toEqual([])
    expect(store()).toMatchObject({
      phase: "idle", error: null, assignment: { deadline, open: { attemptId: 19 }, outcomes: [] },
    })
  })

  it("stays there without a connection", async () => {
    on("attempt", offline)
    await store().openAttempt(false)
    expect(store()).toMatchObject({ phase: "answering", error: "errors:assignments.answerNotSent" })
  })
})

it("closes an attempt that has no answer at the deadline", async () => {
  await login({ ...fresh, canStart: false, open: examples.attempt.success[0].body })
  on("attempt", refused("attempt", "closed"))
  on("submit", refused("submit", "assignment_closed"))
  await store().openAttempt()
  expect(store()).toMatchObject({
    phase: "idle", error: null, assignment: { open: null, blockedReason: "closed", outcomes: [] },
  })
})

it("fetches the current results when the limit was used up elsewhere", async () => {
  await login({ ...exhausted, canStart: true, blockedReason: null, outcomes: exhausted.outcomes.slice(0, 1) })
  on("attempt", refused("attempt", "attempt_limit"))
  on("submit", reply(200, { ...examples.submit.success[0].body, canStart: false, blockedReason: "attempt_limit" }))
  await store().openAttempt()
  expect(store()).toMatchObject({ phase: "idle", assignment: { canStart: false, blockedReason: "attempt_limit" } })
})

it.each([
  ["no connection", offline],
  ["500", refused("submit", "internal")],
])("hands in the same attempt again after %s", async (_name, failure) => {
  await play(1)
  on("answer", good("answer", 2))
  await store().submitAnswer("bruchrechnen-1", { answerId: 1 })
  store().nextQuestion()
  on("submit", failure, good("submit"))
  await store().submitAttempt()
  expect(store()).toMatchObject({ phase: "finished", scoreSent: false, isSubmittingScore: false, submitError: { kind: "network" } })

  await store().submitAttempt()
  expect(store()).toMatchObject({ phase: "finished", scoreSent: true, submitError: null })
  expect(sent("submit").map(({ body }) => body)).toEqual([{ attemptId: 19 }, { attemptId: 19 }])
})

it("hands in after a new login when every question is answered", async () => {
  await play(1)
  on("answer", good("answer", 2))
  await store().submitAnswer("bruchrechnen-1", { answerId: 1 })
  store().nextQuestion()
  on("submit", refused("submit", "login_required"))
  await store().submitAttempt()
  expect(store()).toMatchObject({ assignment: null, error: "errors:assignments.login_required" })

  const { success } = examples.answer
  const answers = [success[0].body, success[2].body].map(({ stored: _stored, ...verdict }) => verdict)
  await login({ ...resumable, open: { ...resumable.open, answers } })
  expect(store().phase).toBe("finished")
})

it("leaves nothing of the first child, not even without a connection", async () => {
  await play()
  let answered = (_response: Response) => {}
  on("answer", () => new Promise((resolve) => (answered = resolve)))
  const pending = store().submitAnswer("bruchrechnen-1", { answerId: 0 })
  on("logout", offline)
  store().logoutAssignment()

  expect(sent("logout")[0].authorization).toBe(`Bearer ${token}`)
  const state = JSON.stringify(store())
  for (const trace of [token, "Mia Keller", "Was ist"]) expect(state).not.toContain(trace)

  // The late verdict belongs to nobody any more.
  answered(await good("answer")())
  expect(await pending).toBe("ignored")
  expect(JSON.stringify(store())).toBe(state)
})

it("offers closed results and solutions right after the login", async () => {
  await login(closed)
  expect(store()).toMatchObject({ phase: "idle", assignment: { state: "closed", review: closed.review } })
})
