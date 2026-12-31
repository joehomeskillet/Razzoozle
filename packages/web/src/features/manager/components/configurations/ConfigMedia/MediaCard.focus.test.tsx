import type { MediaMeta } from "@razzoozle/common/types/media"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import MediaCard from "./MediaCard"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

const media = (id: string, filename: string): MediaMeta => ({
  id,
  filename,
  url: `/media/questions/${id}.webp`,
  size: 2048,
  type: "image",
  category: "questions",
  source: "upload",
  uploadedAt: "2026-01-01T00:00:00.000Z",
})

const props = { onOpen: vi.fn(), handleCardSelect: () => () => {}, isSelected: false, multiple: false }

describe("media card keyboard structure", () => {
  it("uses one named control per tile, with checkbox semantics only during selection", () => {
    const item = media("alpha", "Alpha.png")
    const html = renderToStaticMarkup(<MediaCard {...props} item={item} />)
    expect(html).toContain('<article aria-label="Alpha"')
    expect(html).toContain('aria-label="manager:media.details · Alpha"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).not.toContain('role="checkbox"')
    const selected = renderToStaticMarkup(<MediaCard {...props} item={item} multiple isSelected />)
    expect(selected).toContain('role="checkbox"')
    expect(selected).toContain('aria-checked="true"')
    expect(selected).not.toContain("aria-pressed")
  })
})

it("names a card without the ID that the editor puts in front of an upload", () => {
  const html = renderToStaticMarkup(
    <MediaCard
      item={media("igel", "01a2aef4-d3ad-7634-8f0e-1b2c3d4e5f60-igel-9ce1f56a.webp")}
      {...props}
    />,
  )

  expect(html).toContain('<article aria-label="igel"')
  // The ID stays in the full file name only, not in what names the card.
  expect(html).toContain(">igel</span>")
  expect(html).not.toContain('aria-label="01a2aef4')
})

it("uses the audio format instead of an image and never exposes restricted titles", () => {
  const usage = [{ kind: "restricted" as const, quizId: "", quizTitle: "Private", questionIndex: 0, questionLabel: "" }]
  const item = { ...media("ansage", "ansage-a1b2c3d4.ogg"), usage, type: "audio" as const }
  const html = renderToStaticMarkup(<MediaCard {...props} item={item} />)
  expect(html).toContain('title="ansage-a1b2c3d4.ogg"')
  expect(html).toContain(">OGG<")
  expect(html).toContain("manager:media.usageBadge")
  expect(html).not.toContain("<img")
  expect(html).not.toContain("Private")
})
