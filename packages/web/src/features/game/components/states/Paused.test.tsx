import type { ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import Paused from "./Paused"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

it("explains the pause instead of showing the server's technical reason", () => {
  const Screen = Paused as ComponentType<{ data: { reason: string } }>
  const html = renderToStaticMarkup(<Screen data={{ reason: "technical-reason" }} />)
  expect(html).toContain("game:pause.resumeHint")
  expect(html).not.toContain("technical-reason")
})
