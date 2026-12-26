import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { assignmentApi } from "@razzoozle/web/features/game/api/assignment"
import { managerAssignmentsApi } from "@razzoozle/web/features/manager/api/assignments"
import examples from "../contracts/assignment-examples.json"
import {
  assignmentAttemptStateValidator,
  assignmentPublicValidator,
  assignmentReviewValidator,
  assignmentRoutes,
  assignmentSoloQuestionValidator,
  assignmentSoloRoutes,
  assignmentValidator,
} from "./assignment"

vi.mock("@razzoozle/web/lib/api", () => ({
  fetchWithAuth: (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    headers.set("Authorization", "Bearer example-manager")
    return fetch(path, { ...init, headers })
  },
}))

const routes = { ...assignmentRoutes, ...assignmentSoloRoutes }
type RequestExample = { params?: unknown; body?: unknown; query?: unknown }
type ResponseExample = { status: number; body?: unknown; headers?: unknown }
type RouteExamples = {
  request: RequestExample
  success: (ResponseExample & { request?: RequestExample })[]
  errors: (ResponseExample & { code: string })[]
}
const fixtures: Record<keyof typeof routes, RouteExamples> = examples
const errorKey = ({ status, code }: { status: number; code: string }) => `${status} ${code}`

describe("Release 9 assignment contract", () => {
  it.each(["login", "session"] as const)("keeps the boolean setting in the %s response", (route) => {
    const body = examples[route].success[0].body
    const validator = assignmentRoutes[route].response
    expect(validator.parse({ ...body, showSolutions: true }).showSolutions).toBe(true)
    expect(validator.parse({ ...body, showSolutions: false }).showSolutions).toBe(false)
    expect(validator.safeParse({ ...body, showSolutions: undefined }).success).toBe(false)
  })

  it("covers the same routes in the validators and shared fixtures", () => {
    expect(Object.keys(fixtures).sort()).toEqual(Object.keys(routes).sort())
    expect(Object.keys(routes)).toHaveLength(18)
  })

  for (const key of Object.keys(routes) as (keyof typeof routes)[]) {
    const route = routes[key]
    const fixture = fixtures[key]
    it(`validates the requests, successes, and every documented error for ${route.method} ${route.path}`, () => {
      expect(fixture.success.length).toBeGreaterThan(0)
      for (const success of fixture.success) {
        const request = success.request ?? fixture.request
        expect(route.params.parse(request.params ?? {})).toEqual(request.params ?? {})
        expect(route.query.parse(request.query ?? {})).toEqual(request.query ?? {})
        expect(route.request.parse(request.body)).toEqual(request.body)
        expect(success.status).toBe(route.status)
        expect(route.response.parse(success.body)).toEqual(success.body)
        if ("headers" in route) expect(z.object(route.headers).parse(success.headers)).toEqual(success.headers)
      }

      expect(fixture.errors.map(errorKey).sort()).toEqual(route.errors.map(errorKey).sort())
      for (const error of route.errors) {
        const example = fixture.errors.find((item) => errorKey(item) === errorKey(error))!
        expect(error.body.parse(example.body)).toEqual(example.body)
        if ("headers" in error) expect(z.object(error.headers).parse(example.headers)).toEqual(example.headers)
      }
    })
  }

  const loginWithReview = examples.login.success[2]!.body
  const review = loginWithReview.review!
  it("requires a nonnegative integer partial count in extended outcomes", () => {
    const { outcome } = examples.submit.success[0]!.body
    const schema = assignmentRoutes.submit.response.shape.outcome
    expect(schema.parse({ ...outcome, partialCount: 1 })).toMatchObject({ partialCount: 1 })
    for (const partialCount of [undefined, -1, 0.5]) {
      expect(schema.safeParse({ ...outcome, partialCount }).success).toBe(false)
    }
  })

  it.each([
    ["public", assignmentPublicValidator, examples.get.success[0]!.body, "version"],
    ["session", assignmentRoutes.login.response, loginWithReview, "student"],
    ["outcome", assignmentRoutes.submit.response.shape.outcome, examples.submit.success[0]!.body.outcome, "submittedAt"],
    ["attempt", assignmentAttemptStateValidator, examples.attempt.success[0]!.body, "questions"],
    ["verdict", assignmentAttemptStateValidator.shape.answers.element, examples.attempt.success[1]!.body.answers[0]!, "correct"],
    ["answer request", assignmentRoutes.answer.request, examples.answer.request.body, "attemptId"],
    ["answer response", assignmentRoutes.answer.response, examples.answer.success[0]!.body, "stored"],
    ["submit", assignmentRoutes.submit.response, examples.submit.success[0]!.body, "review"],
    ["review", assignmentReviewValidator, review, "answers"],
    ["review answer", assignmentReviewValidator.shape.answers.element, review.answers[0]!, "answer"],
    ["create", assignmentRoutes.create.request, examples.create.request.body, "deadline"],
    ["summary", assignmentRoutes.create.response, examples.create.success[0]!.body, "classId"],
    ["report", assignmentRoutes.results.response, examples.results.success[0]!.body, "students"],
    ["report student", assignmentRoutes.results.response.shape.students.element, examples.results.success[0]!.body.students[0]!, "inClass"],
    ["roster student", assignmentPublicValidator.shape.roster.element, examples.get.success[0]!.body.roster[0]!, "displayName"],
    ["solo question", assignmentSoloQuestionValidator, examples.attempt.success[0]!.body.questions[0]!, "cooldown"],
  ] as const)("rejects a missing required %s field", (_form, schema, body, field) => {
    expect(schema.safeParse(body).success).toBe(true)
    const incomplete: Record<string, unknown> = { ...body }
    delete incomplete[field]
    expect(schema.safeParse(incomplete).success).toBe(false)
  })

  it("preserves legacy metadata validation and rejects it as a v2 public response", () => {
    const legacy = { id: "legacy-link", quizzId: "quiz-1", createdAt: 123, maxAttempts: 25 }
    expect(assignmentValidator.parse(legacy)).toEqual(legacy)
    expect(assignmentPublicValidator.safeParse(legacy).success).toBe(false)
    expect(assignmentPublicValidator.safeParse({ ...examples.get.success[0]!.body, version: 1 }).success).toBe(false)
  })

  it("rejects a deadline alongside closeNow and rejects attempt caps outside 1–20", () => {
    expect(assignmentRoutes.patch.request.safeParse({ closeNow: true, deadline: null }).success).toBe(false)
    expect(assignmentRoutes.patch.request.safeParse({ maxAttempts: 0 }).success).toBe(false)
    expect(assignmentRoutes.create.request.safeParse({ ...examples.create.request.body, maxAttempts: 21 }).success).toBe(false)
  })

  it("keeps solutions out of the play payload, including nested slots", () => {
    const question = review.questions[0]!
    expect(assignmentSoloQuestionValidator.safeParse(question).success).toBe(false)
    expect(assignmentSoloQuestionValidator.safeParse({
      question: "Fill the blank", type: "fill-blank", time: 20, cooldown: 5,
      slots: [{ options: ["a", "b"], correctIndex: 1 }],
    }).success).toBe(false)
  })

  it("keeps free solo snapshot retries compatible and rejects the old assignment submission", () => {
    expect(assignmentSoloRoutes.soloScore.request.safeParse({
      playerName: "Mia Keller", answers: [{ questionIndex: 0, answerId: null, answerText: "texto" }],
    }).success).toBe(true)
    const legacyRequest = examples.soloScore.errors.find(({ code }) => code === "assignment_not_supported")!.request!
    expect(assignmentSoloRoutes.soloScore.request.safeParse(legacyRequest.body).success).toBe(false)
    expect(assignmentSoloRoutes.soloScore.request.safeParse({
      ...examples.soloScore.request.body, studentToken: "legacy-token",
    }).success).toBe(false)
  })
})

describe("assignment HTTP clients", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("requests the extended student state for login and refresh", async () => {
    const [login, session] = [examples.login.success[0].body, examples.session.success[0].body]
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(login))
      .mockResolvedValueOnce(Response.json(session))
    vi.stubGlobal("fetch", fetchMock)
    const { params, body } = examples.login.request
    await expect(assignmentApi.login(params.id, body)).resolves.toEqual(login)
    await expect(assignmentApi.session(params.id, login.token)).resolves.toEqual(session)
    for (const [index, route] of (["login", "session"] as const).entries()) {
      const [path, init] = fetchMock.mock.calls[index]!
      expect(path).toBe(`/api/assignment/${params.id}/${route}`)
      expect(new Headers(init?.headers).get("X-Assignment-State")).toBe(examples[route].request.headers["x-assignment-state"])
    }
  })

  it("requests extended outcomes for submission and manager results", async () => {
    const submitted = examples.submit.success[0]!.body
    const report = examples.results.success[0]!.body
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(submitted))
      .mockResolvedValueOnce(Response.json(report))
    vi.stubGlobal("fetch", fetchMock)
    const { params, body } = examples.submit.request
    await expect(assignmentApi.submit(params.id, "example-student", body)).resolves.toEqual(submitted)
    await expect(managerAssignmentsApi.results(params.id)).resolves.toEqual(report)
    expect(fetchMock.mock.calls.map(([path, init]) => [
      path, new Headers(init?.headers).get("X-Assignment-State"),
    ])).toEqual([
      [`/api/assignment/${params.id}/submit`, "2"],
      [`/api/assignment/${params.id}/results`, "2"],
    ])
  })

  it("refuses a cached legacy response, then accepts an uncached v2 GET", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    const { id } = examples.get.request.params
    fetchMock.mockResolvedValueOnce(Response.json({ id, quizzId: "quiz-1" }))
    fetchMock.mockResolvedValueOnce(Response.json(examples.get.success[0]!.body))
    await expect(assignmentApi.get(id)).rejects.toThrow()
    await expect(assignmentApi.get(id)).resolves.toEqual(examples.get.success[0]!.body)
    expect(fetchMock).toHaveBeenCalledWith(`/api/assignment/${id}`, expect.objectContaining({
      method: "GET", cache: "no-store", credentials: "omit", body: undefined,
    }))
  })

  it("sends the child's bearer token and keeps a rejection separate from a verdict", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: "assignment_closed" }, { status: 409 }))
    vi.stubGlobal("fetch", fetchMock)
    const { params, body } = examples.answer.request
    await expect(assignmentApi.answer(params.id, "example-student", body)).rejects.toMatchObject({
      status: 409, body: { error: "assignment_closed" },
    })
    const [path, init] = fetchMock.mock.calls[0]!
    expect(path).toBe(`/api/assignment/${params.id}/answer`)
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer example-student")
    expect(init?.body).toBe(JSON.stringify(body))
  })

  it("exposes the server's PIN wait and accepts an empty logout response", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    const { params, body } = examples.login.request
    fetchMock.mockResolvedValueOnce(Response.json({ error: "locked", retryAfterSeconds: 59 }, {
      status: 429, headers: { "Retry-After": "59" },
    }))
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(assignmentApi.login(params.id, body)).rejects.toMatchObject({
      status: 429, body: { error: "locked", retryAfterSeconds: 59 },
    })
    await expect(assignmentApi.logout(params.id)).resolves.toBeUndefined()
  })

  it("uses the manager transport and encodes the list filter", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ assignments: [] }))
    vi.stubGlobal("fetch", fetchMock)
    await expect(managerAssignmentsApi.list("quiz&mode=private")).resolves.toEqual({ assignments: [] })
    const [path, init] = fetchMock.mock.calls[0]!
    expect(path).toBe("/api/assignment?quizzId=quiz%26mode%3Dprivate")
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer example-manager")
  })
})

describe("assignment locale text", () => {
  const locales = ["de", "en", "es", "fr", "it", "zh"]
  const placeholders = (text: string) => Array.from(text.matchAll(/\{\{\s*(\w+)\s*\}\}/g), (match) => match[1]).sort()
  const readStrings = (locale: string, namespace: string, group = "assignments"): Record<string, string> => {
    const path = new URL(`../../../web/src/locales/${locale}/${namespace}.json`, import.meta.url)
    return JSON.parse(readFileSync(path, "utf8"))[group]
  }

  it.each([
    ["de", "Bestätigte Antworten sind gespeichert."],
    ["en", "Confirmed answers are saved."],
    ["es", "Las respuestas confirmadas se han guardado."],
    ["fr", "Les réponses confirmées sont enregistrées."],
    ["it", "Le risposte confermate sono state salvate."],
    ["zh", "已确认的答案已保存。"],
  ])("only promises confirmed answers are saved in %s", (locale, sentence) => {
    expect(readStrings(locale, "game").confirmLogoutHint).toContain(sentence)
  })

  it.each(locales)("omits obsolete assignment labels in %s", (locale) => {
    const game = readStrings(locale, "game")
    const errors = readStrings(locale, "errors", "assignment")
    expect(game).not.toHaveProperty("searchName")
    expect(game).not.toHaveProperty("pin")
    expect(errors).not.toHaveProperty("closed")
    expect(errors).not.toHaveProperty("notFound")
  })

  it.each(["manager", "game", "errors"])("has matching keys and placeholders in %s", (namespace) => {
    const source = readStrings("de", namespace)
    expect(Object.keys(source).length).toBeGreaterThan(0)
    for (const locale of locales) {
      const values = readStrings(locale, namespace)
      expect(Object.keys(values).sort()).toEqual(Object.keys(source).sort())
      for (const [key, value] of Object.entries(values)) {
        expect(value.trim(), `${locale}:${key}`).not.toBe("")
        expect(placeholders(value), `${locale}:${key}`).toEqual(placeholders(source[key]!))
        if (locale === "de") expect(value, key).not.toContain("ß")
      }
    }
  })
})
