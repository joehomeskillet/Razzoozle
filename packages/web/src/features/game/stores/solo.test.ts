// Unit tests for useSoloStore. The global fetch is stubbed per case, same
// pattern as features/theme/apply.test.ts.

import examples from "@razzoozle/common/contracts/assignment-examples.json"
import type { SoloQuestion } from "@razzoozle/common/types/game"
import { playerNameScalarLength } from "@razzoozle/common/validators/storedName"
import { soloScoreSubmitValidator } from "@razzoozle/common/validators/solo"
import { getSoloSubmitErrorContent } from "@razzoozle/web/features/game/components/solo/soloSubmitError"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SOLO_CHECK_ANSWER_TIMEOUT_MS, SOLO_LOAD_TIMEOUT_MS, SOLO_SCORE_TIMEOUT_MS, useSoloStore } from "./solo"

function makeQuestion(text: string): SoloQuestion {
  return {
    question: text,
    type: "choice",
    answers: ["A", "B"],
    time: 20,
    cooldown: 3,
  }
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// Free play answers this while the quiz is handed out as an assignment.
const assignmentOpen = () => {
  const { status, body } = examples.solo.errors.find(({ code }) => code === "assignment_open")!
  return new Response(body, { status })
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  useSoloStore.getState().reset()
})

describe("useSoloStore.finishGame", () => {
  it.each([true, false])("refreshes study access at the end of the run (%s)", async (studyAllowed) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ leaderboard: [], studyAllowed })))
    useSoloStore.setState({
      quizzId: "quiz",
      questions: [makeQuestion("Q1")],
      phase: "result",
      playerName: "Alex",
      studyAllowed: true,
    })
    useSoloStore.getState().nextQuestion()
    expect(useSoloStore.getState().studyAllowed).toBe(false)
    await useSoloStore.getState().finishGame("quiz")
    expect(useSoloStore.getState().studyAllowed).toBe(studyAllowed)
  })

  it("saves a two-scalar name and rejects one emoji before that name can start", async () => {
    // "😀" is two UTF-16 units and one Unicode scalar. The score rule matches Rust.
    expect(playerNameScalarLength("😀")).toBe(1)
    expect(soloScoreSubmitValidator.safeParse({ playerName: "😀", score: 1 }).success).toBe(false)
    expect(playerNameScalarLength("👍a")).toBe(2)
    expect(soloScoreSubmitValidator.parse({ playerName: "  👍a ", score: 3 }).playerName).toBe("👍a")

    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        leaderboard: [{ playerName: "👍a", score: 3, answeredAt: "2026-01-01T00:00:00Z" }],
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    useSoloStore.setState({
      quizzId: "quiz-emoji",
      mode: "ranked",
      phase: "finished",
      playerName: "👍a",
      totalPoints: 3,
      answers: [],
    })

    await useSoloStore.getState().finishGame("quiz-emoji")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new Headers(init.headers).get("X-Solo-Score-State")).toBe("2")
    const body = JSON.parse(init.body as string) as { playerName: string }
    expect(body.playerName).toBe("👍a")
    expect(playerNameScalarLength(body.playerName)).toBeGreaterThanOrEqual(2)
    expect(useSoloStore.getState().submitError).toBeNull()
  })

  it("never sends an assignmentId, which the server refuses", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      playerName: "Alex",
      totalPoints: 40,
      answers: [],
    })

    await useSoloStore.getState().finishGame("quizz-1")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(init.body as string) as Record<string, unknown>
    expect("assignmentId" in body).toBe(false)
  })

  it.each([
    ["\u0085Anna\u0085 ", "Anna"],
    [" \uFEFFAnna", "\uFEFFAnna"],
  ])("sends the name %j trimmed like the server", async (playerName, expected) => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({ playerName, mode: "ranked" })
    await useSoloStore.getState().finishGame("quizz-1")
    useSoloStore.setState({ playerName, mode: "practice" })
    await useSoloStore.getState().finishPractice("quizz-1")

    const names = (fetchMock.mock.calls as [string, RequestInit][]).map(
      ([, init]) => (JSON.parse(init.body as string) as { playerName: string }).playerName,
    )
    expect(names).toEqual([expected, expected])
  })

  it("sets a rejected submitError with reason deadline when the server responds 403 with a deadline message, and does not touch the leaderboard as if it succeeded", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => "Assignment deadline has passed",
    })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      playerName: "Alex",
      totalPoints: 40,
      answers: [],
    })

    await useSoloStore.getState().finishGame("quizz-1")

    expect(useSoloStore.getState().submitError).toEqual({
      kind: "rejected",
      reason: "deadline",
      status: 403,
    })
    expect(useSoloStore.getState().leaderboard).toEqual([])
  })

  it("keeps a 504 retryable when the body says upstream request deadline exceeded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("upstream request deadline exceeded", { status: 504 }),
      ),
    )

    useSoloStore.setState({
      quizzId: "quizz-1",
      playerName: "Alex",
      totalPoints: 40,
      answers: [],
    })

    await useSoloStore.getState().finishGame("quizz-1")

    const submitError = useSoloStore.getState().submitError
    expect(submitError).toEqual({
      kind: "rejected",
      reason: "deadline",
      status: 504,
    })
    if (submitError?.kind !== "rejected") throw new Error("expected a rejected score")
    expect(getSoloSubmitErrorContent(submitError)).toEqual({
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitRejectedOther",
      canRetry: true,
    })
  })

  it("sets a rejected submitError with reason attemptLimit when the server responds 403 with an attempt-limit message", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => "Maximum number of attempts reached",
    })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      playerName: "Alex",
      totalPoints: 40,
      answers: [],
    })

    await useSoloStore.getState().finishGame("quizz-1")

    expect(useSoloStore.getState().submitError).toEqual({
      kind: "rejected",
      reason: "attemptLimit",
      status: 403,
    })
  })

  it("preserves HTTP status on generic server rejections (429 vs 500)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => "Rate limit exceeded",
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: async () => "Failed to fetch leaderboard",
      })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      quizzId: "quizz-1",
      playerName: "Alex",
      totalPoints: 40,
      answers: [],
    })

    await useSoloStore.getState().finishGame("quizz-1")
    expect(useSoloStore.getState().submitError).toEqual({
      kind: "rejected",
      reason: "other",
      status: 429,
    })

    await useSoloStore.getState().finishGame("quizz-1")
    expect(useSoloStore.getState().submitError).toEqual({
      kind: "rejected",
      reason: "other",
      status: 500,
    })
  })

  it("aborts a hung score POST and retries the same answers with the same submissionId", async () => {
    vi.useFakeTimers()
    const answers = [
      {
        questionIndex: 0,
        correct: true,
        points: 100,
        achievements: [],
        answerId: 1,
      },
    ]
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        const signal = init?.signal
        const abort = () => {
          reject(new DOMException("The operation was aborted.", "AbortError"))
        }
        if (!signal) return
        if (signal.aborted) {
          abort()
          return
        }
        signal.addEventListener("abort", abort)
      })
    })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      quizzId: "quizz-1",
      playerName: "Alex",
      totalPoints: 100,
      answers,
      phase: "finished",
    })

    const pending = useSoloStore.getState().finishGame("quizz-1")
    expect(useSoloStore.getState().isSubmittingScore).toBe(true)
    await vi.advanceTimersByTimeAsync(SOLO_SCORE_TIMEOUT_MS)
    await pending

    expect(useSoloStore.getState().isSubmittingScore).toBe(false)
    expect(useSoloStore.getState().submitError).toEqual({ kind: "network" })
    expect(useSoloStore.getState().submissionId).toEqual(expect.any(String))
    expect(useSoloStore.getState().answers).toEqual(answers)

    const firstBody = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      submissionId: string
      answers: unknown
    }
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ leaderboard: [] }),
    })
    await useSoloStore.getState().finishGame("quizz-1")

    const retryBody = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string) as {
      submissionId: string
      answers: unknown
    }
    expect(retryBody.submissionId).toBe(firstBody.submissionId)
    expect(retryBody.answers).toEqual(firstBody.answers)
    expect(useSoloStore.getState().submitError).toBeNull()
  })

  it("sets a network submitError when the request throws, distinct from a server rejection", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network down"))
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      playerName: "Alex",
      totalPoints: 40,
      answers: [],
    })

    await useSoloStore.getState().finishGame("quizz-1")

    expect(useSoloStore.getState().submitError).toEqual({ kind: "network" })
  })

  it("ignores concurrent duplicate finishGame calls and allows retry after failure", async () => {
    const first = createDeferred<Response>()
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          leaderboard: [{ playerName: "Alex", score: 100, answeredAt: "2026-01-01T00:00:00Z" }],
        }),
      })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      quizzId: "quizz-1",
      playerName: "Alex",
      totalPoints: 100,
      answers: [],
    })

    const p1 = useSoloStore.getState().finishGame("quizz-1")
    const p2 = useSoloStore.getState().finishGame("quizz-1")

    // Second call while first is in-flight is ignored.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(useSoloStore.getState().isSubmittingScore).toBe(true)

    first.reject(new Error("offline"))
    await Promise.all([p1, p2])

    expect(useSoloStore.getState().isSubmittingScore).toBe(false)
    expect(useSoloStore.getState().submitError).toEqual({ kind: "network" })

    // Retry after failure succeeds and clears submitError.
    await useSoloStore.getState().finishGame("quizz-1")
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const ids = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).submissionId)
    expect(ids[0]).toEqual(expect.any(String))
    expect(ids[1]).toBe(ids[0])
    expect(useSoloStore.getState().submitError).toBeNull()
    expect(useSoloStore.getState().leaderboard).toHaveLength(1)

    useSoloStore.getState().reset()
    useSoloStore.setState({ playerName: "Alex" })
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ leaderboard: [] }) })
    await useSoloStore.getState().finishGame("quizz-1")
    expect(JSON.parse(fetchMock.mock.lastCall![1].body).submissionId).not.toBe(ids[0])
  })

  it("discards a late finishGame response after switching to another quiz", async () => {
    const deferred = createDeferred<Response>()
    const fetchMock = vi.fn().mockReturnValueOnce(deferred.promise)
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      quizzId: "quiz-a",
      playerName: "Alex",
      totalPoints: 500,
      answers: [],
    })

    const pendingFinish = useSoloStore.getState().finishGame("quiz-a")

    // Switch to quiz B before A's score POST settles.
    useSoloStore.getState().reset()
    useSoloStore.setState({ quizzId: "quiz-b", phase: "name" })

    deferred.resolve({
      ok: true,
      json: async () => ({
        leaderboard: [{ playerName: "Alex", score: 500, answeredAt: "2026-01-01T00:00:00Z" }],
      }),
    } as unknown as Response)
    await pendingFinish

    expect(useSoloStore.getState().quizzId).toBe("quiz-b")
    expect(useSoloStore.getState().leaderboard).toEqual([])
    expect(useSoloStore.getState().submitError).toBeNull()
  })

  it("treats a 200 OK response with invalid JSON body as succeeded without setting submitError", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected end of JSON input")
      },
    })
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      quizzId: "quizz-1",
      playerName: "Alex",
      totalPoints: 100,
      answers: [],
      submitError: { kind: "network" },
    })

    await useSoloStore.getState().finishGame("quizz-1")

    expect(useSoloStore.getState().submitError).toBeNull()
    expect(useSoloStore.getState().isSubmittingScore).toBe(false)
    expect(useSoloStore.getState().leaderboard).toEqual([])
  })
})

describe("useSoloStore pending score", () => {
  const scoreBody = (call: unknown[]) =>
    JSON.parse((call[1] as RequestInit).body as string) as Record<string, unknown>

  // The last sent result stays for display only.
  const unsentKeys = (storage: Map<string, string>) =>
    [...storage.keys()].filter((key) => !key.startsWith("razzoozle_solo_sent_result:"))

  // A reload keeps sessionStorage and starts with a fresh store module.
  async function reload() {
    vi.resetModules()
    return (await import("./solo")).useSoloStore
  }

  function stubPendingStorage(fetchMock: ReturnType<typeof vi.fn>) {
    const storage = new Map<string, string>()
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    })
    vi.stubGlobal("fetch", fetchMock)
    return storage
  }

  // Plays to the last result and on to "finished"; no score is sent yet.
  async function playToFinish(fetchMock: ReturnType<typeof vi.fn>) {
    const storage = stubPendingStorage(fetchMock)
    const store = await reload()
    store.setState({
      quizzId: "quiz-a",
      subject: "Quiz",
      questions: [makeQuestion("Q1")],
      phase: "question",
      playerName: "Alex",
      submissionId: "run-1",
    })
    store.setState({
      phase: "result",
      totalPoints: 700,
      answers: [{ questionIndex: 0, correct: true, points: 700, achievements: [], answerId: 1 }],
    })
    store.getState().nextQuestion()
    return { storage, store }
  }

  async function finishOffline(fetchMock: ReturnType<typeof vi.fn>) {
    const { storage, store } = await playToFinish(fetchMock)
    fetchMock.mockRejectedValueOnce(new Error("offline"))
    await store.getState().finishGame("quiz-a")
    expect(store.getState().submitError).toEqual({ kind: "network" })
    return storage
  }

  it("keeps a finished run when the page reloads before the first score request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ leaderboard: [] }))
    const { storage } = await playToFinish(fetchMock)

    const store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    expect(store.getState()).toMatchObject({ phase: "finished", playerName: "Alex", totalPoints: 700 })
    await store.getState().finishGame("quiz-a")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(scoreBody(fetchMock.mock.lastCall!)).toMatchObject({
      submissionId: "run-1", answers: [{ questionIndex: 0, answerId: 1 }],
    })
    expect(unsentKeys(storage)).toEqual([])
  })

  it.each(["\u0085".repeat(4), " 😀 ", "An\0na", "🌳".repeat(101)])(
    "sends a resumed run only after its refused name %j is corrected",
    async (playerName) => {
      const fetchMock = vi.fn()
      const { storage, store: played } = await playToFinish(fetchMock)
      const slot = "razzoozle_solo_progress:ranked:quiz-a"
      storage.set(slot, JSON.stringify({ ...JSON.parse(storage.get(slot)!), playerName }))
      played.getState().reset()

      let store = await reload()
      const { needsNameCorrection } = await import("./solo")
      expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
      expect(needsNameCorrection(store.getState())).toBe(true)
      await store.getState().finishGame("quiz-a")
      expect(fetchMock).not.toHaveBeenCalled()

      store.getState().setPlayerName("Anna")
      expect(needsNameCorrection(store.getState())).toBe(false)
      fetchMock.mockRejectedValueOnce(new Error("offline"))
      await store.getState().finishGame("quiz-a")

      // The correction survives another reload.
      store = await reload()
      expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
      fetchMock.mockResolvedValueOnce(Response.json({ leaderboard: [] }))
      await store.getState().finishGame("quiz-a")

      const bodies = fetchMock.mock.calls.map(scoreBody)
      expect(bodies[0]).toMatchObject({
        playerName: "Anna", submissionId: "run-1", answers: [{ questionIndex: 0, answerId: 1 }],
      })
      expect(bodies[1]).toEqual(bodies[0])
      expect(unsentKeys(storage)).toEqual([])
    },
  )

  it("keeps the finished run until the server answers if storage has no room for a second copy", async () => {
    const fetchMock = vi.fn()
    const { storage, store: played } = await playToFinish(fetchMock)
    window.sessionStorage.setItem = (key, value) => {
      if (!storage.has(key)) throw new DOMException("full", "QuotaExceededError")
      storage.set(key, value)
    }
    fetchMock.mockRejectedValueOnce(new Error("offline"))
    await played.getState().finishGame("quiz-a")
    played.getState().reset()

    fetchMock.mockResolvedValueOnce(Response.json({ leaderboard: [] }))
    const store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    await store.getState().finishGame("quiz-a")

    const bodies = fetchMock.mock.calls.map(scoreBody)
    expect(bodies[0]).toMatchObject({
      submissionId: "run-1", answers: [{ questionIndex: 0, answerId: 1 }],
    })
    expect(bodies[1]).toEqual(bodies[0])
    expect(unsentKeys(storage)).toEqual([])
  })

  it("keeps the only saved submission when a quiz switch cannot move it to the pending list", async () => {
    const fetchMock = vi.fn()
    const { storage, store: played } = await playToFinish(fetchMock)
    window.sessionStorage.setItem = (key, value) => {
      if (!storage.has(key)) throw new DOMException("full", "QuotaExceededError")
      storage.set(key, value)
    }
    fetchMock.mockRejectedValueOnce(new Error("offline"))
    await played.getState().finishGame("quiz-a")

    fetchMock.mockResolvedValueOnce(Response.json({ subject: "Other", questions: [makeQuestion("Q2")] }))
    await played.getState().loadQuiz("quiz-b")
    expect(played.getState()).toMatchObject({ phase: "name", quizzId: "quiz-b" })
    played.getState().startGame()
    played.getState().reset()

    const store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    expect(store.getState()).toMatchObject({ submissionId: "run-1", answers: [{ answerId: 1 }] })

    fetchMock.mockResolvedValueOnce(new Response("Deadline passed", { status: 403 }))
    await store.getState().finishGame("quiz-a")
    const reopened = await reload()
    expect(reopened.getState().resumePendingScore("quiz-a")).toBe(true)
    expect(reopened.getState()).toMatchObject({
      submissionId: "run-1",
      answers: [{ answerId: 1 }],
      submitError: { kind: "rejected", reason: "deadline", status: 403 },
    })
  })

  it.each(["result", "finished"])("never ranks a practice run reloaded from %s", async (phase) => {
    const fetchMock = vi.fn()
    const storage = stubPendingStorage(fetchMock)
    const practice = await reload()
    fetchMock
      .mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [makeQuestion("Q1")] }))
      .mockResolvedValueOnce(Response.json({ correct: true, points: 700 }))
    await practice.getState().loadQuiz("quiz-a", undefined, "practice")
    practice.getState().setPlayerName("Alex")
    practice.getState().startGame()
    await practice.getState().submitAnswer("quiz-a", { answerId: 1 })
    if (phase === "finished") practice.getState().nextQuestion()
    expect(practice.getState().phase).toBe(phase)
    expect(JSON.parse(storage.get("razzoozle_solo_progress:practice:quiz-a")!)).toMatchObject({ mode: "practice" })

    const ranked = await reload()
    expect(ranked.getState().resumePendingScore("quiz-a")).toBe(false)
    fetchMock.mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [makeQuestion("Q1")] }))
    await ranked.getState().loadQuiz("quiz-a")
    expect(ranked.getState()).toMatchObject({ phase: "name", playerName: "", answers: [] })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/quizz/quiz-a/solo", "/api/quizz/quiz-a/check-answer", "/api/quizz/quiz-a/solo",
    ])
  })

  it("does not auto-submit a legacy finished free-play snapshot with no mode", async () => {
    const fetchMock = vi.fn()
    const { storage } = await playToFinish(fetchMock)
    const key = "razzoozle_solo_progress:ranked:quiz-a"
    const { mode: _mode, ...legacy } = JSON.parse(storage.get(key)!)
    storage.delete(key)
    storage.set("razzoozle_solo_progress", JSON.stringify(legacy))

    expect((await reload()).getState().resumePendingScore("quiz-a")).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(["question", "finished"])("never turns an assignment run of 8.x (%s) into free play", async (phase) => {
    const fetchMock = vi.fn()
    const { storage } = await playToFinish(fetchMock)
    const key = "razzoozle_solo_progress:ranked:quiz-a"
    const slot = "razzoozle_solo_progress"
    storage.set(slot, JSON.stringify({ ...JSON.parse(storage.get(key)!), phase, assignmentId: "assign-1" }))
    storage.delete(key)

    const store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(false)
    fetchMock.mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [makeQuestion("Q1")] }))
    await store.getState().loadQuiz("quiz-a")
    expect(store.getState()).toMatchObject({ phase: "name", playerName: "", answers: [] })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/quizz/quiz-a/solo"])
    store.getState().startGame()
    expect([...storage.keys()]).toEqual([key])
    expect(JSON.parse(storage.get(key)!)).not.toHaveProperty("assignmentId")
  })

  describe("after the score has landed", () => {
    const leaderboard = [{ playerName: "Alex", score: 700, answeredAt: "2026-12-25" }]

    async function finishOnline(fetchMock: ReturnType<typeof vi.fn>) {
      const { storage, store } = await playToFinish(fetchMock)
      fetchMock.mockResolvedValueOnce(Response.json({ leaderboard, studyAllowed: true }))
      await store.getState().finishGame("quiz-a")
      expect(fetchMock).toHaveBeenCalledTimes(1)
      return { storage, store }
    }

    it("shows the result again without sending it twice", async () => {
      const fetchMock = vi.fn()
      const { store: played } = await finishOnline(fetchMock)

      const reopened = await reload()
      played.getState().reset({ keepProgress: true })
      for (const store of [reopened, played]) {
        expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
        expect(store.getState()).toMatchObject({
          phase: "finished", scoreSent: true, subject: "Quiz", playerName: "Alex", totalPoints: 700,
          answers: [{ questionIndex: 0, correct: true }], leaderboard, studyAllowed: true,
        })
        await store.getState().finishGame("quiz-a")
      }
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it("shows it only for its own quiz", async () => {
      await finishOnline(vi.fn())
      expect((await reload()).getState().resumePendingScore("quiz-b")).toBe(false)
    })

    it("forgets it when the next run starts and sends that run", async () => {
      const fetchMock = vi.fn()
      await finishOnline(fetchMock)
      const store = await reload()
      store.getState().resumePendingScore("quiz-a")

      fetchMock
        .mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [makeQuestion("Q1")] }))
        .mockResolvedValueOnce(Response.json({ correct: true, points: 900 }))
        .mockResolvedValueOnce(Response.json({ leaderboard: [] }))
      store.getState().reset()
      await store.getState().loadQuiz("quiz-a")
      expect((await reload()).getState().resumePendingScore("quiz-a")).toBe(false)

      store.getState().setPlayerName("Alex")
      store.getState().startGame()
      await store.getState().submitAnswer("quiz-a", { answerId: 1 })
      store.getState().nextQuestion()
      await store.getState().finishGame("quiz-a")
      expect(fetchMock).toHaveBeenCalledTimes(4)
      expect(scoreBody(fetchMock.mock.lastCall!).submissionId).not.toBe("run-1")
    })

    it("lets an unsent run go first", async () => {
      const fetchMock = vi.fn()
      const { store } = await finishOnline(fetchMock)
      store.setState({ phase: "result", submissionId: "run-2", totalPoints: 100, scoreSent: false })
      store.getState().nextQuestion()
      fetchMock.mockRejectedValueOnce(new Error("offline"))
      await store.getState().finishGame("quiz-a")

      const reopened = await reload()
      expect(reopened.getState().resumePendingScore("quiz-a")).toBe(true)
      expect(reopened.getState()).toMatchObject({ submissionId: "run-2", scoreSent: false })
    })
  })

  it("keeps every unsent run of the same quiz", async () => {
    const fetchMock = vi.fn()
    const storage = await finishOffline(fetchMock)

    let store = await reload()
    store.setState({
      quizzId: "quiz-a", questions: [makeQuestion("Q1")], phase: "result", submissionId: "run-2",
      playerName: "Alex",
    })
    store.getState().nextQuestion()
    fetchMock.mockRejectedValueOnce(new Error("offline"))
    await store.getState().finishGame("quiz-a")

    for (let run = 0; run < 2; run++) {
      fetchMock.mockResolvedValueOnce(Response.json({ leaderboard: [] }))
      store = await reload()
      expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
      await store.getState().finishGame("quiz-a")
    }

    expect(fetchMock.mock.calls.map((call) => scoreBody(call).submissionId))
      .toEqual(["run-1", "run-2", "run-1", "run-2"])
    expect(unsentKeys(storage)).toEqual([])
  })

  it("offers an unsent score again after a reload until the server confirms it", async () => {
    const fetchMock = vi.fn()
    const storage = await finishOffline(fetchMock)

    fetchMock.mockResolvedValueOnce(new Response("down", { status: 503 }))
    let store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    expect(store.getState()).toMatchObject({
      phase: "finished", playerName: "Alex", totalPoints: 700, subject: "Quiz",
    })
    await store.getState().finishGame("quiz-a")

    fetchMock.mockResolvedValueOnce(Response.json({ leaderboard: [] }))
    store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    await store.getState().finishGame("quiz-a")

    const bodies = fetchMock.mock.calls.map(scoreBody)
    expect(bodies[0]).toMatchObject({ submissionId: "run-1" })
    expect(bodies[1]).toEqual(bodies[0])
    expect(bodies[2]).toEqual(bodies[0])
    expect(unsentKeys(storage)).toEqual([])
    store = await reload()
    store.getState().resumePendingScore("quiz-a")
    await store.getState().finishGame("quiz-a")
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("keeps an in-flight score and lets replay discard it after a 500", async () => {
    const response = createDeferred<Response>()
    const fetchMock = vi.fn().mockReturnValueOnce(response.promise)
    const { store } = await playToFinish(fetchMock)

    const sending = store.getState().finishGame("quiz-a")
    store.getState().discardPendingScore()
    response.resolve(new Response("database not configured", { status: 500 }))
    await sending

    const reopened = await reload()
    expect(reopened.getState().resumePendingScore("quiz-a")).toBe(true)
    expect(reopened.getState()).toMatchObject({ submissionId: "run-1", answers: [{ answerId: 1 }] })

    store.getState().discardPendingScore()
    expect((await reload()).getState().resumePendingScore("quiz-a")).toBe(false)
  })

  it("keeps an unsent score for its own quiz", async () => {
    await finishOffline(vi.fn())

    expect((await reload()).getState().resumePendingScore("quiz-b")).toBe(false)
    expect((await reload()).getState().resumePendingScore("quiz-a")).toBe(true)
  })

  it("still names the assignment after a reload", async () => {
    const fetchMock = vi.fn()
    await finishOffline(fetchMock)
    fetchMock.mockResolvedValueOnce(assignmentOpen())
    let store = await reload()
    store.getState().resumePendingScore("quiz-a")
    await store.getState().finishGame("quiz-a")

    store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    expect(store.getState()).toMatchObject({
      phase: "finished", totalPoints: 700, error: "errors:assignments.assignment_open",
      submitError: { kind: "rejected", reason: "assignmentOpen", status: 403 },
    })
  })

  it("continues a newer run first and keeps a finally rejected score until discarded", async () => {
    const fetchMock = vi.fn()
    const storage = await finishOffline(fetchMock)

    let store = await reload()
    store.setState({
      quizzId: "quiz-a",
      questions: [makeQuestion("Q1"), makeQuestion("Q2")],
      phase: "result",
      answers: [{ questionIndex: 0, correct: false, points: 0, achievements: [] }],
    })
    expect(store.getState().resumePendingScore("quiz-a")).toBe(false)
    store.getState().reset()

    fetchMock.mockResolvedValueOnce(new Response("Maximum number of attempts reached", { status: 403 }))
    store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    await store.getState().finishGame("quiz-a")
    const rejection = { kind: "rejected", reason: "attemptLimit", status: 403 }
    expect(store.getState().submitError).toEqual(rejection)
    expect(store.getState().isSubmittingScore).toBe(false)

    store = await reload()
    expect(store.getState().resumePendingScore("quiz-a")).toBe(true)
    expect(store.getState()).toMatchObject({
      submissionId: "run-1", answers: [{ answerId: 1 }], submitError: rejection,
    })
    await store.getState().finishGame("quiz-a")
    expect(fetchMock).toHaveBeenCalledTimes(2)

    store.getState().discardPendingScore()
    expect(unsentKeys(storage)).toEqual([])
    expect((await reload()).getState().resumePendingScore("quiz-a")).toBe(false)
  })
})

describe("useSoloStore.loadQuiz stale-response guards", () => {
  it("does not let a late loadQuiz(A) response overwrite newer quiz B", async () => {
    const deferredA = createDeferred<Response>()
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(deferredA.promise)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          subject: "Subject B",
          questions: [makeQuestion("Question B")],
        }),
      })
    vi.stubGlobal("fetch", fetchMock)

    const loadA = useSoloStore.getState().loadQuiz("quiz-a")
    const loadB = useSoloStore.getState().loadQuiz("quiz-b")
    await loadB

    expect(useSoloStore.getState().quizzId).toBe("quiz-b")
    expect(useSoloStore.getState().subject).toBe("Subject B")
    expect(useSoloStore.getState().questions[0]?.question).toBe("Question B")
    expect(useSoloStore.getState().phase).toBe("name")

    // Now A resolves late — must be ignored completely.
    deferredA.resolve({
      ok: true,
      json: async () => ({
        subject: "Subject A",
        questions: [makeQuestion("Question A")],
      }),
    } as unknown as Response)
    await loadA

    expect(useSoloStore.getState().quizzId).toBe("quiz-b")
    expect(useSoloStore.getState().subject).toBe("Subject B")
    expect(useSoloStore.getState().questions[0]?.question).toBe("Question B")
    expect(useSoloStore.getState().phase).toBe("name")
  })

  it("does not let a late loadQuiz(A) failure overwrite newer quiz B with an error", async () => {
    const deferredA = createDeferred<Response>()
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(deferredA.promise)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          subject: "Subject B",
          questions: [makeQuestion("Question B")],
        }),
      })
    vi.stubGlobal("fetch", fetchMock)

    const loadA = useSoloStore.getState().loadQuiz("quiz-a")
    await useSoloStore.getState().loadQuiz("quiz-b")

    deferredA.reject(new Error("late failure"))
    await loadA

    expect(useSoloStore.getState().quizzId).toBe("quiz-b")
    expect(useSoloStore.getState().phase).toBe("name")
    expect(useSoloStore.getState().error).toBeNull()
  })

  it("ignores loadQuiz rejection when aborted via AbortController", async () => {
    const deferred = createDeferred<Response>()
    const fetchMock = vi.fn().mockReturnValueOnce(deferred.promise)
    vi.stubGlobal("fetch", fetchMock)

    const controller = new AbortController()
    const loadPromise = useSoloStore.getState().loadQuiz("quiz-a", controller.signal)
    controller.abort()
    deferred.reject(new DOMException("Aborted", "AbortError"))
    await loadPromise

    expect(useSoloStore.getState().error).toBeNull()
  })

  it.each([
    ["ranked", "no reply"], ["practice", "no reply"], ["ranked", "half a reply"], ["practice", "half a reply"],
  ] as const)("ends a %s load with %s and keeps the next try clean", async (mode, stage) => {
    vi.useFakeTimers()
    const late = createDeferred<unknown>()
    const quiz = (subject: string) => ({ subject, questions: [makeQuestion("Q1")] })
    const next = createDeferred<Response>()
    vi.stubGlobal("fetch", vi.fn()
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        // Like a browser: the signal ends the request as well as the reading of its body.
        const hung = new Promise((resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
          void late.promise.then(resolve)
        })
        return stage === "no reply" ? hung.then((body) => Response.json(body)) : Promise.resolve({ ok: true, json: () => hung })
      })
      .mockReturnValueOnce(next.promise))
    const store = useSoloStore.getState

    const loading = store().loadQuiz("quiz-a", undefined, mode)
    await vi.advanceTimersByTimeAsync(SOLO_LOAD_TIMEOUT_MS - 1)
    expect(store()).toMatchObject({ phase: "loading", error: null })
    await vi.advanceTimersByTimeAsync(1)
    expect(store()).toMatchObject({ phase: "idle", error: "errors:game.networkError" })
    await loading

    const again = store().loadQuiz("quiz-a", undefined, mode)
    late.resolve(quiz("Late"))
    await vi.advanceTimersByTimeAsync(0)
    expect(store()).toMatchObject({ phase: "loading", error: null })
    next.resolve(Response.json(quiz("Next")))
    await again
    // The time limit ends with the reply.
    await vi.advanceTimersByTimeAsync(SOLO_LOAD_TIMEOUT_MS)
    expect(store()).toMatchObject({ phase: "name", subject: "Next", error: null, mode })
  })
})

describe("useSoloStore while the quiz is handed out as an assignment", () => {
  it.each(["ranked", "practice"] as const)("names the reason when a %s run cannot load", async (mode) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(assignmentOpen()))
    await useSoloStore.getState().loadQuiz("quiz-a", undefined, mode)
    expect(useSoloStore.getState()).toMatchObject({ phase: "idle", error: "errors:assignments.assignment_open" })
  })

  it("keeps the general message for every other refusal", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Quiz not found", { status: 404 })))
    await useSoloStore.getState().loadQuiz("quiz-a")
    expect(useSoloStore.getState().error).toBe("errors:game.statusError")
  })

  it.each([["ranked", "finishGame"], ["practice", "finishPractice"]] as const)(
    "keeps the finished %s run on show",
    async (mode, finish) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(assignmentOpen()))
      const answers = [{ questionIndex: 0, correct: true, points: 700, achievements: [], answerId: 1 }]
      useSoloStore.setState({ quizzId: "quiz-a", mode, phase: "finished", playerName: "Alex", totalPoints: 700, answers })
      await useSoloStore.getState()[finish]("quiz-a")
      expect(useSoloStore.getState()).toMatchObject({
        phase: "finished", totalPoints: 700, answers, error: "errors:assignments.assignment_open",
      })
    },
  )

  it("tells the server who practises, so that the owner is let through", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ leaderboard: [] }))
    vi.stubGlobal("fetch", fetchMock)
    useManagerStore.setState({ token: "owner-token" })
    useSoloStore.setState({ quizzId: "quiz-a", mode: "practice", phase: "finished", playerName: "Alex" })
    await useSoloStore.getState().finishPractice("quiz-a")
    useManagerStore.setState({ token: null })
    expect(new Headers(fetchMock.mock.lastCall![1].headers).get("Authorization")).toBe("Bearer owner-token")
  })

  it("ignores the refusal of a practice run that was left meanwhile", async () => {
    const body = createDeferred<string>()
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403, text: () => body.promise }))
    useSoloStore.setState({ quizzId: "quiz-a", mode: "practice", phase: "finished", playerName: "Alex" })
    const sending = useSoloStore.getState().finishPractice("quiz-a")
    await Promise.resolve()
    useSoloStore.getState().reset()
    body.resolve("assignment_open")
    await sending
    expect(useSoloStore.getState().error).toBeNull()
  })
})

describe("useSoloStore.submitAnswer late-response and duplicate guards", () => {
  it("ignores a late submitAnswer(A) response after switching to quiz B", async () => {
    const deferredAnswer = createDeferred<Response>()
    const fetchMock = vi.fn().mockReturnValueOnce(deferredAnswer.promise)
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      quizzId: "quiz-a",
      phase: "answering",
      currentIndex: 0,
      questions: [makeQuestion("Q1")],
      answers: [],
      totalPoints: 0,
    })

    const submitPromise = useSoloStore
      .getState()
      .submitAnswer("quiz-a", { answerId: 0 })

    // Switch to quiz B before check-answer resolves.
    useSoloStore.getState().reset()
    useSoloStore.setState({
      quizzId: "quiz-b",
      phase: "name",
      questions: [makeQuestion("QB1")],
    })

    deferredAnswer.resolve({
      ok: true,
      json: async () => ({ correct: true, points: 900 }),
    } as unknown as Response)
    await submitPromise

    expect(useSoloStore.getState().quizzId).toBe("quiz-b")
    expect(useSoloStore.getState().phase).toBe("name")
    expect(useSoloStore.getState().totalPoints).toBe(0)
    expect(useSoloStore.getState().answers).toEqual([])
  })

  it("prevents duplicate check-answer requests for the same question", async () => {
    const deferred = createDeferred<Response>()
    const fetchMock = vi.fn().mockReturnValueOnce(deferred.promise)
    vi.stubGlobal("fetch", fetchMock)

    useSoloStore.setState({
      quizzId: "quiz-a",
      phase: "answering",
      currentIndex: 0,
      questions: [makeQuestion("Q1")],
      answers: [],
    })

    const p1 = useSoloStore.getState().submitAnswer("quiz-a", { answerId: 0 })
    const p2 = useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })

    expect(fetchMock).toHaveBeenCalledTimes(1)

    deferred.resolve({
      ok: true,
      json: async () => ({ correct: true, points: 500 }),
    } as unknown as Response)
    await Promise.all([p1, p2])

    expect(useSoloStore.getState().answers).toHaveLength(1)
    expect(useSoloStore.getState().totalPoints).toBe(500)
  })
})

describe("useSoloStore.submitAnswer trophies", () => {
  it.each([
    ["ranked", { sharpshooter: 1, streak_3: 1 }],
    ["practice", undefined],
  ] as const)("collects the badges of a %s answer once", async (mode, expected) => {
    const saved = new Map<string, string>()
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    })
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ correct: true, points: 1000, achievements: ["sharpshooter"] })))
    useSoloStore.setState({
      quizzId: "quiz-a", mode, phase: "answering", currentIndex: 0,
      questions: [makeQuestion("Q1")], answers: [], streak: 2,
    })

    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 0 })).toBe("scored")
    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 0 })).toBe("ignored")

    const stored = saved.get("rahoot_achievements")
    expect(stored && JSON.parse(stored)).toEqual(expected)
  })
})

describe("useSoloStore.submitAnswer check-answer transport failures", () => {
  function armStreak() {
    useSoloStore.setState({
      quizzId: "quiz-a",
      phase: "answering",
      currentIndex: 0,
      questions: [makeQuestion("Q1")],
      answers: [],
      streak: 4,
      totalPoints: 100,
      lastResult: null,
    })
  }

  it("keeps the entry unscored when check-answer throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
    armStreak()

    const outcome = await useSoloStore.getState().submitAnswer("quiz-a", { answerText: "Bern" })

    expect(outcome).toBe("retryable")
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering",
      streak: 4,
      totalPoints: 100,
      answers: [],
      lastResult: null,
    })
  })

  it("keeps the entry unscored on HTTP 5xx", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 })),
    )
    armStreak()

    const outcome = await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })

    expect(outcome).toBe("retryable")
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering",
      streak: 4,
      totalPoints: 100,
      answers: [],
      lastResult: null,
    })
  })

  it.each([
    ["an empty object", {}],
    ["null", null],
    ["no points", { correct: true }],
    ["points that are no number", { correct: true, points: "500" }],
    ["no verdict", { points: 500 }],
  ])("stores nothing from a reply with %s", async (_what, body) => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json(body))
      .mockResolvedValueOnce(Response.json({ correct: true, points: 500 })))
    armStreak()

    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })).toBe("retryable")
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering", streak: 4, totalPoints: 100, answers: [], lastResult: null,
    })
    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })).toBe("scored")
    expect(useSoloStore.getState()).toMatchObject({ phase: "result", totalPoints: 600 })
  })

  it.each([408, 429])("scores a right answer once after HTTP %i", async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn()
        .mockResolvedValueOnce(new Response("try later", { status }))
        .mockResolvedValueOnce(Response.json({ correct: true, points: 500 })),
    )
    armStreak()

    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })).toBe("retryable")
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering",
      streak: 4,
      totalPoints: 100,
      answers: [],
      lastResult: null,
    })

    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })).toBe("scored")
    expect(useSoloStore.getState()).toMatchObject({ phase: "result", streak: 5, totalPoints: 600 })
    expect(useSoloStore.getState().answers).toEqual([
      expect.objectContaining({ questionIndex: 0, correct: true, points: 500, answerId: 1 }),
    ])
  })

  it.each([
    ["another question", { submissionId: "run-1", questionIndex: 0 }],
    ["another run", { submissionId: "run-0", questionIndex: 1 }],
  ])("ignores an answer that was given for %s", async (_label, target) => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    useSoloStore.setState({
      quizzId: "quiz-a",
      submissionId: "run-1",
      phase: "question",
      currentIndex: 1,
      questions: [makeQuestion("Q1"), makeQuestion("Q2")],
      answers: [],
    })

    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 0 }, target)).toBe("ignored")
    expect(fetchMock).not.toHaveBeenCalled()
    expect(useSoloStore.getState()).toMatchObject({ phase: "question", answers: [] })
  })

  it.each([
    [400, "refused"], [422, "refused"], [403, "retryable"], [404, "retryable"],
  ])("never scores an answer the server refused with HTTP %i", async (status, outcome) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("refused", { status })))
    armStreak()

    // Only 400 and 422 are about the entry itself: another one can go through.
    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })).toBe(outcome)
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering", streak: 4, totalPoints: 100, answers: [], lastResult: null, error: null,
    })
  })

  it("stops without a verdict when the quiz is handed out as an assignment", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(assignmentOpen()))
    armStreak()

    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })).toBe("ignored")
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering", currentIndex: 0, streak: 4, totalPoints: 100, answers: [], lastResult: null,
      error: "errors:assignments.assignment_open",
    })
  })

  it("names the reason when the question is no longer in the quiz", async () => {
    const { status, body } = examples.checkAnswer.errors.find(({ code }) => code === "invalid_question_index")!
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status })))
    armStreak()

    expect(await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 1 })).toBe("ignored")
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering", currentIndex: 0, streak: 4, totalPoints: 100, answers: [], lastResult: null,
      error: "errors:game.quizChanged",
    })
  })

  it("aborts check-answer after 5s and does not score it", async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        signal = init?.signal ?? undefined
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"))
          })
        })
      }),
    )
    armStreak()

    const pending = useSoloStore.getState().submitAnswer("quiz-a", { answerText: "Bern" })
    await vi.advanceTimersByTimeAsync(SOLO_CHECK_ANSWER_TIMEOUT_MS - 1)
    expect(signal?.aborted).toBe(false)
    expect(useSoloStore.getState().answers).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    await expect(pending).resolves.toBe("retryable")

    expect(signal?.aborted).toBe(true)
    expect(useSoloStore.getState()).toMatchObject({
      phase: "answering",
      streak: 4,
      totalPoints: 100,
      answers: [],
      lastResult: null,
    })
  })
})

describe("useSoloStore answers", () => {
  function stubStorage() {
    const storage = new Map<string, string>()
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    })
  }

  it.each(["ranked", "practice"] as const)("continues a %s run after leaving the page", async (mode) => {
    stubStorage()
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [makeQuestion("Q1"), makeQuestion("Q2")] }))
      .mockResolvedValueOnce(Response.json({ correct: true, points: 1000 })))
    await useSoloStore.getState().loadQuiz("quiz-a", undefined, mode)
    useSoloStore.getState().setPlayerName("Alex")
    useSoloStore.getState().startGame()
    await useSoloStore.getState().submitAnswer("quiz-a", { answerId: 0 })
    useSoloStore.getState().nextQuestion()

    useSoloStore.getState().reset({ keepProgress: true })
    expect(useSoloStore.getState()).toMatchObject({ phase: "idle", totalPoints: 0, answers: [] })
    await useSoloStore.getState().loadQuiz("quiz-a", undefined, mode)
    expect(useSoloStore.getState()).toMatchObject({
      phase: "question", currentIndex: 1, totalPoints: 1000, playerName: "Alex", mode,
    })
  })

  it("keeps the zones of a missed pin over a reload", async () => {
    stubStorage()
    const dropPin = { imageUrl: "/map.png", hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }] }
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [makeQuestion("Q1")] }))
      .mockResolvedValueOnce(Response.json({ correct: false, points: 0, dropPin })))
    await useSoloStore.getState().loadQuiz("quiz-a")
    useSoloStore.getState().startGame()
    await useSoloStore.getState().submitAnswer("quiz-a", { answerText: '{"x":0.9,"y":0.9}' })
    useSoloStore.getState().reset({ keepProgress: true })
    await useSoloStore.getState().loadQuiz("quiz-a")
    expect(useSoloStore.getState()).toMatchObject({ phase: "result", lastResult: { correct: false, dropPin } })
  })

  it("remembers an unanswered question without telling the server", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ correct: false, points: 0 }))
    vi.stubGlobal("fetch", fetchMock)
    useSoloStore.setState({ quizzId: "quiz-a", phase: "answering", questions: [makeQuestion("Q1")] })
    await useSoloStore.getState().submitAnswer("quiz-a", { answerIds: [], missed: true })
    expect(JSON.parse(fetchMock.mock.lastCall![1].body)).toEqual({ questionIndex: 0, answerIds: [] })
    expect(useSoloStore.getState().answers).toMatchObject([{ questionIndex: 0, missed: true }])
  })
})

describe("useSoloStore.loadQuiz sessionStorage resume", () => {
  function stubSessionStorage() {
    const storageMap = new Map<string, string>()
    const sessionStorage = {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, value)
      },
      removeItem: (key: string) => {
        storageMap.delete(key)
      },
    }
    vi.stubGlobal("window", { sessionStorage })
    return { storageMap, sessionStorage }
  }

  it("keeps legacy practice and new ranked progress separate across a restart", async () => {
    const { sessionStorage } = stubSessionStorage()
    sessionStorage.setItem("razzoozle_solo_progress", JSON.stringify({
      quizzId: "quiz", mode: "practice", subject: "Practice",
      questions: [makeQuestion("Practice one"), makeQuestion("Practice two")],
      currentIndex: 0, phase: "result", playerName: "Alex", totalPoints: 1000, streak: 1,
      answers: [{ questionIndex: 0, correct: true, points: 1000, achievements: [], answerId: 0 }],
    }))
    const fetchMock = vi.fn().mockImplementation(async () => Response.json({
      subject: "Ranked", questions: [makeQuestion("Ranked one")],
    }))
    vi.stubGlobal("fetch", fetchMock)
    const store = () => useSoloStore.getState()

    await store().loadQuiz("quiz")
    store().startGame()
    store().reset()
    await store().loadQuiz("quiz", undefined, "practice")
    expect(store()).toMatchObject({ phase: "result", totalPoints: 1000, subject: "Practice" })
    store().nextQuestion()
    store().reset({ keepProgress: true })
    await store().loadQuiz("quiz")
    store().startGame()
    store().reset({ keepProgress: true })
    await store().loadQuiz("quiz", undefined, "practice")
    expect(store()).toMatchObject({ phase: "question", currentIndex: 1, subject: "Practice" })
    store().reset()
    await store().loadQuiz("quiz")
    expect(store()).toMatchObject({ phase: "question", currentIndex: 0, subject: "Ranked" })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each(["ranked", "practice"] as const)("rechecks an untouched %s start against the assignment lock", async (mode) => {
    stubSessionStorage()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [makeQuestion("Q1")] }))
      .mockResolvedValueOnce(assignmentOpen())
    vi.stubGlobal("fetch", fetchMock)
    await useSoloStore.getState().loadQuiz("quiz", undefined, mode)
    expect(useSoloStore.getState().phase).toBe("name")
    useSoloStore.getState().reset({ keepProgress: true })
    await useSoloStore.getState().loadQuiz("quiz", undefined, mode)
    expect(useSoloStore.getState()).toMatchObject({ phase: "idle", error: "errors:assignments.assignment_open" })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    {
      format: "pre-R3 item ids",
      question: {
        items: [{ id: "item-0", label: "Z" }, { id: "item-1", label: "A" }],
        shuffledItems: ["item-1", "item-0"],
      },
      savedIds: ["item-0", "item-1"],
      submittedIds: ["v0:item-0", "v0:item-1"],
    },
    {
      format: "interim R3 positions",
      question: { shuffledItems: [{ id: "1", label: "Z" }, { id: "0", label: "A" }] },
      savedIds: ["1", "0"],
      submittedIds: ["v1:1", "v1:0"],
    },
  ])("continues a saved sequencing round with $format", async ({ question, savedIds, submittedIds }) => {
    const { sessionStorage } = stubSessionStorage()
    sessionStorage.setItem("razzoozle_solo_progress", JSON.stringify({
      quizzId: "quiz-old",
      mode: "ranked",
      subject: "Quiz",
      questions: [{ ...makeQuestion("Order"), ...question, type: "sequencing" }],
      currentIndex: 0,
      phase: "result",
      playerName: "Alex",
      totalPoints: 1000,
      streak: 1,
      answers: [{
        questionIndex: 0, correct: true, points: 1000, answerText: JSON.stringify(savedIds),
      }],
    }))
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ leaderboard: [] }))
    vi.stubGlobal("fetch", fetchMock)

    await useSoloStore.getState().loadQuiz("quiz-old")
    expect(useSoloStore.getState().questions[0].shuffledItems?.map(({ id }) => id))
      .toEqual(expect.arrayContaining(submittedIds))
    useSoloStore.getState().nextQuestion()
    await useSoloStore.getState().finishGame("quiz-old")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const { answers } = JSON.parse(fetchMock.mock.lastCall![1].body)
    expect(JSON.parse(answers[0].answerText)).toEqual(submittedIds)
  })

  it.each([
    { correct: true, points: 750, achievements: ["sharpshooter"] },
    { correct: false, points: 0, correctAnswer: "A" },
    { correct: false, points: 0, partial: true, correctAnswer: "A" },
  ])("restores lastResult and lastAchievements when resuming phase=result after a reload (correct=$correct)", async (result) => {
    const { sessionStorage } = stubSessionStorage()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          subject: "Resume Quiz",
          questions: [makeQuestion("Q1"), makeQuestion("Q2")],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => result,
      })
    vi.stubGlobal("fetch", fetchMock)

    await useSoloStore.getState().loadQuiz("quiz-resume")
    useSoloStore.getState().startGame()
    await useSoloStore.getState().submitAnswer("quiz-resume", { answerId: result.correct ? 0 : 1 })

    expect(useSoloStore.getState().phase).toBe("result")
    const key = "razzoozle_solo_progress:ranked:quiz-resume"
    const savedRaw = sessionStorage.getItem(key)
    expect(savedRaw).not.toBeNull()

    // Simulate full page reload: clear in-memory store, restore sessionStorage snapshot, re-run loadQuiz.
    useSoloStore.getState().reset()
    sessionStorage.setItem(key, savedRaw!)

    await useSoloStore.getState().loadQuiz("quiz-resume")

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(useSoloStore.getState().phase).toBe("result")
    expect(useSoloStore.getState().lastResult).toEqual(result)
    expect(useSoloStore.getState().lastAchievements).toEqual(result.achievements ?? [])

    // Continuing after reload advances cleanly instead of hanging.
    useSoloStore.getState().nextQuestion()
    expect(useSoloStore.getState().phase).toBe("question")
    expect(useSoloStore.getState().currentIndex).toBe(1)
  })

  it("falls back to question phase if a persisted result snapshot lacks a matching answer", async () => {
    const { sessionStorage } = stubSessionStorage()
    sessionStorage.setItem(
      "razzoozle_solo_progress",
      JSON.stringify({
        quizzId: "quiz-corrupt",
        mode: "ranked",
        subject: "Broken Resume",
        questions: [makeQuestion("Q1")],
        currentIndex: 0,
        phase: "result",
        playerName: "Alex",
        totalPoints: 0,
        streak: 0,
        answers: [],
      }),
    )

    await useSoloStore.getState().loadQuiz("quiz-corrupt")

    expect(useSoloStore.getState().phase).toBe("question")
    expect(useSoloStore.getState().lastResult).toBeNull()
  })
})

describe("useSoloStore with several quizzes in one tab", () => {
  /** Lists its keys and refuses what does not fit, like a browser. */
  function stubStorage() {
    const storage = new Map<string, string>()
    const limit = { room: Infinity }
    const size = () => [...storage].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
    vi.stubGlobal("window", {
      sessionStorage: {
        get length() { return storage.size },
        key: (index: number) => [...storage.keys()][index] ?? null,
        getItem: (key: string) => storage.get(key) ?? null,
        removeItem: (key: string) => storage.delete(key),
        setItem: (key: string, value: string) => {
          const old = storage.has(key) ? key.length + storage.get(key)!.length : 0
          if (size() - old + key.length + value.length > limit.room) throw new DOMException("full", "QuotaExceededError")
          storage.set(key, value)
        },
      },
    })
    return { storage, limit, size }
  }

  const store = useSoloStore.getState
  const runs = (storage: Map<string, string>) =>
    [...storage.keys()].filter((key) => key.startsWith("razzoozle_solo_progress"))

  function stubServer(question = "Q") {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/check-answer")) return Response.json({ correct: true, points: 1000 })
      if (!url.endsWith("/solo")) throw new Error("offline")
      return Response.json({ subject: url.split("/")[3], questions: [makeQuestion(question), makeQuestion("Q2")] })
    })
    vi.stubGlobal("fetch", fetchMock)
    return fetchMock
  }

  /** Answers the first question and leaves the page on the second one. */
  async function play(quiz: string, mode: "ranked" | "practice" = "ranked") {
    vi.advanceTimersByTime(1000)
    await store().loadQuiz(quiz, undefined, mode)
    store().setPlayerName(`Player of ${quiz}`)
    store().startGame()
    expect(await store().submitAnswer(quiz, { answerId: 0 })).toBe("scored")
    store().nextQuestion()
    expect(store()).toMatchObject({ phase: "question", currentIndex: 1 })
    store().reset({ keepProgress: true })
  }

  async function expectRun(quiz: string, kept: boolean, mode: "ranked" | "practice" = "ranked") {
    await store().loadQuiz(quiz, undefined, mode)
    expect(store()).toMatchObject(kept
      ? { quizzId: quiz, subject: quiz, mode, phase: "question", currentIndex: 1, totalPoints: 1000, playerName: `Player of ${quiz}` }
      : { quizzId: quiz, phase: "name", currentIndex: 0, totalPoints: 0, answers: [] })
    store().reset({ keepProgress: true })
  }

  beforeEach(() => { vi.useFakeTimers() })

  it.each(["ranked", "practice"] as const)("keeps the %s run of a quiz while another one is played", async (mode) => {
    const { storage } = stubStorage()
    stubServer()
    await play("quiz-a", mode)
    await play("quiz-b", mode)
    await expectRun("quiz-a", true, mode)
    await expectRun("quiz-b", true, mode)

    // A run that is over goes, and only that one.
    await store().loadQuiz("quiz-b", undefined, mode)
    store().reset()
    expect(runs(storage)).toHaveLength(1)
    await expectRun("quiz-b", false, mode)
    await expectRun("quiz-a", true, mode)
  })

  it.each([
    ["ranked", "razzoozle_solo_progress"],
    ["practice", "razzoozle_solo_progress:practice"],
    ["practice", "razzoozle_solo_progress"],
  ] as const)("reads a %s run that an older release stored under %s", async (mode, slot) => {
    const { storage } = stubStorage()
    stubServer()
    storage.set(slot, JSON.stringify({
      quizzId: "quiz-a", mode, submissionId: "run-1", subject: "quiz-a", questions: [makeQuestion("Q"), makeQuestion("Q2")],
      currentIndex: 1, phase: "question", playerName: "Player of quiz-a", totalPoints: 1000, streak: 1,
      answers: [{ questionIndex: 0, correct: true, points: 1000, achievements: [], answerId: 0 }],
    }))
    await play("quiz-b", mode)
    await expectRun("quiz-a", true, mode)

    // There is one copy, so nothing comes back after the end.
    await store().loadQuiz("quiz-a", undefined, mode)
    store().beginAnswering()
    store().reset()
    await expectRun("quiz-a", false, mode)
    await expectRun("quiz-b", true, mode)
  })

  it("keeps a limited number of runs and lets the oldest go", async () => {
    const { storage } = stubStorage()
    stubServer()
    for (let quiz = 0; quiz < 30; quiz += 1) await play(`quiz-${quiz}`, quiz % 2 ? "practice" : "ranked")
    expect(runs(storage)).toHaveLength(10)
    await expectRun("quiz-29", true, "practice")
    await expectRun("quiz-20", true)
    await expectRun("quiz-18", false)
  })

  it("keeps a run when many quizzes are only opened", async () => {
    stubStorage()
    stubServer()
    await play("quiz-a")
    for (let quiz = 0; quiz < 30; quiz += 1) await expectRun(`quiz-${quiz}`, false)
    await expectRun("quiz-a", true)
  })

  it("makes room for the current run when the storage is full", async () => {
    const { limit, size } = stubStorage()
    stubServer()
    await play("quiz-a")
    await play("quiz-b")
    limit.room = size() + 100
    await play("quiz-c")
    await expectRun("quiz-c", true)
    await expectRun("quiz-b", true)
    await expectRun("quiz-a", false)
  })

  it("plays on without a copy when nothing makes enough room", async () => {
    const { limit, size } = stubStorage()
    stubServer()
    await play("quiz-a")
    await play("quiz-b")
    limit.room = size() + 100
    stubServer("Long ".repeat(1000))
    await play("quiz-c")
    await expectRun("quiz-c", false)
    stubServer()
    await expectRun("quiz-a", true)
    await expectRun("quiz-b", true)
  })

  it("keeps all runs at the limit when the next one does not fit in any case", async () => {
    const { storage, limit, size } = stubStorage()
    stubServer()
    for (let quiz = 0; quiz < 10; quiz += 1) await play(`quiz-${quiz}`)
    limit.room = size() + 100
    const before = new Map(storage)
    stubServer("Long ".repeat(5000))
    await play("quiz-long")
    expect(new Map([...storage].sort())).toEqual(new Map([...before].sort()))
    stubServer()
    await expectRun("quiz-0", true)
  })

  it("never drops a score that is not sent yet", async () => {
    const { storage, limit, size } = stubStorage()
    stubServer()
    await play("quiz-a")
    await store().loadQuiz("quiz-a")
    await store().submitAnswer("quiz-a", { answerId: 0 })
    store().nextQuestion()
    // No room for the list of unsent scores: the run itself is the only copy.
    limit.room = size() + 50
    await store().finishGame("quiz-a")
    expect(store()).toMatchObject({ phase: "finished", submitError: { kind: "network" } })
    expect([...storage.keys()].filter((key) => key.includes("pending"))).toEqual([])
    store().reset()

    limit.room = Infinity
    for (let quiz = 0; quiz < 15; quiz += 1) await play(`quiz-${quiz}`)
    expect(store().resumePendingScore("quiz-a")).toBe(true)
    expect(store()).toMatchObject({ phase: "finished", totalPoints: 2000, playerName: "Player of quiz-a" })
  })
})

describe("useSoloStore questions that do not count", () => {
  it("leaves the streak alone, like the live game", async () => {
    const replies = [
      { correct: true, points: 1000 },
      { correct: true, points: 1000 },
      { correct: true, points: 0, practice: true },
      { correct: false, points: 0, practice: true },
      { correct: false, points: 0, poll: true },
      { correct: true, points: 1000 },
      { correct: true, points: 0, practice: true },
    ]
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(replies[useSoloStore.getState().currentIndex])))
    useSoloStore.setState({ quizzId: "quiz", questions: replies.map((_, index) => makeQuestion(String(index))) })
    const seen: unknown[] = []
    for (let index = 0; index < replies.length; index += 1) {
      useSoloStore.setState({ currentIndex: index, phase: "answering" })
      await useSoloStore.getState().submitAnswer("quiz", { answerId: 0 })
      const { streak, lastAchievements } = useSoloStore.getState()
      seen.push([streak, lastAchievements])
    }
    expect(seen).toEqual([[1, []], [2, []], [2, []], [2, []], [2, []], [3, ["streak_3"]], [3, []]])
    expect(useSoloStore.getState().answers.map(({ practice }) => practice === true))
      .toEqual(replies.map(({ practice }) => practice === true))
  })
})

describe("useSoloStore streak trophies", () => {
  it("five correct answers in a row unlock streak_5 and nothing else", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ correct: true, points: 100 })))
    useSoloStore.setState({
      quizzId: "quiz",
      mode: "practice",
      questions: ["1", "2", "3", "4", "5"].map(makeQuestion),
    })
    const unlocked: string[][] = []

    for (let index = 0; index < 5; index++) {
      useSoloStore.setState({ currentIndex: index, phase: "answering" })
      await useSoloStore.getState().submitAnswer("quiz", { answerId: 0 })
      unlocked.push(useSoloStore.getState().lastAchievements)
    }

    expect(unlocked[4]).toEqual(["streak_5"])
  })
})
