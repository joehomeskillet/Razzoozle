import { EVENTS, WS_MAX_HTTP_BUFFER_BYTES } from "@razzoozle/common/constants"
import type { Quizz, QuizzMeta, QuizzWithId } from "@razzoozle/common/types/game"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { act, type ChangeEvent } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  mountHook,
  reconnect,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
  unmount,
} from "../testHarness"
import { useQuizzManager } from "./useQuizzManager"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
const quizz: QuizzMeta[] = []
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz }),
}))
vi.mock("./downloadQuizzJson", () => ({ downloadQuizzJson: vi.fn() }))

afterEach(resetHarness)

describe("Quizliste", () => {
  afterEach(() => {
    quizz.length = 0
    useManagerStore.setState({ username: null })
  })

  it('"bed kurs" findet "BED finden Kurs" und zählt nur passende Archivtreffer', async () => {
    quizz.push(
      { id: "a", subject: "BED finden Kurs" },
      { id: "b", subject: "Kurs" },
      { id: "c", subject: "Kurs-Béd", archived: true },
      { id: "d", subject: "BED", archived: true },
    )
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().setSearch("bed kurs"))
    expect(manager().activeQuizz).toEqual([quizz[0]])
    expect(manager().archivedQuizz).toEqual([quizz[2]])
    expect(manager().archiveHits).toBe(1)
    await act(async () => manager().setSearch("  "))
    expect(manager().archiveHits).toBe(0)
    expect(manager().archivedQuizz).toHaveLength(2)
  })

  it("sortiert standardmässig nach Bearbeitung, fehlende und ungültige Zeitangaben zuletzt", async () => {
    quizz.push(
      { id: "a", subject: "A" },
      { id: "b", subject: "B", updatedAt: "invalid" },
      { id: "c", subject: "C", updatedAt: "2026-12-21" },
      { id: "d", subject: "D", updatedAt: "2026-12-29" },
    )
    const manager = await mountHook(useQuizzManager)
    expect(manager().activeQuizz.map((quiz) => quiz.id)).toEqual(["d", "c", "a", "b"])
  })

  it("merkt die Sortierung je Konto auch über einen Neustart hinweg", async () => {
    const stored = new Map([["razzoozle_quiz_sort_v1:bea", "invalid"]])
    vi.stubGlobal("localStorage", { getItem: stored.get.bind(stored), setItem: stored.set.bind(stored) })
    useManagerStore.setState({ username: "ada" })
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().setSortKey("count-desc"))
    expect(stored.get("razzoozle_quiz_sort_v1:ada")).toBe("count-desc")
    await act(async () => useManagerStore.setState({ username: "bea" }))
    expect(manager().sortKey).toBe("updated-desc")
    await act(async () => manager().setSortKey("name-asc"))
    await unmount()
    useManagerStore.setState({ username: "ada" })
    const restored = await mountHook(useQuizzManager)
    expect(restored().sortKey).toBe("count-desc")
    await act(async () => useManagerStore.setState({ username: "bea" }))
    expect(restored().sortKey).toBe("name-asc")
  })

  it("sortiert auch bei gesperrtem Speicher", async () => {
    const blocked = () => { throw new Error("Storage blocked") }
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked })
    useManagerStore.setState({ username: "ada" })
    const manager = await mountHook(useQuizzManager)
    expect(manager().sortKey).toBe("updated-desc")
    await act(async () => manager().setSortKey("count-asc"))
    expect(manager().sortKey).toBe("count-asc")
  })
})

/** The file that the real export writes for a quiz. */
const exportFile = async (quizz: QuizzWithId) => {
  const { downloadQuizzJson } = await vi.importActual<
    typeof import("./downloadQuizzJson")
  >("./downloadQuizzJson")
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:quiz")
  vi.stubGlobal("document", {
    createElement: () => ({ click: vi.fn(), remove: vi.fn() }),
    body: { appendChild: vi.fn() },
  })
  downloadQuizzJson(quizz)
  const blob = createObjectURL.mock.calls[0][0] as Blob
  createObjectURL.mockRestore()
  return new File([blob], "quiz.json", { type: blob.type })
}

const importFile = async (
  manager: () => ReturnType<typeof useQuizzManager>,
  file: File,
) => {
  const input = { files: [file], value: file.name }
  await act(async () => manager().handleImport({
    target: input,
  } as unknown as ChangeEvent<HTMLInputElement>))
  return input
}

describe("quiz actions wait for the server", () => {
  const csvHeader = "question,answer1,answer2,correctIndex\n"
  const csvRow = "Wo ist Zürich?,Schweiz,Österreich,0"
  it.each([
    ["Windows-1252", new Uint8Array([...csvRow].map((char) => char.charCodeAt(0)))],
    ["UTF-8", new TextEncoder().encode(csvRow)],
    ["UTF-8 BOM", new TextEncoder().encode(`\uFEFF${csvHeader}${csvRow}`)],
    ["UTF-16LE BOM", new Uint8Array([255, 254, ...Buffer.from(csvHeader + csvRow, "utf16le")])],
    ["UTF-16BE BOM", new Uint8Array([254, 255, ...Buffer.from(csvHeader + csvRow, "utf16le").swap16()])],
  ])("imports a spreadsheet encoded as %s", async (encoding, row) => {
    const manager = await mountHook(useQuizzManager)
    const parts = encoding.endsWith("BOM") ? [row] : [csvHeader, row]
    await importFile(manager, new File(parts, "Geografie.csv", { type: "text/csv" }))

    expect(manager().importPreview?.quizz?.questions[0]).toMatchObject({
      question: "Wo ist Zürich?",
      answers: ["Schweiz", "Österreich"],
      time: 20,
      cooldown: 5,
    })
  })

  it("reports a duplicate only after its confirmation", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().setPendingDuplicate({ id: "a", subject: "A" }))
    await act(async () => manager().handleDuplicate())

    expect(sent(EVENTS.QUIZZ.DUPLICATE)).toEqual(["a"])
    expect(toast.success).not.toHaveBeenCalled()

    await reply(EVENTS.QUIZZ.DUPLICATE_SUCCESS, { id: "b", sourceId: "other" })
    expect(toast.success).not.toHaveBeenCalled()

    await reply(EVENTS.QUIZZ.DUPLICATE_SUCCESS, { id: "b", sourceId: "a" })
    expect(toast.success).toHaveBeenCalledWith("manager:quizz.duplicated")
  })

  it("shows the server error when a delete is refused", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().setPendingDelete({ id: "a", subject: "A" }))
    await act(async () => manager().handleDelete())
    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")

    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.notFound")
  })

  it("points to assignments even after another deletion in the batch failed", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().handleBulkDelete(["a", "b", "c"]))
    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
    await reply(EVENTS.QUIZZ.ERROR, "errors:assignments.hasAssignments")
    await reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "c" })

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "manager:bulk.resultSucceeded=1 · manager:bulk.resultFailed=2 · errors:assignments.hasAssignments",
    )
  })

  it("deletes one quiz at a time and counts the failures", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().handleBulkDelete(["a", "b", "c"]))
    expect(sent(EVENTS.QUIZZ.DELETE)).toEqual(["a"])

    await reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "a" })
    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
    expect(toast.error).not.toHaveBeenCalled()
    await reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "c" })

    expect(sent(EVENTS.QUIZZ.DELETE)).toEqual(["a", "b", "c"])
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "manager:bulk.resultSucceeded=2 · manager:bulk.resultFailed=1 · errors:quizz.notFound",
    )
  })

  it("fails the open actions on a disconnect and refuses new ones offline", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().handleBulkDelete(["a", "b"]))
    await setConnected(false)
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "manager:bulk.resultFailed=2 · errors:connection.interrupted",
    )

    await act(async () => manager().handleArchived("a", true))
    expect(sent(EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([])
    expect(toast.error).toHaveBeenLastCalledWith("errors:connection.offline")
  })

  it("does not export or restore twice while the first request is open", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => {
      manager().handleExport("a")
      manager().handleExport("a")
    })
    expect(manager().busy).toBe(true)

    await reply(EVENTS.QUIZZ.DATA, { id: "a", subject: "A", questions: [] })
    expect(sent(EVENTS.QUIZZ.GET)).toEqual(["a"])
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.exported")

    await act(async () => {
      manager().handleArchived("a", false)
      manager().handleArchived("a", false)
    })
    await reply(EVENTS.MANAGER.CONFIG, { quizz: [{ id: "a", archived: false }] })
    expect(sent(EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([
      { id: "a", archived: false },
    ])
  })

  it("fails when the server never answers", async () => {
    const manager = await mountHook(useQuizzManager)
    vi.useFakeTimers()
    await act(async () => manager().handleExport("a"))
    await act(async () => vi.advanceTimersByTime(8000))
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
  })

  it("reports archiving when the refreshed config carries the flag", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().handleArchived("a", true))
    await reply(EVENTS.MANAGER.CONFIG, { quizz: [{ id: "a", archived: false }] })
    expect(toast.success).not.toHaveBeenCalled()
    await reply(EVENTS.MANAGER.CONFIG, { quizz: [{ id: "a", archived: true }] })
    expect(toast.success).toHaveBeenCalledWith("manager:quizz.archivedToast")
  })

  it("finishes a bulk delete and reports its failures after the tab is left", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().handleBulkDelete(["a", "b", "c"]))
    await unmount()
    expect(sent(EVENTS.QUIZZ.DELETE)).toEqual(["a"])

    await reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "a" })
    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
    expect(sent(EVENTS.QUIZZ.DELETE)).toEqual(["a", "b", "c"])
    expect(toast.error).not.toHaveBeenCalled()

    await reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "c" })
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "manager:bulk.resultSucceeded=2 · manager:bulk.resultFailed=1 · errors:quizz.notFound",
    )
  })

  it("queues a new action behind the bulk delete of the previous visit", async () => {
    const before = await mountHook(useQuizzManager)
    await act(async () => before().handleBulkDelete(["a", "b"]))
    await unmount()
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().handleArchived("x", true))
    expect(sent(EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([])

    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
    await reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "b" })
    expect(sent(EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([{ id: "x", archived: true }])
    expect(toast.error).toHaveBeenCalledOnce()
  })

  it("retries a timed-out import on a new connection, where one reply confirms it", async () => {
    const quiz = (subject: string) =>
      new File(
        [`question,answer1,answer2,correctIndex\n${subject}?,Ja,Nein,0`],
        `${subject}.csv`,
        { type: "text/csv" },
      )
    const manager = await mountHook(useQuizzManager)
    await importFile(manager, quiz("A"))
    vi.useFakeTimers()
    await act(async () => manager().confirmImport())
    await act(async () => vi.advanceTimersByTime(8000))
    vi.useRealTimers()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
    expect(reconnect).not.toHaveBeenCalled()

    // A never answers. B must still settle from its first reply.
    await importFile(manager, quiz("B"))
    await act(async () => manager().confirmImport())
    expect(reconnect).toHaveBeenCalledOnce()
    expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)

    await setConnected(true)
    expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(2)
    expect(toast.success).not.toHaveBeenCalled()
    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "b" })
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.imported")
    expect(toast.error).toHaveBeenCalledOnce()
  })

  it("ignores replies that name another request", async () => {
    const manager = await mountHook(useQuizzManager)
    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nA?,Ja,Nein,0"], "A.csv", { type: "text/csv" }),
    )
    await act(async () => manager().confirmImport())
    await act(async () => manager().handleBulkDelete(["a"]))

    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "x", requestId: "foreign-id" })
    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict", "foreign-id")
    expect(sent(EVENTS.QUIZZ.DELETE)).toEqual([])
    expect(toast.success).not.toHaveBeenCalled()

    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "a" })
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.imported")

    // A delete carries no ID, so an error that names a request is not its own.
    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.conflict", "foreign-id")
    expect(toast.error).not.toHaveBeenCalled()
    await reply(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "a" })
    expect(toast.success).toHaveBeenLastCalledWith("manager:quizz.deleted")
  })

  it("retries the same timed-out import with the same requestId and content, settling on replay", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().setImportOpen(true))
    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nA?,Ja,Nein,0"], "A.csv", { type: "text/csv" }),
    )
    vi.useFakeTimers()
    await act(async () => manager().confirmImport())
    const [first] = sent(EVENTS.QUIZZ.SAVE) as (Quizz & { requestId?: string })[]
    expect(first.requestId).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(manager().importSaving).toBe(true)

    await act(async () => vi.advanceTimersByTime(8000))
    vi.useRealTimers()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
    expect(manager().importSaving).toBe(false)
    expect(manager().importOpen).toBe(true)
    expect(reconnect).not.toHaveBeenCalled()

    await act(async () => manager().confirmImport())
    expect(reconnect).toHaveBeenCalledOnce()
    expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)

    await setConnected(true)
    const savedPayloads = sent(EVENTS.QUIZZ.SAVE) as (Quizz & { requestId?: string })[]
    expect(savedPayloads).toHaveLength(2)
    expect(savedPayloads[1]).toEqual(first)

    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "a", requestId: first.requestId })
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:quizz.imported")
    expect(manager().importOpen).toBe(false)
    expect(manager().importPreview).toBeNull()
  })

  it("keeps the requestId when the dialog is closed and the same file is chosen again", async () => {
    const manager = await mountHook(useQuizzManager)
    const choose = () => importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nNochmal?,Ja,Nein,0"], "Nochmal.csv", { type: "text/csv" }),
    )
    await choose()
    vi.useFakeTimers()
    await act(async () => manager().confirmImport())
    await act(async () => vi.advanceTimersByTime(8000))
    vi.useRealTimers()

    await act(async () => manager().dismissImportPreview())
    await choose()
    await act(async () => manager().confirmImport())
    await setConnected(true)

    const [first, second] = sent(EVENTS.QUIZZ.SAVE) as (Quizz & { requestId: string })[]
    expect(second.requestId).toBe(first.requestId)
    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "nochmal", requestId: first.requestId })
  })

  it("forgets an unconfirmed import once another file is chosen or the save is confirmed", async () => {
    const manager = await mountHook(useQuizzManager)
    const choose = (subject: string) => importFile(
      manager,
      new File([`question,answer1,answer2,correctIndex\n${subject}?,Ja,Nein,0`], `${subject}.csv`, { type: "text/csv" }),
    )
    const ids = () => (sent(EVENTS.QUIZZ.SAVE) as { requestId: string }[]).map(({ requestId }) => requestId)

    await choose("Erste")
    vi.useFakeTimers()
    await act(async () => manager().confirmImport())
    await act(async () => vi.advanceTimersByTime(8000))
    vi.useRealTimers()

    await choose("Andere Datei")
    await choose("Erste")
    await act(async () => manager().confirmImport())
    await setConnected(true)
    expect(ids()).toHaveLength(2)
    expect(ids()[1]).not.toBe(ids()[0])

    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "erste", requestId: ids()[1] })
    await choose("Erste")
    await act(async () => manager().confirmImport())
    expect(ids()[2]).not.toBe(ids()[1])
    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "erste-2", requestId: ids()[2] })
  })

  it("blocks import while reading a replacement file and keeps the dialog locked while saving", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().setImportOpen(true))
    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nA?,Ja,Nein,0"], "A.csv", { type: "text/csv" }),
    )

    let releaseRead!: (buffer: ArrayBuffer) => void
    const slowFile = new File(["question,answer1,answer2,correctIndex\nB?,Ja,Nein,0"], "B.csv", { type: "text/csv" })
    vi.spyOn(slowFile, "arrayBuffer").mockImplementation(
      () => new Promise<ArrayBuffer>((resolve) => {
        releaseRead = resolve
      }),
    )

    let pendingRead!: Promise<void>
    await act(async () => {
      pendingRead = manager().handleImport({
        target: { files: [slowFile], value: slowFile.name },
      } as unknown as ChangeEvent<HTMLInputElement>)
    })
    expect(manager().importReading).toBe(true)
    expect(manager().importPreview?.subject).toBe("A")

    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])

    await act(async () => {
      releaseRead(new TextEncoder().encode("question,answer1,answer2,correctIndex\nB?,Ja,Nein,0").buffer)
      await pendingRead
    })
    expect(manager().importReading).toBe(false)
    expect(manager().importPreview?.subject).toBe("B")

    await act(async () => manager().confirmImport())
    expect(manager().importSaving).toBe(true)
    expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)

    // Title edits, dismissal, and replacement reads cannot change the in-flight save.
    await act(async () => {
      manager().setImportTitle("Verändert")
      manager().dismissImportPreview()
    })
    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nC?,Ja,Nein,0"], "C.csv", { type: "text/csv" }),
    )
    expect(manager().importOpen).toBe(true)
    expect(manager().importPreview?.subject).toBe("B")

    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave")
    expect(manager().importSaving).toBe(false)
    expect(manager().importOpen).toBe(true)

    await act(async () => manager().setImportTitle("B korrigiert"))
    expect(manager().importPreview?.subject).toBe("B korrigiert")
  })

  it("attaches a requestId to import saves and reports server refusals", async () => {
    const manager = await mountHook(useQuizzManager)
    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nA?,Ja,Nein,0"], "A.csv", { type: "text/csv" }),
    )
    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([
      expect.objectContaining({
        subject: "A",
        requestId: expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/),
      }),
    ])
    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave")
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.failedToSave")
  })

  it("sends what waited behind a timed-out action on the new connection", async () => {
    const manager = await mountHook(useQuizzManager)
    vi.useFakeTimers()
    await act(async () => manager().handleBulkDelete(["a", "b"]))
    await act(async () => manager().handleArchived("x", true))
    await act(async () => vi.advanceTimersByTime(8000))
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "manager:bulk.resultFailed=2 · errors:connection.timeout",
    )
    expect(sent(EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([])

    await setConnected(true)
    expect(sent(EVENTS.QUIZZ.DELETE)).toEqual(["a"])
    expect(sent(EVENTS.QUIZZ.SET_ARCHIVED)).toEqual([{ id: "x", archived: true }])
  })

  it("gives up when the new connection does not come", async () => {
    const manager = await mountHook(useQuizzManager)
    vi.useFakeTimers()
    await act(async () => manager().handleExport("a"))
    await act(async () => vi.advanceTimersByTime(8000))
    await act(async () => manager().handleExport("b"))
    await act(async () => vi.advanceTimersByTime(8000))
    expect(sent(EVENTS.QUIZZ.GET)).toEqual(["a"])
    expect(toast.error).toHaveBeenLastCalledWith("errors:connection.offline")
  })

  it("shows the actual file line when a JSON question has an unknown type", async () => {
    const manager = await mountHook(useQuizzManager)
    const question = {
      question: "Is Bern the capital?",
      answers: ["Yes", "No"],
      solutions: [0],
      cooldown: 5,
      time: 20,
    }
    const quiz = { subject: "Geografie", questions: [question, { ...question, type: "unknown" }] }
    await importFile(manager, new File([JSON.stringify(quiz, null, 2)], "quiz.json", { type: "application/json" }))

    expect(manager().importPreview?.errors).toContainEqual(expect.objectContaining({
      line: 16,
      message: "errors:quizz.invalidQuestionType",
    }))
    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
  })

  it("previews JSON with default times and saves an edited title only once", async () => {
    const manager = await mountHook(useQuizzManager)
    await importFile(manager, new File([
      '{"subject":"Old","questions":[{"question":"Ready?","answers":["Yes","No"],"solutions":[0]}]}',
    ], "quiz.json", { type: "application/json" }))

    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
    expect(manager().importPreview?.errors).toEqual([])
    await act(async () => manager().setImportTitle("New title"))
    await act(async () => {
      manager().confirmImport()
      manager().confirmImport()
    })
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([
      expect.objectContaining({
        subject: "New title",
        questions: [expect.objectContaining({ cooldown: 5, time: 20 })],
      }),
    ])
  })

  it("discards a file that finishes reading after the import dialog closes", async () => {
    const manager = await mountHook(useQuizzManager)
    const file = new File([csvHeader, csvRow], "Geografie.csv")
    await act(async () => {
      const pending = manager().handleImport({
        target: { files: [file], value: file.name },
      } as unknown as ChangeEvent<HTMLInputElement>)
      manager().dismissImportPreview()
      await pending
    })
    expect(manager().importPreview).toBeNull()
  })

  it.each([
    ["quiz.json", "application/json", 32 * 1024 * 1024],
    ["quiz.csv", "text/csv", 256 * 1024],
  ])("refuses an oversized %s unread and imports a small file next", async (name, type, limit) => {
    const manager = await mountHook(useQuizzManager)
    const file = new File([" ".repeat(limit + 1)], name, { type })
    const read = vi.spyOn(file, "arrayBuffer")
    const input = await importFile(manager, file)

    expect(read).not.toHaveBeenCalled()
    expect(manager().importError).toBe("manager:quizz.importTooLarge")
    expect(manager().importPreview).toBeNull()
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
    // Picking the same file again must fire another change event.
    expect(input.value).toBe("")

    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nA?,Ja,Nein,0"], "A.csv", { type: "text/csv" }),
    )
    expect(manager().importPreview?.quizz?.questions).toHaveLength(1)
    expect(manager().importError).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("keeps the cover when importing a quiz exported by the manager", async () => {
    const file = await exportFile({
      id: "a", subject: "Map", cover: "/media/questions/map.png",
      questions: [{ question: "Where?", answers: ["A", "B"], solutions: [0], cooldown: 5, time: 20 }],
    })
    const manager = await mountHook(useQuizzManager)
    await importFile(manager, file)
    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)[0]).toMatchObject({ subject: "Map", cover: "/media/questions/map.png" })
  })

  it("imports the export of the largest quiz that one socket frame can save", async () => {
    // Twelve one-character options: the tracked question whose export grows most.
    const question: Quizz["questions"][number] = {
      question: "Fill",
      type: "fill-blank",
      cooldown: 5,
      time: 20,
      segments: ["Hello ", "!"],
      slots: [{ options: "123456789abc".split(""), correctIndex: 0 }],
    }
    const frame = (quizz: Quizz) =>
      `42${JSON.stringify([EVENTS.QUIZZ.SAVE, { ...quizz, requestId: "0".repeat(36) }])}`
    const room = WS_MAX_HTTP_BUFFER_BYTES - frame({ subject: "Gross", questions: [] }).length
    const count = Math.floor(room / (JSON.stringify(question).length + 1))
    const quizz: Quizz = { subject: "Gross", questions: Array(count).fill(question) }
    const file = await exportFile({ id: "a", ...quizz })
    expect(file.size).toBeGreaterThan(2.5 * WS_MAX_HTTP_BUFFER_BYTES)

    const manager = await mountHook(useQuizzManager)
    await importFile(manager, file)
    await vi.waitFor(() => expect(manager().importPreview?.quizz).toBeTruthy(), 30_000)
    await act(async () => manager().confirmImport())
    await vi.waitFor(() => expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1), 30_000)

    // Compared as text: a diff of 60000 questions would stall the runner.
    const [{ requestId, ...saved }] = sent(EVENTS.QUIZZ.SAVE) as (Quizz & { requestId?: string })[]
    expect(requestId).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(saved.questions).toHaveLength(count)
    expect(JSON.stringify(saved) === JSON.stringify(quizz)).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  }, 60_000)

  it("previews a CSV and saves it only after the confirmation", async () => {
    const manager = await mountHook(useQuizzManager)
    await importFile(
      manager,
      new File(
        ['question;answer1;answer2;correctIndex\n"Ja; oder?";Ja;Nein;0\n;A;B;0'],
        "Geografie.csv",
        { type: "text/csv" },
      ),
    )

    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])
    expect(manager().importPreview?.errors).toEqual([
      { line: 3, message: "errors:quizz.questionEmpty", field: "" },
    ])

    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([
      expect.objectContaining({
        subject: "Geografie",
        questions: [expect.objectContaining({ question: "Ja; oder?", solutions: [0] })],
      }),
    ])
    expect(toast.success).not.toHaveBeenCalled()
    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "new" })
    expect(toast.success).toHaveBeenCalledWith("manager:quizz.imported")
  })

  it("saves corrected CSV questions even when no row was initially valid", async () => {
    const manager = await mountHook(useQuizzManager)
    await importFile(
      manager,
      new File(["Frage;Antwort 1;Antwort 2;Richtig\nEinzige?;Ja;Nein;5"], "Einzige.csv", { type: "text/csv" }),
    )

    expect(manager().importPreview?.quizz).toBeNull()
    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])

    const fixedQuestion: Quizz["questions"][number] = {
      question: "Einzige?",
      type: "choice",
      answers: ["Ja", "Nein"],
      solutions: [1],
      time: 20,
      cooldown: 5,
    }
    await act(async () => manager().confirmImport([]))
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([])

    await act(async () => manager().confirmImport([fixedQuestion]))
    expect(sent(EVENTS.QUIZZ.SAVE)).toEqual([
      expect.objectContaining({
        subject: "Einzige",
        questions: [fixedQuestion],
      }),
    ])
  })

  it("keeps the preview open and preserves edits when offline or when saving fails", async () => {
    const manager = await mountHook(useQuizzManager)
    await act(async () => manager().setImportOpen(true))
    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nA?,Ja,Nein,0"], "A.csv", { type: "text/csv" }),
    )
    await act(async () => manager().setImportTitle("Gerettet"))

    await setConnected(false)
    await act(async () => manager().confirmImport())
    expect(toast.error).toHaveBeenCalledWith("errors:connection.offline")
    expect(manager().importOpen).toBe(true)
    expect(manager().importPreview?.subject).toBe("Gerettet")

    await setConnected(true)
    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(1)
    expect(manager().importOpen).toBe(true)

    await reply(EVENTS.QUIZZ.ERROR, "errors:quizz.failedToSave")
    expect(toast.error).toHaveBeenCalledWith("errors:quizz.failedToSave")
    expect(manager().importOpen).toBe(true)
    expect(manager().importPreview?.subject).toBe("Gerettet")

    await act(async () => manager().confirmImport())
    expect(sent(EVENTS.QUIZZ.SAVE)).toHaveLength(2)
    expect(manager().importOpen).toBe(true)

    await reply(EVENTS.QUIZZ.SAVE_SUCCESS, { id: "saved" })
    expect(manager().importOpen).toBe(false)
    expect(manager().importPreview).toBeNull()
  })

  it("keeps the current preview when a replacement file is oversized or unreadable", async () => {
    const manager = await mountHook(useQuizzManager)
    await importFile(
      manager,
      new File(["question,answer1,answer2,correctIndex\nErste?,Ja,Nein,0"], "Erste.csv", { type: "text/csv" }),
    )
    await act(async () => manager().setImportTitle("Behalten"))
    const previousPreview = manager().importPreview

    await importFile(
      manager,
      new File([" ".repeat(256 * 1024 + 1)], "gross.csv", { type: "text/csv" }),
    )
    expect(manager().importError).toBe("manager:quizz.importTooLarge")
    expect(manager().importPreview).toBe(previousPreview)

    await importFile(
      manager,
      new File([new Uint8Array([0xff])], "kaputt.json", { type: "application/json" }),
    )
    expect(manager().importError).toBe("manager:quizz.readError")
    expect(manager().importPreview).toBe(previousPreview)
  })
})
