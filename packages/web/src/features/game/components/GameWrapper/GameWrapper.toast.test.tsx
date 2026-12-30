// A guided game mounts GameWrapper beside the live toast bar and then leaves.
// react-hot-toast 2.6 drops the first listener for that toaster id on unmount,
// which is the bar from main.tsx. This test uses both real components.
import { act, type ReactNode } from "react"
import toast from "react-hot-toast"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children?: ReactNode }) => <>{children}</>,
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

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    isConnected: true,
    socket: { emit: vi.fn(), connected: true },
  }),
  useEvent: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => ({ player: { username: "Ada", points: 1 }, gameId: "game-1" }),
}))

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: () => ({ gameId: "game-1", inviteCode: null, status: null }),
}))

vi.mock("@razzoozle/web/features/game/stores/question", () => ({
  useQuestionStore: () => ({
    questionStates: { current: 1, total: 2 },
    setQuestionStates: vi.fn(),
  }),
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({ reduced: true }),
}))

vi.mock("@razzoozle/web/features/game/utils/lowLatencyPref", () => ({
  getLowLatencyPref: () => false,
}))

vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({
  preloadFirstCorrectSound: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/utils/sfx", () => ({
  usePodiumSoundPreload: vi.fn(),
}))

vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>,
}))

vi.mock("@razzoozle/web/components/Loader", () => ({
  default: () => <div data-testid="loader" />,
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
vi.mock("./AvToggles", () => ({
  default: () => null,
}))
vi.mock("./RejoinQrDialog", () => ({ default: () => null }))
vi.mock("./GameControlPanel", () => ({ default: () => null }))

import { STATUS } from "@razzoozle/common/types/game/status"
import Toaster from "@razzoozle/web/components/Toaster"
import {
  cleanup,
  hasText,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"

import GameWrapper from "./GameWrapper"

const mount = (playing: boolean) => {
  render(
    <>
      <Toaster />
      {playing ? (
        <GameWrapper statusName={STATUS.SELECT_ANSWER}>Spiel</GameWrapper>
      ) : null}
    </>,
  )
}

afterEach(() => {
  toast.remove()
  cleanup()
})

it("keeps the toast bar after the guided game unmounts", () => {
  setupDom()
  const doc = document as unknown as {
    head?: { appendChild: (node: unknown) => unknown }
    createElement: (tag: string) => {
      appendChild: (node: unknown) => unknown
      firstChild?: { data: string } | null
    }
  }
  const create = doc.createElement.bind(doc)
  doc.createElement = (tag: string) => {
    const el = create(tag)
    // goober writes the toast CSS into the style node's first text child.
    let html = ""
    Object.defineProperty(el, "innerHTML", {
      configurable: true,
      get: () => html,
      set: (value: string) => {
        html = value
        el.firstChild = { data: value }
      },
    })
    return el
  }
  doc.head = doc.createElement("head")
  vi.stubGlobal(
    "matchMedia",
    () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  )
  vi.stubGlobal(
    "MutationObserver",
    class {
      observe() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    },
  )

  mount(true)
  mount(false)
  act(() => {
    toast.success("Link kopiert")
  })

  expect(hasText("Link kopiert")).toBe(true)
})
