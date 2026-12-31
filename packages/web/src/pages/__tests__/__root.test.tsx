// The page shell itself: motion setting and skip link. The landscape behind the pages is
// covered in __root.themeLoading.test.tsx.
//
// renderToStaticMarkup + module mocks (vitest node env), mirrors the
// established pattern in party/__tests__/$gameId.test.tsx. No jsdom.

import { createInstance } from "i18next"
import type { Theme } from "@razzoozle/common/types/theme"
import { MotionConfigContext } from "motion/react"
import { useContext, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import commonFr from "../../locales/fr/common.json"

let mockPathname = "/"
let motionMode: Theme["motionMode"] = "normal"
const connects = vi.fn()

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: () => {
    const { reducedMotion, transition } = useContext(MotionConfigContext)
    return <i data-motion={reducedMotion} data-duration={transition?.duration} />
  },
  useRouterState: () => mockPathname,
}))

vi.mock("@razzoozle/web/features/theme/store", async () => {
  const { DEFAULT_THEME } = await import("@razzoozle/common/types/theme")
  return {
    useThemeStore: (select = (state: unknown) => state) => select({
      theme: { ...DEFAULT_THEME, motionMode },
      loaded: true,
      setTheme: vi.fn(),
    }),
  }
})

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  SocketProvider: ({ children }: { children: React.ReactNode }) => {
    connects()
    return children
  },
  useEvent: () => {},
  useSocket: () => ({ isConnected: true, connect: vi.fn() }),
}))

const { Route } = await import("../__root")

it("lets every page follow the system's reduced-motion setting", () => {
  const { component: Root } = Route as unknown as { component: ComponentType }
  expect(renderToStaticMarkup(<Root />)).toContain('data-motion="user"')
})

it("sets reduced motion and zero duration on the game, with the console exempt", () => {
  const { component: Root } = Route as unknown as { component: ComponentType }
  const previous = mockPathname
  try {
    mockPathname = "/party/game-a"
    motionMode = "calm"
    expect(renderToStaticMarkup(<Root />)).toContain('<i data-motion="always"></i>')
    motionMode = "off"
    expect(renderToStaticMarkup(<Root />)).toContain('<i data-motion="always" data-duration="0"></i>')
    mockPathname = "/manager/config"
    expect(renderToStaticMarkup(<Root />)).toContain('<i data-motion="user"></i>')
  } finally {
    mockPathname = previous
    motionMode = "normal"
  }
})

it("offers the skip link in the page language", async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "fr", ns: ["common"], defaultNS: "common", resources: { fr: { common: commonFr } } })
  const { component: Root } = Route as unknown as { component: ComponentType }
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <Root />
    </I18nextProvider>,
  )
  expect(html).toMatch(/^<a href="#main"[^>]*>Aller au contenu<\/a>/)
})

// The provider also reconnects on its own when the tab comes back, so it must not be there at all.
it.each([
  ["/display/editor", false], ["/party/editor", false], ["/party/editor/", false],
  ["/display/play", true], ["/party/game-a", true], ["/party/editor-1", true], ["/manager/quizz/editor", true],
])("no_connection_in_the_editor_frames: %s connects = %s", (pathname, expected) => {
  const { component: Root } = Route as unknown as { component: ComponentType }
  mockPathname = pathname
  connects.mockClear()
  try {
    expect(renderToStaticMarkup(<Root />)).toContain('<i data-motion')
    expect(connects.mock.calls.length > 0).toBe(expected)
  } finally {
    mockPathname = "/"
  }
})
