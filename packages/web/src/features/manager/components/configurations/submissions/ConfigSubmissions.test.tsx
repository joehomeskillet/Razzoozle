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
  selectTab: vi.fn(),
  emptyAction: undefined as { onClick: () => void } | undefined,
  card: undefined as unknown,
}))
const card = () => ui.card as ComponentProps<typeof SubmissionCard>

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ submissions: ui.submissions, quizz: [] }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => ui.selectTab,
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: (props: { action?: { onClick: () => void } }) => {
    ui.emptyAction = props.action
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/FilterGroup", () => ({ default: () => null }))
vi.mock("./SubmitLinkCard", () => ({ SubmitLinkCard: () => null }))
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

it("opens the catalog tab from the empty state", async () => {
  ui.submissions = []
  await mount(<ConfigSubmissions />)
  ui.emptyAction?.onClick()
  expect(ui.selectTab).toHaveBeenCalledExactlyOnceWith("catalog")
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
