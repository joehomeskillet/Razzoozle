import type { MediaMeta } from "@razzoozle/common/types/media"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import MediaCard, { restoreMediaDialogFocus } from "./MediaCard"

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

const renderCards = () =>
  renderToStaticMarkup(
    <>
      <MediaCard
        item={media("alpha", "Alpha.png")}
        isSelected={false}
        handleCardSelect={() => () => {}}
        handleDelete={() => {}}
      />
      <MediaCard
        item={media("beta", "Beta.png")}
        isSelected
        handleCardSelect={() => () => {}}
        handleDelete={() => {}}
      />
    </>,
  )

describe("media card keyboard structure", () => {
  it("names two cards and keeps selection separate from their actions", () => {
    const html = renderCards()

    expect(html).toContain('<article aria-label="Alpha.png"')
    expect(html).toContain('<article aria-label="Beta.png"')
    expect(html).not.toContain('role="option"')
    expect(html).not.toContain("aria-selected")
    expect(html.match(/role="checkbox"/g)).toHaveLength(2)
    expect(html.match(/aria-label="manager:media.details"/g)).toHaveLength(2)
    expect(html.match(/aria-label="manager:media.delete"/g)).toHaveLength(2)
    expect(html).toContain('aria-checked="false"')
    expect(html).toContain('aria-checked="true"')
  })
})

it("names a card without the ID that the editor puts in front of an upload", () => {
  const html = renderToStaticMarkup(
    <MediaCard
      item={media("igel", "01a2aef4-d3ad-7634-8f0e-1b2c3d4e5f60-igel-9ce1f56a.webp")}
      isSelected={false}
      handleCardSelect={() => () => {}}
      handleDelete={() => {}}
    />,
  )

  expect(html).toContain('<article aria-label="igel-9ce1f56a.webp"')
  expect(html).not.toContain("01a2aef4")
})

describe("restoreMediaDialogFocus", () => {
  const trigger = (connected: boolean) => ({
    isConnected: connected,
    focus: vi.fn(),
  })

  it("returns focus to the opener that is still in the document", () => {
    const opener = trigger(true)
    const event = { preventDefault: vi.fn() }

    restoreMediaDialogFocus(opener as unknown as HTMLElement, event)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(opener.focus).toHaveBeenCalledOnce()
  })

  it("leaves the existing focus path when the opener is already gone", () => {
    const opener = trigger(false)
    const event = { preventDefault: vi.fn() }

    restoreMediaDialogFocus(opener as unknown as HTMLElement, event)

    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(opener.focus).not.toHaveBeenCalled()
  })
})
