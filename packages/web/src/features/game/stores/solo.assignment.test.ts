// useSoloStore in assignment mode, against the examples of the shared contract.
import examples from "@razzoozle/common/contracts/assignment-examples.json"
import { SOLO_CHECK_ANSWER_TIMEOUT_MS, useSoloStore } from "./solo"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Route = "get" | "login" | "session" | "attempt" | "answer" | "submit" | "logout"
const ID = examples.get.request.params.id
const [fresh, resumable, closed] = examples.login.success.map(({ body }) => body)
const token = fresh.token
const [, resumed, ended, usedUp] = examples.session.success.map(({ body }) => body)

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
// Like a real request: only its signal ends it.
const hanging = (signal?: AbortSignal | null) => new Promise<Response>((_resolve, reject) => {
  signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
})
const offline = () => Promise.reject(new TypeError("Failed to fetch"))

const store = () => useSoloStore.getState()
const storageAccess = vi.fn()
type Reply = (signal?: AbortSignal | null) => Promise<Response>
let replies: Partial<Record<Route, Reply[]>>
let requests: { route: string; body: Record<string, unknown> | undefined; authorization: string | null }[]

/** Queues the next replies of a route. */
const on = (route: Route, ...next: Reply[]) => (replies[route] ??= []).push(...next)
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
    return next(init.signal)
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

it("does not refresh while starting, and discards a refresh overtaken by the start", async () => {
  await login()
  let replyToSession!: (response: Response) => void
  on("session", () => new Promise((resolve) => { replyToSession = resolve }))
  on("attempt", good("attempt"))
  const refresh = store().refreshAssignment({ quiet: true })
  const start = store().openAttempt()
  expect(await store().refreshAssignment({ quiet: true })).toBe(false)
  expect(sent("session")).toHaveLength(1)
  replyToSession(Response.json(ended))
  expect(await refresh).toBe(false)
  await start
  expect(store()).toMatchObject({ phase: "question", assignment: { open: { attemptId: 19 } } })
})

it.each([false, true])("only accepts the newest quiet refresh (newest resolves first: %s)", async (newestFirst) => {
  await login()
  let replyOlder!: (response: Response) => void
  let replyNewer!: (response: Response) => void
  on("session", () => new Promise((resolve) => { replyOlder = resolve }),
    () => new Promise((resolve) => { replyNewer = resolve }))
  const older = store().refreshAssignment({ quiet: true })
  const newer = store().refreshAssignment({ quiet: true })
  const responses = [
    [replyOlder, ended, older, false],
    [replyNewer, { ...examples.session.success[0].body, deadline: 1830291600000 }, newer, true],
  ] as const
  for (const [reply, body, refresh, accepted] of newestFirst ? [...responses].reverse() : responses) {
    reply(Response.json(body))
    expect(await refresh).toBe(accepted)
  }
  expect(store().assignment?.deadline).toBe(1830291600000)
})

it("clears a failed start message when a quiet refresh succeeds", async () => {
  await login()
  on("attempt", offline)
  await store().openAttempt()
  expect(store()).toMatchObject({ phase: "idle", error: "errors:assignments.answerNotSent" })
  on("session", good("session"))
  expect(await store().refreshAssignment({ quiet: true })).toBe(true)
  expect(store()).toMatchObject({ phase: "idle", error: null })
})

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
  on("answer", hanging)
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
  on("answer", refused("answer", "attempt_submitted"))
  on("session", offline, reply(200, { ...usedUp, outcomes: usedUp.outcomes.slice(0, 1) }))
  // Without the result there is nothing to show yet.
  expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe("ignored")
  expect(store()).toMatchObject({ phase: "answering", answers: [], error: "errors:assignments.answerNotSent" })

  expect(await store().refreshAssignment()).toBe(true)
  expect(store()).toMatchObject({ phase: "idle", error: null, assignment: { token, open: null, outcomes: [{ attemptId: 19 }] } })
  expect(sent("session")[0].authorization).toBe(`Bearer ${token}`)
  expect(sent("submit")).toEqual([])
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
  // Submitting would hand in for good what the teacher has just opened again.
  afterEach(() => expect(sent("submit")).toEqual([]))

  it("shows the result and the solutions", async () => {
    on("session", reply(200, ended))
    await store().refreshAssignment()
    expect(store()).toMatchObject({
      phase: "idle", error: null,
      assignment: { state: "closed", open: null, canStart: false, outcomes: [{ endedByDeadline: true }], review: ended.review },
    })
  })

  it("goes on if the teacher has extended the deadline", async () => {
    const deadline = fresh.deadline + 3_600_000
    on("session", reply(200, { ...resumed, deadline }))
    await store().refreshAssignment()
    expect(store()).toMatchObject({ phase: "idle", error: null, assignment: { deadline, open: { attemptId: 19 }, outcomes: [] } })
  })

  it("stays there without a connection", async () => {
    on("session", offline)
    expect(await store().refreshAssignment()).toBe(false)
    expect(store()).toMatchObject({ phase: "answering", error: "errors:assignments.answerNotSent" })
  })
})

it.each([
  ["closed", { ...ended, outcomes: [], review: null }],
  ["attempt_limit", usedUp],
])("shows the current state when an attempt cannot start (%s)", async (code, state) => {
  await login()
  on("attempt", refused("attempt", code))
  on("session", reply(200, state))
  await store().openAttempt()
  expect(store()).toMatchObject({ phase: "idle", error: null, assignment: { canStart: false, blockedReason: code } })
  expect(sent("submit")).toEqual([])
})

it.each(["assignment_closed", "attempt_empty"])("shows the current state when nothing can be handed in (%s)", async (code) => {
  await play(1)
  useSoloStore.setState({ phase: "finished" })
  on("submit", refused("submit", code))
  on("session", reply(200, resumed))
  await store().submitAttempt()
  expect(store()).toMatchObject({ phase: "idle", isSubmittingScore: false, submitError: null, assignment: { open: { attemptId: 19 } } })
})

it("goes on with the next open question after a gap", async () => {
  const [question] = examples.attempt.success[0].body.questions
  await login()
  on("attempt", reply(200, {
    ...examples.attempt.success[0].body, questions: [question, question, question, question],
    answers: [0, 2].map((questionIndex) => ({ questionIndex, correct: true, points: 1000 })),
  }))
  await store().openAttempt()
  for (const questionIndex of [1, 3]) {
    expect(store()).toMatchObject({ phase: "question", currentIndex: questionIndex })
    useSoloStore.setState({ phase: "answering" })
    on("answer", reply(200, { questionIndex, correct: true, points: 1000, stored: false }))
    expect(await store().submitAnswer("bruchrechnen-1", { answerId: 0 })).toBe("scored")
    store().nextQuestion()
  }
  expect(store().phase).toBe("finished")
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
