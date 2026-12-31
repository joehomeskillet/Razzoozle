import { QUESTION_TYPES, UNSCORED_QUESTION_TYPES } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import { SubmissionDetail } from "./SubmissionDetail"
import { SubmissionQuestionView } from "./SubmissionQuestionView"

vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)

const render = (question: Partial<Question>) =>
  renderToStaticMarkup(
    <SubmissionQuestionView
      question={{ question: "Q?", cooldown: 5, time: 20, ...question } as Question}
    />,
  )

it.each(QUESTION_TYPES)("names the type %s like the editor does", (type) => {
  const entry = { id: "s1", submittedBy: "Mia", submittedAt: "", status: "pending", version: 0, question: "Q?" } as const
  const record = { ...entry, question: { type, question: entry.question, cooldown: 5, time: 20 } }
  const detail = renderToStaticMarkup(<SubmissionDetail row={{ entry, record }} count={0} actions={null} region={null} />)
  expect(detail).toContain(`>${TYPE_META_BY_ID[type].labelKey}<`)
})

it.each(UNSCORED_QUESTION_TYPES)("marks no solution for %s", (type) => {
  const html = render({ type, answers: ["A", "B"], solutions: [0] })
  expect(html).not.toContain("lucide-check")
  expect(html).not.toContain("status-online")
})

it("marks the solution of a scored question", () => {
  const html = render({ type: "choice", answers: ["A", "B"], solutions: [1] })
  expect(html.match(/lucide-check/g)).toHaveLength(1)
  expect(html.match(/bg-status-online-bg/g)).toHaveLength(1)
})

it("lists the building blocks of a sentence in order", () => {
  const html = render({ type: "sentence-builder", chunks: ["the", "quick"] })
  expect(html).toContain(">the<")
  expect(html.indexOf(">quick<")).toBeGreaterThan(html.indexOf(">the<"))
})

it("shows the completed sentence from a submission with unspaced segments", () => {
  const html = render({
    type: "fill-blank",
    segments: ["Die Bundesstadt heisst", "und liegt am Fluss (", ")."],
    slots: [{ options: ["Bern"], correctIndex: 0 }, { options: ["Aare"], correctIndex: 0 }],
  })
  expect(html).toContain("Die Bundesstadt heisst Bern und liegt am Fluss (Aare).")
})

it("uses the guest phone for public types and keeps the zone view for older questions", () => {
  const html = render({ type: "choice", media: { type: "image", url: "/media/fox.webp" } })
  expect(html).toContain('src="/party/editor"')
  expect(html).toContain('<img alt="Q?" src="/media/fox.webp"')
  expect(render({ type: "drop-pin" })).not.toContain("<iframe")
})
