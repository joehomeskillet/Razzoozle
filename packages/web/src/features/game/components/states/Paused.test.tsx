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

it("shows the card of the game worlds, without a button", () => {
  // Only the box around it differs, and the live region: a phone announces its screens itself.
  const card = (html: string) => html.replace(/^<div[^>]*>/, "").replace(' role="status"', "")
  const html = renderToStaticMarkup(<Paused />)
  expect(card(html)).toBe(card(renderToStaticMarkup(<ExperiencePauseNotice />)))
  expect(html).not.toContain("<button")
  expect(html).not.toContain('role="status"')
})
