/**
 * A PIN satellite outside /display can show a running experience with no
 * classic status. The screen lock has to be requested on that path.
 */
import { EVENTS } from "@razzoozle/common/constants"
import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

const session = vi.hoisted(() => ({
  handlers: new Map<string, (data: { gameId: string }) => void>(),
}))

vi.mock("@razzoozle/web/components/AnimatedErrorPage", () => ({ default: () => null }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }): string =>
      options?.defaultValue ?? key,
  }),
}))

vi.mock("react-hot-toast", async (original) => ({
  ...(await original<typeof import("react-hot-toast")>()),
  default: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  motion: {
    div: ({
      children,
      className,
    }: {
      children?: ReactNode
      className?: string
    }) => <div className={className}>{children}</div>,
  },
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ reduced: true }),
  DURATION: { fast: 0.12, base: 0.24, instant: 0 },
  EASE: { out: [0.22, 1, 0.36, 1] },
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  useParams: () => ({ gameId: "satellite-game" }),
  useNavigate: () => vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/hooks/useManagerGameSession", () => ({
  useManagerGameSession: () => ({
    status: null,
    CurrentComponent: null,
    experienceTransition: { mode: "flowerBattle", phase: "question" },
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    isConnected: true,
    socket: { connected: true, emit: vi.fn() },
  }),
  useEvent: (event: string, handler: (data: { gameId: string }) => void) => {
    session.handlers.set(event, handler)
  },
}))

vi.mock(
  "@razzoozle/web/features/game/components/display/ExperienceDisplay",
  () => ({
    ExperienceDisplay: () => <div data-testid="experience-stage" />,
  }),
)

vi.mock("@razzoozle/web/components/Button", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/components/Loader", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/manager/components/DisplayControl", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/manager/components/DisplayStatusCard", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/manager/components/SimControl", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/features/game/components/LowLatencyHealth", () => ({
  default: () => null,
}))
vi.mock(
  "@razzoozle/web/features/game/components/GameWrapper/AvToggles",
  () => ({ default: () => null }),
)
vi.mock(
  "@razzoozle/web/features/game/components/GameWrapper/RejoinQrDialog",
  () => ({ default: () => null }),
)
vi.mock(
  "@razzoozle/web/features/game/components/GameWrapper/GameControlPanel",
  () => ({ default: () => null }),
)

import { Route } from "../$gameId"

const SatelliteManagerPage = Route.options.component!

describe("PIN satellite wake lock", () => {
  afterEach(() => {
    session.handlers.clear()
    vi.unstubAllGlobals()
  })

  it("requests a screen lock when pairing brings only game:experience", async () => {
    const doc = createDomDocument()
    const request = vi.fn(() => Promise.resolve({ release: () => Promise.resolve() }))
    Object.assign(doc, {
      documentElement: Object.assign(doc.createElement("html"), { requestFullscreen: () => Promise.resolve() }),
    })
    Object.assign(doc.defaultView, {
      location: {
        hash: "#pin=424242",
        pathname: "/satellite/satellite-game",
        search: "",
        hostname: "localhost",
      },
    })
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", doc.defaultView)
    vi.stubGlobal("navigator", { wakeLock: { request } })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

    const root = createRoot(doc.createElement("div") as unknown as HTMLElement)
    await act(async () => {
      root.render(<SatelliteManagerPage />)
    })
    expect(request).not.toHaveBeenCalled()

    const paired = session.handlers.get(EVENTS.DISPLAY.PAIR_SUCCESS)
    expect(paired).toBeTypeOf("function")
    await act(async () => {
      paired?.({ gameId: "satellite-game" })
    })

    expect(request).toHaveBeenCalledWith("screen")
    await act(async () => {
      root.unmount()
    })
  })
})
