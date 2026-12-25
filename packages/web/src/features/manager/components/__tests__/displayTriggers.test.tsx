// The two display buttons stand side by side in the host toolbar and show only
// their icon on phones, so the icons must differ (G04).
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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
