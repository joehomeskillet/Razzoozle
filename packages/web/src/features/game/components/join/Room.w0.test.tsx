import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { Route } from "@razzoozle/web/pages/(auth)/index"
import { act, useEffect } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"

const { emit, handlers } = vi.hoisted(() => ({
  emit: vi.fn(),
  handlers: new Map<string, (payload: unknown) => void>(),
}))
const search = { pin: "123456" }
const socket = { emit }

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  useSearch: () => search,
}))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@razzoozle/web/i18n", () => ({ prefetchGameTranslations: vi.fn() }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket, isConnected: true }),
  useEvent: (event: string, callback: (payload: unknown) => void) => {
    useEffect(() => {
      handlers.set(event, callback)
      return () => { handlers.delete(event) }
    }, [event, callback])
  },
}))

function descendants(node: DomElement): DomElement[] {
  return node.children
    .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
    .flatMap((child) => [child, ...descendants(child)])
}

const PlayerAuthPage = Route.options.component!

it("w0_room_hint_survives_name_route_without_rendering", async () => {
  const doc = createDomDocument()
  Object.assign(doc, {
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
    getElementById: () => null,
  })
  const container = doc.createElement("div")
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const root = createRoot(container as unknown as HTMLElement)
  const state = usePlayerStore.getState
  const byTestId = (id: string) => descendants(container).find((node) => node.getAttribute("data-testid") === id)
  const receive = (payload: unknown) => handlers.get(EVENTS.GAME.SUCCESS_ROOM)!(payload)
  const answer = (payload: unknown) => act(async () => {
    receive(payload)
    await vi.dynamicImportSettled()
  })
  const expectEnabledNameStep = () => {
    expect(byTestId("username-input")).toBeDefined()
    expect(byTestId("join-submit")?.hasAttribute("disabled")).toBe(false)
    expect(descendants(container).some((node) => ["alert", "status"].includes(node.getAttribute("role") ?? ""))).toBe(false)
  }

  try {
    act(() => root.render(<PlayerAuthPage />))
    expect(emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "123456")
    const fullRoom = { gameId: "full-room", inviteCode: "123456", requireIdentifier: false }
    act(() => receive({ ...fullRoom, joinBlocked: "full" }))
    expectEnabledNameStep()
    await act(vi.dynamicImportSettled)
    expect(state().pendingRoom).toHaveProperty("joinBlocked", "full")
    expectEnabledNameStep()

    await answer({ ...fullRoom, joinBlocked: "locked" })
    expect(state().pendingRoom).toHaveProperty("joinBlocked", "locked")
    await answer({ ...fullRoom, joinBlocked: "unsupported" })
    expect(state().pendingRoom).not.toHaveProperty("joinBlocked")
    expectEnabledNameStep()

    await act(async () => {
      receive({ ...fullRoom, joinBlocked: "full" })
      receive(fullRoom)
      await vi.dynamicImportSettled()
    })
    expect(state().pendingRoom).not.toHaveProperty("joinBlocked")

    await answer({ ...fullRoom, joinBlocked: "full" })
    search.pin = "654321"
    act(() => state().reset())
    expect(state().pendingRoom).toBeNull()
    expect(emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "654321")
    await answer({ gameId: "another-room", inviteCode: "654321", requireIdentifier: false })
    expect(state().pendingRoom).toMatchObject({ gameId: "another-room" })
    expect(state().pendingRoom).not.toHaveProperty("joinBlocked")
    expectEnabledNameStep()

    act(() => handlers.get(EVENTS.GAME.SUCCESS_JOIN)!({ gameId: "another-room" }))
    expect(state().pendingRoom).toBeNull()
  } finally {
    act(() => root.unmount())
    state().reset()
    vi.unstubAllGlobals()
  }
})
