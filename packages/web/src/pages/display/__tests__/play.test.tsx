// A beamer that joins by PIN after a Classic finale: the server sends the
// FINISHED status and the terminal game:experience envelope (payloads as asserted
// in rust/server/src/socket/display.rs). The page must end on the podium.
import { EVENTS } from "@razzoozle/common/constants"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { store, handlers } = vi.hoisted(() => {
  const state: Record<string, unknown> = {
    status: null,
    experienceTransition: null,
    setStatus: (name: string, data: unknown) => {
      state.status = { name, data }
    },
    setExperienceTransition: (transition: unknown) => {
      state.experienceTransition = transition
    },
  }

  return {
    store: state,
    handlers: new Map<string, (_payload: unknown) => void>(),
  }
})

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (selector?: (_s: typeof store) => unknown) =>
    selector ? selector(store) : store,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  socketClient: { emit: vi.fn() },
  useSocket: () => ({
    isConnected: true,
    socket: { connected: true, emit: vi.fn() },
  }),
  useEvent: (event: string, handler: (_payload: unknown) => void) => {
    handlers.set(event, handler)
  },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  useSearch: () => ({ gameId: "game-a" }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

vi.mock("@razzoozle/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children?: React.ReactNode }) => (
    <main>{children}</main>
  ),
}))

import { Route } from "../play"

const Page = (Route as unknown as { component: () => React.ReactElement })
  .component

const receive = (event: string, payload: unknown) => {
  const handler = handlers.get(event)

  if (!handler) {
    throw new Error(`display/play does not listen to ${event}`)
  }

  handler(payload)
}

describe("display/play after a Classic finale", () => {
  beforeEach(() => {
    store.status = null
    store.experienceTransition = null
    handlers.clear()
  })

  it("shows the podium to a display that joins late", () => {
    expect(renderToStaticMarkup(<Page />)).toContain("Waiting for the game")

    receive(EVENTS.GAME.STATUS, {
      name: "FINISHED",
      data: {
        subject: "Quiz Night",
        top: [
          {
            id: "",
            clientId: "",
            connected: true,
            username: "Alice",
            points: 300,
            streak: 0,
          },
        ],
      },
    })
    receive(EVENTS.EXPERIENCE.TRANSITION, {
      mode: "classic",
      phase: "game_complete",
      terminalView: "final_results",
      resultsProjection: {
        displayResults: [{ username: "Alice", points: 300, rank: 1 }],
      },
    })

    const html = renderToStaticMarkup(<Page />)
    expect(html).toContain('data-testid="podium"')
    expect(html).toContain("Quiz Night")
    expect(html).toContain("Alice")
  })
})
