import { EVENTS } from "@razzoozle/common/constants"
import type { Submission } from "@razzoozle/common/types/submission"
import { act, type ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { acknowledge, mount, reply, resetHarness, sent, setConnected, toast } from "../testHarness"
import ConfigSubmissions from "./ConfigSubmissions"

const manager = EVENTS.MANAGER
const ui = vi.hoisted(() => ({
  entries: [] as Submission[], editor: undefined as Submission | undefined, quizz: [{ id: "q1", subject: "Geography" }],
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => {
  const { i18n } = await import("../testHarness")
  return { useTranslation: () => ({ ...i18n.useTranslation(), i18n: { language: "en" } }) }
})
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("../../console/workspace", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../console/workspace")>(),
  WorkspaceSplit: ({ children, detail }: { children: (_open: () => void) => ReactNode; detail: ReactNode }) =>
    <>{children(() => undefined)}{detail}</>,
  WorkspaceList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({
    submissions: ui.entries.map((s) => ({ ...s, version: s.version + 1, question: s.question.question })),
    quizz: ui.quizz,
  }),
}))
vi.mock("./ApproveTarget", async (importOriginal) => ({
  ...await importOriginal<typeof import("./ApproveTarget")>(),
  ApproveTarget: ({ onChange }: { onChange: (_id: string) => void }) => (
    <>
      <button data-testid="pick-quiz" onClick={() => onChange("q1")} />
      <button data-testid="pick-new-quiz" onClick={() => onChange("new:Rivers")} />
    </>
  ),
}))
vi.mock("./SubmissionEditDialog", () => ({
  SubmissionEditDialog: ({ submission }: { submission: Submission }) => {
    ui.editor = submission
    return null
  },
}))
vi.mock("./RejectMenu", () => ({
  RejectMenu: ({ onOpen, onReject }: { onOpen: (_opener: HTMLElement) => void; onReject: (_reason: string) => void }) =>
    <button data-testid="reject-unclear" onClick={(event) => {
      onOpen(event.currentTarget)
      onReject("Unclear wording")
    }} />,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? <button data-testid="confirm-change" onClick={onConfirm} /> : null,
}))

const entry = (index: number): Submission => ({
  id: `s${index}`, submittedBy: "Mia", submittedAt: "2026-12-24T10:00:00Z", status: "pending",
  version: 4, question: { question: `Question ${index}?`, answers: ["A", "B"], solutions: [0], time: 20, cooldown: 5 },
})

let root: DomElement
const walk = (node: DomElement): DomElement[] => [node, ...((node.children ?? []) as DomElement[]).flatMap(walk)]
const control = (testId: string) => {
  for (const node of walk(root)) {
    const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))
    if (!key) continue
    const props = Reflect.get(node, key) as {
      "data-testid"?: string
      "aria-label"?: string
      onClick?: (_event: { currentTarget: DomElement }) => void
      onChange?: () => void
      disabled?: boolean
      children?: ReactNode
    }
    if (props["data-testid"] === testId) return { node, props }
  }
  throw new Error(`Missing control ${testId}`)
}
const click = (id: string) => act(async () => {
  const { node, props } = control(id)
  expect(props.disabled).toBeFalsy()
  props.onClick?.({ currentTarget: node })
})

const open = async (count: number, loaded = true) => {
  ui.entries = Array.from({ length: count }, (_, index) => entry(index))
  root = await mount(<ConfigSubmissions />)
  const create = document.createElement.bind(document)
  document.createElement = ((tag: string) => Object.assign(create(tag), { focus: vi.fn() })) as typeof document.createElement
  for (const node of walk(root)) Object.assign(node, { focus: vi.fn() })
  Object.assign(document, { getElementById: () => null, querySelector: () => null })
  vi.stubGlobal("HTMLElement", root.constructor)
  if (loaded) await reply(manager.SUBMISSIONS_DATA, ui.entries)
}
afterEach(async () => {
  ui.editor = undefined
  ui.quizz.length = 1
  await resetHarness()
})

it("misclick_on_a_target_approves_nothing", async () => {
  await open(1)
  expect(() => control("submission-approve")).toThrow("Missing control")
  await click("pick-quiz")
  expect(control("submission-approve").props["aria-label"]).toBe("manager:submissions.editor.approve Geography")
  expect(sent(manager.APPROVE_SUBMISSION)).toEqual([])
})

it("ten_into_one_quiz_in_ten_clicks", async () => {
  await open(10)
  await click("pick-quiz")
  for (const [index, submission] of ui.entries.entries()) {
    await click("submission-approve")
    expect(sent(manager.APPROVE_SUBMISSION)[index]).toEqual({ id: submission.id, version: 4, quizzId: "q1" })
    expect(toast.success).toHaveBeenCalledTimes(index)
    await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 5 })
  }
  expect(sent(manager.APPROVE_SUBMISSION)).toHaveLength(10)
})

it("names a new quiz by its title until the config lists it", async () => {
  await open(3)
  await click("pick-new-quiz")
  const label = () => control("submission-approve").props["aria-label"]
  await click("submission-approve")
  await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 5, quizId: "q2" })
  expect(label()).toBe("manager:submissions.editor.approve Rivers")
  await click("submission-approve")
  await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 5 })
  expect(sent(manager.APPROVE_SUBMISSION)).toEqual([
    { id: "s0", version: 4, newQuizTitle: "Rivers" }, { id: "s1", version: 4, quizzId: "q2" },
  ])
  expect(label()).toBe("manager:submissions.editor.approve Rivers")

  ui.quizz.push({ id: "q2", subject: "Rivers and lakes" })
  await reply(manager.SUBMISSIONS_DATA, ui.entries)
  expect(label()).toBe("manager:submissions.editor.approve Rivers and lakes")
  await click("pick-quiz")
  expect(label()).toBe("manager:submissions.editor.approve Geography")
})

it("finds a proposal by words from its question and its author", async () => {
  await open(2)
  const search = (value: string) => act(async () => {
    const node = walk(root).find((element) => element.getAttribute?.("id") === "submissions-search")!
    const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))!
    ;(Reflect.get(node, key) as { onChange: (_event: object) => void }).onChange({ target: { value } })
  })
  await search("mía 1 question")
  expect(control("submission-row-s1")).toBeDefined()
  expect(() => control("submission-row-s0")).toThrow("Missing control")
  await search(" ")
  expect(control("submission-row-s0")).toBeDefined()
})

it("passes the full record and its version to the editor", async () => {
  await open(2)
  await click("submission-edit")
  expect(ui.editor).toEqual(ui.entries[0])
  await reply(manager.SUBMISSIONS_DATA, [{ ...entry(0), version: 6 }, entry(1)])
  expect(ui.editor).toEqual(ui.entries[0])
})

it.each(["approved", "rejected"] as const)("undo_brings_it_back (%s)", async (status) => {
  await open(2)
  if (status === "approved") await click("pick-quiz")
  await click(status === "approved" ? "submission-approve" : "reject-unclear")
  const decision = status === "approved" ? manager.APPROVE_SUBMISSION : manager.REJECT_SUBMISSION
  await acknowledge(decision, { ok: true, version: 6 })
  await click("submission-undo-s0")
  expect(sent(manager.REOPEN_SUBMISSION)).toEqual([{ id: "s0", version: 6 }])
  await acknowledge(manager.REOPEN_SUBMISSION, { ok: true, version: 7 })
  await reply(manager.SUBMISSIONS_DATA, [{ ...entry(0), version: 7 }, entry(1)])
  expect(() => control("submission-undo-s0")).toThrow("Missing control")
  expect(control("submission-row-s0")).toBeDefined()
})

it("offers to reopen only the proposal when the destination changed", async () => {
  await open(1)
  await click("pick-quiz")
  await click("submission-approve")
  await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 6 })
  await click("submission-undo-s0")
  await acknowledge(manager.REOPEN_SUBMISSION, { error: "errors:submission.targetChanged" })
  expect(sent(manager.REOPEN_SUBMISSION)).toEqual([{ id: "s0", version: 6 }])
  await click("confirm-change")
  expect(sent(manager.REOPEN_SUBMISSION)).toEqual([
    { id: "s0", version: 6 }, { id: "s0", version: 6, keepInTarget: true },
  ])
  await acknowledge(manager.REOPEN_SUBMISSION, { ok: true, version: 7 })
})

it.each([0, 1])("shows and retries a failed list with %s cached proposals", async (count) => {
  await open(count, false)
  const error = "errors:generic.description"
  const previewLoading = "manager:submissions.previewLabels.loading"
  const visible = (role: string, text: string) => walk(root).some((node) =>
    node.getAttribute?.("role") === role && Reflect.get(node, "textContent") === text)

  expect(visible("status", previewLoading)).toBe(count > 0)
  await reply(manager.SUBMISSION_ERROR, error)
  expect(visible("alert", error)).toBe(true)
  expect(visible("status", previewLoading)).toBe(false)
  expect(toast.error).not.toHaveBeenCalled()

  expect(walk(control("submission-list-retry").node)
    .some((node) => Reflect.get(node, "textContent") === "manager:assignments.retry")).toBe(true)
  await click("submission-list-retry")
  expect(sent(manager.LIST_SUBMISSIONS)).toEqual([undefined, undefined])
  expect(visible("alert", error)).toBe(true)
  await reply(manager.SUBMISSIONS_DATA, ui.entries)
  expect(visible("alert", error)).toBe(false)
  expect(() => control("submission-list-retry")).toThrow("Missing control")

  await setConnected(false)
  await setConnected(true)
  expect(sent(manager.LIST_SUBMISSIONS)).toEqual([undefined, undefined, undefined])
})

it("reports an acknowledged refusal only once", async () => {
  await open(1)
  await click("pick-quiz")
  await click("submission-approve")
  await acknowledge(manager.APPROVE_SUBMISSION, { error: "errors:submission.changed" })
  await reply(manager.SUBMISSION_ERROR, "errors:submission.changed")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("manager:submissions.decisionFailed")
})

it("reloads the full list once for a batch even when the last config follows the acknowledgement", async () => {
  await open(2)
  await click("submission-select-mode")
  await act(async () => control("submissions-select-all").props.onChange?.())
  await click("pick-quiz")
  await click("submission-approve")
  const shortApproved = (count: number) => ({ submissions: ui.entries.map(({ question, ...entry }, index) => ({
    ...entry, question: question.question,
    ...(index < count && { status: "approved", version: 5 }),
  })) })
  await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 5 })
  await reply(manager.CONFIG, shortApproved(1))
  expect(sent(manager.LIST_SUBMISSIONS)).toHaveLength(1)
  await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 5 })
  await reply(manager.CONFIG, shortApproved(2))
  expect(sent(manager.LIST_SUBMISSIONS)).toHaveLength(2)
  await reply(manager.CONFIG, { submissions: [...shortApproved(2).submissions, { id: "new", version: 0 }] })
  expect(sent(manager.LIST_SUBMISSIONS)).toHaveLength(3)
})

it("continues bulk approval after a failure and names the failed proposal", async () => {
  await open(3)
  await click("submission-select-mode")
  for (const id of ["s2", "s0", "s1"]) {
    await act(async () => control("submission-select-" + id).props.onChange?.())
  }
  await click("pick-quiz")
  await click("submission-approve")
  expect(sent(manager.APPROVE_SUBMISSION)).toEqual([{ id: "s0", version: 4, quizzId: "q1" }])
  await acknowledge(manager.APPROVE_SUBMISSION, { error: "errors:submission.changed" })
  expect(sent(manager.APPROVE_SUBMISSION)).toHaveLength(2)
  await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 6 })
  await acknowledge(manager.APPROVE_SUBMISSION, { ok: true, version: 6 })
  expect(sent(manager.APPROVE_SUBMISSION)).toEqual(ui.entries.map(({ id }) => ({ id, version: 4, quizzId: "q1" })))
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("manager:submissions.decisionFailed")
  expect(control("submission-select-s0")).toBeDefined()
})
