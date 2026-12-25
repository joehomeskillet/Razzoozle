import AnimatedErrorPage from "@razzoozle/web/components/AnimatedErrorPage"
import ScoreToast from "@razzoozle/web/features/game/components/ScoreToast"
import SoloFooterControls from "@razzoozle/web/features/game/components/solo/SoloFooterControls"
import {
  cleanup,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

type Moving = { animate?: Record<string, unknown>; transition?: { repeat?: number } }

/** Every motion element that was rendered. */
const moving = vi.hoisted(() => [] as Moving[])

vi.mock("motion/react", () => {
  const element = ({ children, animate, transition }: Moving & { children?: ReactNode }) => {
    moving.push({ animate, transition })
    return <div>{children}</div>
  }
  return {
    AnimatePresence: ({ children }: { children?: ReactNode }) => children,
    motion: { div: element, span: element },
    useReducedMotion: () => false,
  }
})
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@razzoozle/web/components/errorQuotes", () => ({ pickQuote: () => "quote" }))
vi.mock("@razzoozle/web/components/Background", () => ({
  default: ({ children }: { children?: ReactNode }) => children,
}))
vi.mock("@razzoozle/web/features/game/components/AnimatedPoints", () => ({ default: () => null }))

beforeEach(() => {
  setupDom()
  moving.length = 0
})
afterEach(cleanup)

it.each([
  ["404 page", <AnimatedErrorPage key="a" variant="notFound" />],
  ["4xx page", <AnimatedErrorPage key="b" variant="client" />],
  ["5xx page", <AnimatedErrorPage key="c" variant="server" />],
  ["error page", <AnimatedErrorPage key="d" variant="generic" />],
])("comes to rest on the %s, without a moving shadow", (_name, screen) => {
  renderToStaticMarkup(screen)
  expect(moving).not.toHaveLength(0)
  for (const { animate, transition } of moving) {
    expect(transition?.repeat ?? 0).toBeLessThanOrEqual(2)
    expect(Object.keys(animate ?? {})).not.toContain("filter")
  }
})

it("keeps the solo next button still beside the result", () => {
  renderToStaticMarkup(
    <SoloFooterControls
      autoAdvance={false}
      toggleAutoAdvance={() => {}}
      nextQuestion={() => {}}
      currentIndex={0}
      questions={[1, 2]}
    />,
  )
  expect(moving).toHaveLength(0)
})

it("moves only the score toast and its trophy", () => {
  Object.assign(window, { matchMedia: () => ({ matches: false }) })
  render(<ScoreToast correct points={100} visible />)
  expect(moving).toHaveLength(2)
})
