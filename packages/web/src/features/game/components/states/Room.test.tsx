import type { Player } from "@razzoozle/common/types/game"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import Room, { LOBBY_SLOTS } from "./Room"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: vi.fn(),
  useSocket: () => ({ socket: { emit: vi.fn() } }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@razzoozle/web/features/game/stores/manager", async (importOriginal) => {
  const { useManagerStore: store } = await importOriginal<
    typeof import("@razzoozle/web/features/game/stores/manager")
  >()
  return {
    useManagerStore: Object.assign(
      (select = (state: ReturnType<typeof store.getState>) => state) =>
        select(store.getState()),
      store,
    ),
  }
})

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: {} }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ tween: () => ({}) }),
}))

vi.mock("@razzoozle/web/hooks/useOnClickOutside", () => ({
  useOnClickOutside: vi.fn(),
}))

vi.mock("@razzoozle/web/components/QRCode", () => ({
  default: ({ size, value }: { size: number; value: string }) => (
    <div data-testid="qr-code" data-size={size} data-value={value} />
  ),
}))

const WAITING_TEXT_KEY = "game:waitingForPlayers"

const makePlayer = (index: number): Player => ({
  id: `player-${index}`,
  clientId: `client-${index}`,
  username: `Kid ${index}`,
  points: 0,
  streak: 0,
  connected: true,
})

const renderRoom = () =>
  renderToStaticMarkup(
    <Room data={{ text: WAITING_TEXT_KEY, inviteCode: "123456" }} />,
  )

describe("Room lobby layout and waiting state (AG-02)", () => {
  beforeEach(() => {
    useManagerStore.getState().reset()
  })

  afterEach(() => {
    useManagerStore.getState().reset()
  })

  it("shows waiting headline and count 0 when no players have joined", () => {
    const html = renderRoom()

    expect(html).toContain(WAITING_TEXT_KEY)
    expect(html).toContain("game:playersJoined0")
  })

  it("hides waiting headline and shows joined count from store snapshot", () => {
    useManagerStore.getState().setPlayers([
      makePlayer(1),
      makePlayer(2),
      makePlayer(3),
    ])

    const html = renderRoom()

    expect(html).not.toContain(WAITING_TEXT_KEY)
    expect(html).toContain("game:playersJoined3")
  })

  it("renders the joined-player counter before the QR code container", () => {
    const html = renderRoom()
    const counterIndex = html.indexOf("game:playersJoined")
    const qrIndex = html.indexOf('data-testid="qr-code"')

    expect(counterIndex).toBeGreaterThan(-1)
    expect(qrIndex).toBeGreaterThan(-1)
    expect(counterIndex).toBeLessThan(qrIndex)
  })

  it("places every lobby avatar slot at top >= 22% to clear the toolbar", () => {
    expect(LOBBY_SLOTS.length).toBeGreaterThan(0)
    for (const slot of LOBBY_SLOTS) {
      const topPercent = Number.parseFloat(slot.top)
      expect(topPercent).toBeGreaterThanOrEqual(22)
    }
  })
})
