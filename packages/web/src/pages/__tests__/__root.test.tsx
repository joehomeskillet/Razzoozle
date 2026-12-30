// The page shell itself: motion setting and skip link. The landscape behind the pages is
// covered in __root.themeLoading.test.tsx.
//
// renderToStaticMarkup + module mocks (vitest node env), mirrors the
// established pattern in party/__tests__/$gameId.test.tsx. No jsdom.

import { createInstance } from "i18next"
import { MotionConfigContext } from "motion/react"
import { useContext, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import commonFr from "../../locales/fr/common.json"

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: () => <i data-motion={useContext(MotionConfigContext).reducedMotion} />,
  useRouterState: () => "/",
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({
    theme: { backgrounds: {} },
    loaded: true,
    setTheme: vi.fn(),
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  SocketProvider: ({ children }: { children: React.ReactNode }) => children,
  useEvent: () => {},
  useSocket: () => ({ isConnected: true, connect: vi.fn() }),
}))

const { Route } = await import("../__root")

it("lets every page follow the system's reduced-motion setting", () => {
  const { component: Root } = Route as unknown as { component: ComponentType }
  expect(renderToStaticMarkup(<Root />)).toContain('data-motion="user"')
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
