import type { SubmissionMeta } from "@razzoozle/common/types/submission"
import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import { SubmissionCard } from "./SubmissionCard"

vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
// The real dialog portals its content; keep trigger and confirm label visible.
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ trigger, confirmLabel }: { trigger: ReactNode; confirmLabel: string }) => (
    <>
      {trigger}
      <output>{confirmLabel}</output>
    </>
  ),
}))

const pending: SubmissionMeta = {
  id: "s1",
  submittedBy: "Mia",
  submittedAt: "2026-12-24T10:00:00Z",
  status: "pending",
  question: "Alt?",
}

const render = (overrides: Partial<ComponentProps<typeof SubmissionCard>>) => {
  const noop = () => () => {}
  return renderToStaticMarkup(
    <SubmissionCard
      s={pending}
      busy={false}
      previewId={null}
      editingId={null}
      editValue="Alt?"
      setEditValue={() => {}}
      approvingId={null}
      approveToCatalog={false}
      setApproveToCatalog={() => {}}
      rejectingId={null}
      rejectReason=""
      setRejectReason={() => {}}
      rejectCategory=""
      setRejectCategory={() => {}}
      quizzList={[{ id: "q1", subject: "Active quiz" }]}
      fullById={() => undefined}
      recordById={() => undefined}
      handleOpenApprove={noop}
      handleApprove={noop}
      handleApproveToCatalog={noop}
      handleOpenEdit={noop}
      handleSaveEdit={noop}
      handleCancelEdit={() => {}}
      handleOpenReject={noop}
      handleCancelReject={() => {}}
      handleReject={noop}
      handleTogglePreview={noop}
      {...overrides}
    />,
  )
}

/** Texts of the rendered buttons, in order. */
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, inner]) =>
    inner.replace(/<[^>]+>/g, ""),
  )

it("offers only preview, save and cancel while a draft is open", () => {
  const html = render({ editingId: "s1" })
  expect(buttons(html)).toEqual(["manager:submissions.preview", "common:save", "common:cancel"])
  expect(html.match(/bg-brand-primary/g)).toHaveLength(1)
})

it("shows a plain formula in the submission summary", () => {
  const html = render({ s: { ...pending, question: "Berechne \\(\\frac{3}{4}\\)" } })
  expect(html).toContain("Berechne 3/4")
  expect(html).not.toContain("\\frac")
})

it("blocks editing another card while a draft is open", () => {
  expect(render({ editingId: "s2" })).toMatch(
    /<button[^>]* disabled=""[^>]*><div[^>]*>manager:submissions.edit</,
  )
})

it("shows one reject button and names the confirmation after it", () => {
  const html = render({ rejectingId: "s1" })
  expect(buttons(html).filter((text) => text === "manager:submissions.reject")).toHaveLength(1)
  expect(html).toContain("<output>manager:submissions.reject</output>")
})

it("names the catalog confirmation differently from its checkbox", () => {
  const html = render({ approvingId: "s1", approveToCatalog: true })
  expect(buttons(html)).toContain("manager:catalog.saveToCatalog")
  expect(buttons(html)).not.toContain("manager:catalog.approveToCatalog")
})

it("shows no check mark on a quiz that has not been chosen", () => {
  const html = render({ approvingId: "s1" })
  expect(buttons(html)).toContain("Active quiz")
  expect(html).not.toContain("lucide-check")
  expect(html).not.toContain("truncate")
})
