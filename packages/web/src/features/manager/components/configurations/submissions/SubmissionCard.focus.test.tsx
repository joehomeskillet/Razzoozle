// Cancel removes itself together with the form it closes.
import type { SubmissionMeta } from "@razzoozle/common/types/submission"
import { act, useState } from "react"
import { afterEach, expect, it, vi } from "vitest"

import {
  button,
  cleanup,
  click,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { SubmissionCard } from "./SubmissionCard"

vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
)
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))

const submission = (id: string): SubmissionMeta => ({
  id, submittedBy: "Mia", submittedAt: "2026-12-24T10:00:00Z", status: "pending", question: "Alt?",
})
let openReject: (id: string) => void

const Cards = () => {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  openReject = setRejectingId
  const noop = () => () => {}

  return ["s1", "s2"].map((id) => (
    <SubmissionCard
      key={id}
      s={submission(id)}
      busy={false}
      previewId={null}
      editingId={editingId}
      editValue="Alt?"
      setEditValue={() => {}}
      approvingId={null}
      approveToCatalog={false}
      setApproveToCatalog={() => {}}
      rejectingId={rejectingId}
      rejectReason=""
      setRejectReason={() => {}}
      rejectCategory=""
      setRejectCategory={() => {}}
      quizzList={[]}
      fullById={() => undefined}
      recordById={() => undefined}
      handleOpenApprove={noop}
      handleApprove={noop}
      handleApproveToCatalog={noop}
      handleOpenEdit={(target) => () => setEditingId(target)}
      handleSaveEdit={noop}
      handleCancelEdit={() => setEditingId(null)}
      handleOpenReject={(target) => () => setRejectingId(target)}
      handleCancelReject={() => setRejectingId(null)}
      handleReject={noop}
      handleTogglePreview={noop}
    />
  ))
}

const focusedLabels: string[] = []
const mountCards = () => {
  setupDom()
  const create = document.createElement.bind(document)
  document.createElement = ((tag: string) => {
    const element = create(tag)
    element.focus = () => {
      const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))!
      const { id, children } = Reflect.get(element, key)
      focusedLabels.push(id ?? children?.props?.children ?? tag)
    }
    return element
  }) as typeof document.createElement
  render(<Cards />)
}

afterEach(() => {
  focusedLabels.length = 0
  cleanup()
})

it.each(["edit", "reject"])("returns the focus to the %s button after cancelling", (action) => {
  mountCards()
  click(button(`manager:submissions.${action}`))
  focusedLabels.length = 0
  click(button("common:cancel"))
  expect(focusedLabels).toEqual([`manager:submissions.${action}`])
})

it("leaves the focus alone when the form moves to another card", () => {
  mountCards()
  click(button("manager:submissions.reject"))
  focusedLabels.length = 0
  act(() => {
    // The browser focuses the other card's reason field while it mounts.
    Object.assign(document, { activeElement: document.createElement("textarea") })
    openReject("s2")
  })
  expect(focusedLabels).not.toContain("manager:submissions.reject")
})
