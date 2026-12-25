import { EVENTS } from "@razzoozle/common/constants"
import type { SubmissionMeta } from "@razzoozle/common/types/submission"
import type { ComponentProps, ReactNode } from "react"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { mount, reply, resetHarness, sent, setConnected, toast } from "../testHarness"
import ConfigSubmissions from "./ConfigSubmissions"
import type { SubmissionCard } from "./SubmissionCard"

const ui = vi.hoisted(() => ({
  submissions: [] as unknown[],
  quizz: [] as unknown[],
  empty: undefined as Record<string, unknown> | undefined,
  linkCard: false,
  card: undefined as unknown,
}))
const card = () => ui.card as ComponentProps<typeof SubmissionCard>

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ submissions: ui.submissions, quizz: ui.quizz }),
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: (props: Record<string, unknown>) => {
    ui.empty = props
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/FilterGroup", () => ({ default: () => null }))
vi.mock("./SubmitLinkCard", () => ({
  SubmitLinkCard: () => {
    ui.linkCard = true
    return null
  },
}))
vi.mock("./SubmissionCard", () => ({
  SubmissionCard: (props: unknown) => {
    ui.card = props
    return null
  },
}))
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))

const pending: SubmissionMeta = {
  id: "s1",
  submittedBy: "Mia",
  submittedAt: "2026-12-24T10:00:00Z",
  status: "pending",
  question: "Alt?",
}

afterEach(resetHarness)

it("offers the submit link instead of the catalog when nothing was submitted", async () => {
  ui.submissions = []
  await mount(<ConfigSubmissions />)
  expect(ui.empty).toMatchObject({ headline: "manager:submissions.emptyHeadline" })
  expect(ui.empty?.hint).toBeUndefined()
  expect(ui.empty?.action).toBeUndefined()
  expect(ui.linkCard).toBe(true)
})

it("offers only quizzes that are not archived for approval", async () => {
  ui.submissions = [pending]
  ui.quizz = [
    { id: "q1", subject: "Active" },
    { id: "q2", subject: "Old", archived: true },
  ]
  await mount(<ConfigSubmissions />)
  expect(card().quizzList).toEqual([{ id: "q1", subject: "Active" }])
})

it("keeps an open draft when another card is approved or rejected", async () => {
  ui.submissions = [pending]
  await mount(<ConfigSubmissions />)
  await act(async () => card().handleOpenEdit("s1", "Alt?")())
  await act(async () => card().setEditValue("Neu?"))
  await act(async () => card().handleOpenApprove("s2")())
  expect(card()).toMatchObject({ editingId: "s1", editValue: "Neu?", approvingId: "s2" })
  await act(async () => card().handleOpenReject("s2")())
  expect(card()).toMatchObject({ editingId: "s1", editValue: "Neu?", rejectingId: "s2" })
})

it("keeps the rejection reason and category when editing another submission", async () => {
  ui.submissions = [pending, { ...pending, id: "s2", question: "Zweite?" }]
  await mount(<ConfigSubmissions />)
  await act(async () => card().handleOpenReject("s1")())
  await act(async () => {
    card().setRejectReason("Quelle fehlt")
    card().setRejectCategory("history")
  })
  await act(async () => card().handleOpenEdit("s2", "Zweite?")())
  expect(card()).toMatchObject({
    editingId: "s2",
    rejectingId: "s1",
    rejectReason: "Quelle fehlt",
    rejectCategory: "history",
  })
})

it("closes the reject form when the same card is edited", async () => {
  ui.submissions = [pending]
  await mount(<ConfigSubmissions />)
  await act(async () => card().handleOpenReject("s1")())
  await act(async () => card().handleOpenEdit("s1", "Alt?")())
  expect(card()).toMatchObject({ editingId: "s1", rejectingId: null })
})

it("reports an approval only after the server's list shows it", async () => {
  ui.submissions = [pending]
  await mount(<ConfigSubmissions />)
  await act(async () => card().handleApprove("s1", "q1")())
  expect(sent(EVENTS.MANAGER.APPROVE_SUBMISSION)).toEqual([{ id: "s1", quizzId: "q1" }])
  expect(card().busy).toBe(true)
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.MANAGER.CONFIG, { submissions: [{ ...pending, status: "approved" }] })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:submissions.approved")
  expect(card().busy).toBe(false)
})

it.each([
  ["an error", () => reply(EVENTS.MANAGER.SUBMISSION_ERROR, "errors:submission.saveFailed")],
  ["a disconnect", () => setConnected(false)],
])("keeps the edited text after %s", async (_name, fail) => {
  ui.submissions = [pending]
  await mount(<ConfigSubmissions />)
  await reply(EVENTS.MANAGER.SUBMISSIONS_DATA, [
    { ...pending, question: { question: "Alt?", answers: ["A", "B"] } },
  ])
  await act(async () => card().handleOpenEdit("s1", "Alt?")())
  await act(async () => card().setEditValue("Neu?"))
  await act(async () => card().handleSaveEdit("s1")())
  await fail()

  expect(card()).toMatchObject({ busy: false, editingId: "s1", editValue: "Neu?" })
  expect(toast.error).toHaveBeenCalledOnce()
  expect(toast.success).not.toHaveBeenCalled()
})
