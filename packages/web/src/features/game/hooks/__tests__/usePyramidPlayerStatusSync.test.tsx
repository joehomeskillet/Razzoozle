import { EVENTS } from "@razzoozle/common/constants"
import type { PlayerItemGranted } from "@razzoozle/common/types/game/socket"
import gameDe from "@razzoozle/web/locales/de/game.json"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { toast } from "react-hot-toast"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { useItemRegistryStore } from "../../items/itemRegistryStore"
import { usePlayerStore } from "../../stores/player"
import { usePyramidPlayerStatusSync } from "../usePyramidPlayerStatusSync"

const { useEventMock } = vi.hoisted(() => ({
  useEventMock: vi.fn<(_event: string, _handler: (_payload: PlayerItemGranted) => void) => void>(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: useEventMock,
  useSocket: () => ({ clientId: "client-1" }),
}))

vi.mock("../../stores/player", async (importOriginal) => {
  const { usePlayerStore: store } = await importOriginal<typeof import("../../stores/player")>()
  return { usePlayerStore: Object.assign(<T,>(select: (state: ReturnType<typeof store.getState>) => T) => select(store.getState()), store) }
})

vi.mock("react-hot-toast", () => ({ toast: { success: vi.fn() } }))

function Listener() {
  usePyramidPlayerStatusSync()
  return null
}

it("updates the authenticated client's inventory from a Rust item grant before the buttons mount", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", resources: { de: { game: gameDe } } })
  usePlayerStore.getState().setGameId("game-1")
  try {
    renderToStaticMarkup(<I18nextProvider i18n={i18n}><Listener /></I18nextProvider>)
    const handler = useEventMock.mock.calls.find(([event]) => event === EVENTS.PLAYER.ITEM_GRANTED)?.[1]
    expect(handler).toBeDefined()

    const grant: PlayerItemGranted = { gameId: "game-1", itemId: "skip", newCount: 3, teamId: "blue" }
    handler?.(grant)
    expect(toast.success).toHaveBeenCalledWith("Überspringen gesammelt! (3)", { duration: 3000 })
    expect(useItemRegistryStore.getState().countFor("game-1", "client-1", "skip")).toBe(3)

    handler?.({ ...grant, gameId: "other-game", newCount: 9 })
    expect(useItemRegistryStore.getState().countFor("other-game", "client-1", "skip")).toBe(0)
  } finally {
    usePlayerStore.getState().reset()
    useItemRegistryStore.setState({ inventories: new Map() })
  }
})
