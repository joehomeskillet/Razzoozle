// The two display buttons stand side by side in the host toolbar and show only
// their icon on phones, so the icons must differ (G04).
import deManager from "@razzoozle/web/locales/de/manager.json"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

const translateDe = (key: string) => {
  const path = key.replace(/^manager:/u, "").split(".")
  const value = path.reduce<unknown>(
    (acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined),
    deManager,
  )
  return typeof value === "string" ? value : key
}

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translateDe }),
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() }, isConnected: true }),
  useEvent: () => {},
}))

import DisplayControl from "../DisplayControl"
import DisplayStatusCard from "../DisplayStatusCard"

it("tells pairing and status of the displays apart by their icons", () => {
  const icons = [<DisplayControl key="pair" />, <DisplayStatusCard key="status" />].map(
    (trigger) => /lucide-[a-z-]+/u.exec(renderToStaticMarkup(trigger))?.[0],
  )

  expect(icons[0]).toBeDefined()
  expect(icons[1]).toBeDefined()
  expect(icons[0]).not.toBe(icons[1])
})

it("names pairing and status apart, not as Beamer and Beamer (n)", () => {
  const labels = [<DisplayControl key="pair" />, <DisplayStatusCard key="status" />].map(
    (trigger) => /aria-label="([^"]+)"/u.exec(renderToStaticMarkup(trigger))?.[1],
  )

  expect(labels[0]).toBe(deManager.satellite.title)
  expect(labels[1]).toBe(`${deManager.display.status.title} (0)`)
  expect(labels[1]?.startsWith(`${labels[0]} (`)).toBe(false)
})
