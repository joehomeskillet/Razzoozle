import type { ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { ExperiencePauseNotice } from "../display/ExperiencePauseNotice"
import Paused from "./Paused"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

it("explains the pause instead of showing the server's technical reason", () => {
  const Screen = Paused as ComponentType<{ data: { reason: string } }>
  const html = renderToStaticMarkup(<Screen data={{ reason: "technical-reason" }} />)
  expect(html).toContain("game:pause.resumeHint")
  expect(html).not.toContain("technical-reason")
})

it("shows the same pause board over the running world without the host control", () => {
  const html = renderToStaticMarkup(<Paused />)
  expect(html).toContain("text-stage-hero")
  expect(html).not.toContain("bg-surface")
  const overlay = renderToStaticMarkup(<ExperiencePauseNotice overScene />)
  expect(overlay).toContain("text-stage-hero")
  expect(overlay).toContain("game:pause.resumeHint")
  expect(overlay).not.toContain("<button")
  expect(html).not.toContain("<button")
  expect(html).not.toContain('role="status"')
})
