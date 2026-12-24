import { EVENTS } from "@razzoozle/common/constants"
import type { Player } from "@razzoozle/common/types/game"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import Room, { LOBBY_SLOTS } from "./Room"

// Events to deliver to Room while it renders. The server renderer re-renders a
// component that sets state during render, so this drives the real handlers
// without a DOM. Each event is delivered once.
const pendingEvents = vi.hoisted(() => new Map<string, unknown>())

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: (event: string, callback: (payload: unknown) => void) => {
    if (!pendingEvents.has(event)) return
    const payload = pendingEvents.get(event)
    pendingEvents.delete(event)
    callback(payload)
  },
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
    pendingEvents.clear()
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

  it("returns to the waiting state on the projector when the total drops to 0", () => {
    useManagerStore.getState().setPlayers([makePlayer(1), makePlayer(2)])
    // The projector never receives the host-only kick/remove events.
    pendingEvents.set(EVENTS.GAME.TOTAL_PLAYERS, 0)

    const html = renderRoom()

    expect(pendingEvents.size).toBe(0)
    expect(html).toContain("game:playersJoined0")
    expect(html).toContain(WAITING_TEXT_KEY)
    expect(html).not.toContain("roster-card-")
  })

  it("opens the QR dialog from a named native button", () => {
    const html = renderRoom()
    const trigger = /<button[^>]*aria-haspopup="dialog"[^>]*>/.exec(html)?.[0]

    expect(trigger).toContain('type="button"')
    expect(trigger).toContain('aria-label="game:enlargeQr"')
  })

  it("renders the joined-player counter before the QR code container", () => {
    const html = renderRoom()
    const counterIndex = html.indexOf("game:playersJoined")
    const qrIndex = html.indexOf('data-testid="qr-code"')

    expect(counterIndex).toBeGreaterThan(-1)
    expect(qrIndex).toBeGreaterThan(-1)
    expect(counterIndex).toBeLessThan(qrIndex)
  })

  it("keeps every lobby avatar below a two-row toolbar at 1366x768", () => {
    // Measured in the browser: roster card 106px high and centred on its slot,
    // toolbar 128px high once it wraps to two rows.
    const viewportHeight = 768
    const cardHeight = 106
    const toolbarBottom = 128

    expect(LOBBY_SLOTS.length).toBeGreaterThan(0)
    for (const slot of LOBBY_SLOTS) {
      const centre = (Number.parseFloat(slot.top) / 100) * viewportHeight
      expect(centre - cardHeight / 2).toBeGreaterThanOrEqual(toolbarBottom)
    }
  })
})
