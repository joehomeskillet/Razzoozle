import { EVENTS } from "@razzoozle/common/constants"
import type { Submission, SubmissionDecisionAck } from "@razzoozle/common/types/submission"
import { createBrowserHistory, createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
import {
  button, choice, cleanup, click, emit, emitted, find, findAll, fire,
  hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
import { act, useState, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { SubmissionEditDialog } from "./SubmissionEditDialog"

const manager = EVENTS.MANAGER
const radix = vi.hoisted(() => ({
  onCloseAutoFocus: (_event: Event) => {},
}))

vi.mock("react-i18next", async () => (
  await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
).i18nMock)
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (
  await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
).socketContextMock)
vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({ children }: { children: ReactNode }) => children,
  Portal: ({ children }: { children: ReactNode }) => children,
  Overlay: () => null,
  Title: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  Content: ({
    children,
    onCloseAutoFocus,
  }: { children: ReactNode; onCloseAutoFocus: typeof radix.onCloseAutoFocus }) => {
    radix.onCloseAutoFocus = onCloseAutoFocus
    return <div role="dialog">{children}</div>
  },
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, onConfirm, onOpenChange, extraAction }: {
    open: boolean; onConfirm: () => void; onOpenChange?: (_open: boolean) => void
    extraAction?: { label: string; onClick: () => void }
  }) => open ? (
    <>
      <button onClick={() => onOpenChange?.(false)}>Keep draft</button>
      <button onClick={() => { onConfirm(); onOpenChange?.(false) }}>Discard draft</button>
      {extraAction && <button onClick={extraAction.onClick}>{extraAction.label}</button>}
    </>
  ) : null,
}))
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
}))
vi.mock("./ApproveTarget", async (original) => ({
  ...(await original<object>()),
  ApproveTarget: () => null,
}))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor/MathInput", () => ({
  MathInput: ({ text, onText, ...props }: {
    text: string; onText: (_value: string) => void; "data-testid"?: string
  }) => <input data-testid={props["data-testid"]} value={text} onChange={(event) => onText(event.target.value)} />,
}))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorTitle", () => ({
  default: () => {
    const { currentQuestion } = useQuizzEditor()
    return <output>{currentQuestion.question}</output>
  },
}))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}))

const submission: Submission = {
  id: "proposal",
  submittedAt: "2026-12-30",
  submittedBy: "Lena",
  status: "pending",
  version: 4,
  question: choice("Which? $5, $10 or \\(\\frac{1}{2}\\)?"),
  category: "science",
}
const onClose = vi.fn()
const focusOpener = vi.fn()
const opener = { focus: focusOpener } as unknown as HTMLElement
const APPROVE = "manager:submissions.editor.approve"
const SAVE = "common:save"
const VIEW = "manager:submissions.editor.viewLatest"
const SAVE_MINE = "manager:submissions.editor.saveMine"
const answer = () => find((p) => p["data-testid"] === "answer-input-1")
const change = (value: string) => perform(() => answer().onChange({ target: { value } }))

const show = (target = "quiz", proposal = submission, history = createMemoryHistory()) => {
  const block = vi.spyOn(history, "block")
  const router = createRouter({ routeTree: createRootRoute(), history, isServer: false })
  render(
    <RouterContextProvider router={router}>
      <ConfigProvider data={{ quizz: [{ id: "quiz", subject: "Quiz" }], submissions: [], results: [] }}>
        <SubmissionEditDialog submission={proposal} target={target} onTarget={vi.fn()} opener={opener} onClose={onClose} />
      </ConfigProvider>
    </RouterContextProvider>,
  )
  return block
}

const ack = (event: string, result: SubmissionDecisionAck) => act(async () => {
  const callback = emit.mock.calls.filter(([name]) => name === event).at(-1)?.[2]
  if (typeof callback !== "function") throw new Error(`Missing acknowledgement for ${event}`)
  callback(null, result)
})

const uploadPicture = async () => {
  vi.stubGlobal("FileReader", class {
    result = "data:image/png;base64,eA=="
    onload?: () => void
    readAsDataURL() { this.onload?.() }
  })
  const file = new File(["x"], "bild.png", { type: "image/png" })
  await act(async () => {
    find((p) => p.onPaste).onPaste({ clipboardData: { files: [file], types: ["Files"] }, preventDefault: vi.fn() })
  })
  const { filename } = emitted(EVENTS.MEDIA.UPLOAD).at(-1) as { filename: string }
  return `/media/questions/${filename.slice(0, -4)}-stored.webp`
}

beforeEach(() => {
  setupDom()
  vi.stubGlobal("self", window)
})
afterEach(cleanup)

it("protects a pending picture upload when approving or closing", async () => {
  const block = show()
  const url = await uploadPicture()
  expect(button(APPROVE).disabled).toBe(true)
  expect(block.mock.calls.at(-1)?.[0].enableBeforeUnload).toBe(true)
  click(button("common:close"))
  expect(onClose).not.toHaveBeenCalled()
  click(button("Keep draft"))

  fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
  expect(button(APPROVE).disabled).toBe(false)
  click(button(APPROVE))
  expect(emitted(manager.EDIT_SUBMISSION)).toEqual([expect.objectContaining({
    question: expect.objectContaining({ media: { type: "image", url } }),
  })])
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 5 })
  await ack(manager.APPROVE_SUBMISSION, { ok: true, version: 6 })
  expect(onClose).toHaveBeenCalledOnce()
})

it("does not approve after a save if an upload started while saving", async () => {
  show()
  change("Korrektur")
  click(button(APPROVE))
  const url = await uploadPicture()
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 5 })
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([])
  expect(onClose).not.toHaveBeenCalled()
  fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
  expect(button(APPROVE).disabled).toBe(false)
})

it("confirms browser Back and reload when there is a draft", async () => {
  const browser = Object.assign(new EventTarget(), {
    location: { pathname: "/proposals", search: "", hash: "" },
    history: {
      state: { __TSR_key: "/proposals", __TSR_index: 1 },
      length: 2,
      pushState: vi.fn(),
      replaceState: vi.fn(),
      go: (step: number) => {
        const pathname = step === -1 ? "/" : "/proposals"
        browser.location.pathname = pathname
        browser.history.state = { __TSR_key: pathname, __TSR_index: step === -1 ? 0 : 1 }
        browser.dispatchEvent(new Event("popstate"))
      },
    },
  })
  const history = createBrowserHistory({ window: browser })
  const reload = () => {
    const event = new Event("beforeunload", { cancelable: true })
    Object.defineProperty(event, "returnValue", { writable: true })
    return browser.dispatchEvent(event)
  }
  show("quiz", submission, history)
  expect(reload()).toBe(true)
  change("Bleibt")
  expect(reload()).toBe(false)
  await act(async () => { browser.history.go(-1) })
  await act(async () => { button("Keep draft").onClick() })
  expect(history.location.pathname).toBe("/proposals")
  expect(browser.location.pathname).toBe("/proposals")
  expect(answer().value).toBe("Bleibt")

  await act(async () => { browser.history.go(-1) })
  await act(async () => { button("Discard draft").onClick() })
  expect(history.location.pathname).toBe("/")
  history.destroy()
})

it("takes ten proposals into the same new quiz", async () => {
  const onTarget = vi.fn()
  const history = createMemoryHistory()
  const router = createRouter({ routeTree: createRootRoute(), history, isServer: false })
  const Batch = () => {
    const [target, setTarget] = useState("new:Sammelquiz")
    const [index, setIndex] = useState(0)
    const quizz = index ? [{ id: "batch-quiz", subject: "Sammelquiz" }] : []
    return (
      <ConfigProvider data={{ quizz, submissions: [], results: [] }}>
        {index < 10 && <SubmissionEditDialog submission={{ ...submission, id: `proposal-${index}` }}
          target={target} onTarget={(...next) => { onTarget(...next); setTarget(next[0]) }} opener={opener} onClose={() => setIndex(index + 1)} />}
      </ConfigProvider>
    )
  }
  render(<RouterContextProvider router={router}><Batch /></RouterContextProvider>)
  for (let index = 0; index < 10; index += 1) {
    expect(button(APPROVE).disabled).toBe(false)
    click(button(APPROVE))
    expect(emitted(manager.APPROVE_SUBMISSION).at(-1)).toEqual({
      id: `proposal-${index}`, version: 4,
      ...(index === 0 ? { newQuizTitle: "Sammelquiz" } : { quizzId: "batch-quiz" }),
    })
    await ack(manager.APPROVE_SUBMISSION, { ok: true, version: 5, ...(index === 0 && { quizId: "batch-quiz" }) })
  }
  // The list names the new quiz by this title until the config has it.
  expect(onTarget.mock.calls).toEqual([["batch-quiz", "Sammelquiz"]])
})

const conflictWith = async (latest?: Submission) => {
  change("Mein Entwurf")
  click(button(SAVE))
  await ack(manager.EDIT_SUBMISSION, { error: "errors:submission.changed" })
  if (latest) fire(manager.SUBMISSIONS_DATA, [latest])
}

it("leaves the editor mounted while an upload and a conflict overlap", async () => {
  show("quiz", {
    ...submission,
    question: {
      type: "drop-pin", question: "Wo?", time: 20, cooldown: 5, hotspotSpace: "image",
      hotspots: [{ x: 0.2, y: 0.2, w: 0.2, h: 0.2 }],
      media: { type: "image", url: "/media/questions/original.webp" },
    },
  })
  perform(() => find((p) => p["data-issue-path"] === "submittedBy").onChange({ target: { value: "Nina" } }))
  click(button(SAVE))
  await ack(manager.EDIT_SUBMISSION, { error: "errors:submission.changed" })
  click(button(VIEW))
  const url = await uploadPicture()
  fire(manager.SUBMISSIONS_DATA, [{ ...submission, version: 5, question: choice("Neu") }])
  expect(button(VIEW).disabled).toBe(true)
  fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
  expect(button(VIEW).disabled).toBe(true)
  click(button("quizz:dropPin.keepZones"))
  expect(hasText("Neu")).toBe(true)
  click(button("common:back"))
  click(button(SAVE_MINE))
  expect(emitted(manager.EDIT_SUBMISSION).at(-1)).toMatchObject({
    version: 5, question: { media: { type: "image", url } },
  })
})

it("only offers to overwrite the pending version that was displayed", async () => {
  show()
  const latest = { ...submission, version: 5, question: choice("Fassung fünf") }
  await conflictWith(latest)
  expect(button(SAVE_MINE).disabled).toBe(true)
  click(button(VIEW))
  fire(manager.SUBMISSIONS_DATA, [{ ...latest, version: 6, question: choice("Fassung sechs") }])
  expect(hasText("Fassung fünf")).toBe(true)
  click(button("common:back"))
  expect(button(SAVE_MINE).disabled).toBe(true)
  expect(answer().value).toBe("Mein Entwurf")
  click(button(VIEW))
  expect(hasText("Fassung sechs")).toBe(true)
  click(button("common:back"))
  expect(button(SAVE_MINE).disabled).toBe(false)
})

it("reports removal when the refreshed list no longer contains the proposal", async () => {
  show()
  await conflictWith()
  click(button(VIEW))
  expect(hasText("manager:submissions.editor.loadingLatest")).toBe(true)
  fire(manager.SUBMISSIONS_DATA, [])
  expect(hasText("manager:submissions.editor.deleted")).toBe(true)
  expect(hasText("manager:submissions.editor.loadingLatest")).toBe(false)
  expect(button(SAVE_MINE).disabled).toBe(true)
  expect(answer().value).toBe("Mein Entwurf")
})

it("failed_edit_never_approves", async () => {
  show()
  change("Korrektur")
  click(button(APPROVE))
  expect(emitted(manager.EDIT_SUBMISSION)).toHaveLength(1)
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([])
  fire(manager.SUBMISSION_ERROR, "errors:submission.saveFailed")
  await ack(manager.EDIT_SUBMISSION, { error: "errors:submission.saveFailed" })
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([])
  expect(answer().value).toBe("Korrektur")
  expect(findAll((p) => p.role === "alert" && p.children === "errors:submission.saveFailed")).toHaveLength(1)
  expect(onClose).not.toHaveBeenCalled()
})

it("a_success_reply_without_a_version_never_approves", async () => {
  show()
  change("Korrektur")
  click(button(APPROVE))
  await ack(manager.EDIT_SUBMISSION, { ok: true } as SubmissionDecisionAck)
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([])
  expect(answer().value).toBe("Korrektur")
  expect(hasText("errors:submission.saveFailed")).toBe(true)
})

it("only_an_answer_changed", async () => {
  show()
  change("Korrektur")
  click(button(SAVE))
  expect(emitted(manager.EDIT_SUBMISSION)).toEqual([expect.objectContaining({
    question: expect.objectContaining({ answers: ["a", "Korrektur"] }),
  })])
  fire(manager.CONFIG, { submissions: [{ ...submission, question: submission.question.question }] })
  expect(hasText("common:saving")).toBe(true)
  expect(hasText("manager:submissions.edited")).toBe(false)
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 5 })
  expect(button(SAVE).disabled).toBe(true)
  expect(hasText("manager:submissions.edited")).toBe(true)
})

it.each([
  ["quiz", { quizzId: "quiz" }],
  ["catalog", { toCatalog: true }],
] as const)("second_writer_between_save_and_approve (%s)", async (target, destination) => {
  show(target)
  change("Korrektur")
  click(button(APPROVE))
  const otherVersion = { ...submission, version: 6, question: choice("Fremde Fassung") }
  fire(manager.SUBMISSIONS_DATA, [otherVersion])
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 5 })
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([{ id: submission.id, version: 5, ...destination }])
  await ack(manager.APPROVE_SUBMISSION, { error: "errors:submission.changed" })
  expect(hasText("errors:submission.changed")).toBe(true)
  expect(answer().value).toBe("Korrektur")
  expect(onClose).not.toHaveBeenCalled()

  click(button("manager:submissions.editor.viewLatest"))
  expect(hasText("Fremde Fassung")).toBe(true)
  click(button("common:back"))
  expect(answer().value).toBe("Korrektur")
  click(button("manager:submissions.editor.saveMine"))
  expect(emitted(manager.EDIT_SUBMISSION).at(-1)).toMatchObject({
    version: 6,
    question: { answers: ["a", "Korrektur"] },
  })
  expect(emitted(manager.APPROVE_SUBMISSION)).toHaveLength(1)
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 7 })
})

it("decided_elsewhere_keeps_the_input", async () => {
  show()
  change("Bleibt")
  click(button(SAVE))
  await ack(manager.EDIT_SUBMISSION, { error: "errors:submission.notPending" })
  expect(hasText("errors:submission.notPending")).toBe(true)
  expect(answer().value).toBe("Bleibt")
  click(button("common:close"))
  expect(onClose).not.toHaveBeenCalled()
  click(button("Discard draft"))
  expect(onClose).toHaveBeenCalledOnce()
  const preventDefault = vi.fn()
  radix.onCloseAutoFocus({ preventDefault } as unknown as Event)
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(focusOpener).toHaveBeenCalledOnce()
})

it("opening_an_old_question_keeps_prices_and_formula_and_save_disabled", () => {
  show()
  expect(hasText(submission.question.question)).toBe(true)
  expect(button(SAVE).disabled).toBe(true)
  expect(emitted(manager.EDIT_SUBMISSION)).toEqual([])
})

it("an_unedited_legacy_proposal_is_approved_with_version_zero", async () => {
  const { version: _version, ...legacy } = submission
  show("quiz", legacy as Submission)
  click(button(APPROVE))
  expect(emitted(manager.EDIT_SUBMISSION)).toEqual([])
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([{ id: submission.id, version: 0, quizzId: "quiz" }])
  await ack(manager.APPROVE_SUBMISSION, { ok: true, version: 1 })
  expect(onClose).toHaveBeenCalledOnce()
})

it("a_late_save_acknowledgement_leaves_newer_edits_unsaved", async () => {
  show()
  change("Erste Korrektur")
  click(button(SAVE))
  change("Zweite Korrektur")
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 5 })
  expect(answer().value).toBe("Zweite Korrektur")
  expect(button(SAVE).disabled).toBe(false)
  click(button(SAVE))
  expect(emitted(manager.EDIT_SUBMISSION).at(-1)).toMatchObject({
    version: 5,
    question: { answers: ["a", "Zweite Korrektur"] },
  })
})

it("an_approval_waiting_for_save_does_not_take_over_an_older_draft", async () => {
  show()
  change("Erste Korrektur")
  click(button(APPROVE))
  change("Zweite Korrektur")
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 5 })
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([])
  expect(answer().value).toBe("Zweite Korrektur")
  expect(button(SAVE).disabled).toBe(false)
  expect(onClose).not.toHaveBeenCalled()
})

it("saving_category_and_removing_the_in_game_name_before_approval", async () => {
  show("catalog")
  perform(() => find((p) => p["data-issue-path"] === "category").onChange({ target: { value: "history" } }))
  perform(() => find((p) => p["data-issue-path"] === "submittedBy").onChange({ target: { value: "" } }))
  click(button(APPROVE))
  expect(emitted(manager.EDIT_SUBMISSION)).toEqual([{
    id: submission.id, version: 4, category: "history", submittedBy: null,
  }])
  await ack(manager.EDIT_SUBMISSION, { ok: true, version: 5 })
  expect(emitted(manager.APPROVE_SUBMISSION)).toEqual([{ id: submission.id, version: 5, toCatalog: true }])
  await ack(manager.APPROVE_SUBMISSION, { ok: true, version: 6 })
  expect(onClose).toHaveBeenCalledOnce()
})
