// Route-wiring regression test for `ThemedBackdrop` motif selection.
//
// Star-brand rollout (star-brand.md §Brand-Backdrop: Login, Spieler-Lobby,
// Presenter-Lobby):
//  - public entry ("/", "/manager") → flat field even before the theme loads
//  - presenter stage             → motif="brand", data-density="stage"
//    (/party/manager/* is the projected SHOW_ROOM lobby; /display/* is the
//    kiosk twin — both are beamer/TV surfaces where PIN/QR must dominate,
//    so they get the calmer stage dosage instead of the login dosage)
//  - admin console (/manager/*)  → academy default stays. Rationale: the
//    console is a working surface, not a brand stage; star-brand.md scopes
//    the brand backdrop to Login + lobbies only.
//  - player phone (/party/<id>)  → motif="brand", data-density="phone" (the
//    handset join/answer screen; a sparse edge-only dosage — see
//    CreamBackdrop's BRAND_ELS_PHONE — keeps the center clear for game
//    content on 375-430px screens).
//
// renderToStaticMarkup + module mocks (vitest node env), mirrors the
// established pattern in party/__tests__/$gameId.test.tsx. No jsdom.

import { createInstance } from "i18next"
import { MotionConfigContext } from "motion/react"
import { useContext, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import commonFr from "../../locales/fr/common.json"

let mockPathname = "/"
let loaded = true
let animated: Record<string, { type: string }> = {}

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: () => <i data-motion={useContext(MotionConfigContext).reducedMotion} />,
  useRouterState: () => mockPathname,
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({
    theme: { backgrounds: { animated, animatedCss: undefined } },
    loaded,
    setTheme: vi.fn(),
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  SocketProvider: ({ children }: { children: React.ReactNode }) => children,
  useEvent: () => {},
  useSocket: () => ({ isConnected: true, connect: vi.fn() }),
}))

const { Route, ThemedBackdrop } = await import("../__root")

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

describe("ThemedBackdrop route wiring", () => {
  it.each(["/manager/config", "/manager/config/media", "/manager/quizz/new", "/manager/template/1"])(
    "stops background work on %s even before the theme arrives",
    (path) => {
      mockPathname = path
      loaded = false
      const firstPaint = renderToStaticMarkup(<ThemedBackdrop />)
      loaded = true
      expect(firstPaint).toContain("data-still")
      expect(renderToStaticMarkup(<ThemedBackdrop />)).toContain("data-still")
      mockPathname = "/manager"
      expect(renderToStaticMarkup(<ThemedBackdrop />)).not.toContain("data-still")
    },
  )

  it.each(["/", "/manager", "/manager/"])("omits backdrop work on %s", (path) => {
    mockPathname = path
    loaded = false
    const firstPaint = renderToStaticMarkup(<ThemedBackdrop />)
    loaded = true
    expect(firstPaint).toBe("")
    expect(renderToStaticMarkup(<ThemedBackdrop />)).toBe("")
  })

  it("renders the brand motif in stage dosage on the presenter lobby (/party/manager/*)", () => {
    mockPathname = "/party/manager/game-a"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain('data-density="stage"')
  })

  it.each(["/display/play", "/satellite/game-a"])("renders the brand motif in stage dosage on the projector (%s)", (path) => {
    mockPathname = path
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain('data-density="stage"')
  })

  it("keeps the academy default on the admin console (manager slot)", () => {
    mockPathname = "/manager/config"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).not.toContain('data-testid="cream-backdrop-brand"')
  })

  it.each([
    ["managerGame", ["/party/manager/game-a", "/display/play", "/satellite/game-a"], "/party/game-a"],
    ["playerGame", ["/party/game-a"], "/party/manager/game-a"],
  ])("switches off only the views the %s setting names", (slot, off, on) => {
    animated = { [slot]: { type: "none" } }
    const shown = [...off, on].map((path) => {
      mockPathname = path
      return renderToStaticMarkup(<ThemedBackdrop />) !== ""
    })
    animated = {}
    expect(shown).toEqual([...off.map(() => false), true])
  })

  it("renders the brand motif in phone dosage on the player phone (party game) slot", () => {
    mockPathname = "/party/game-a"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain('data-density="phone"')
  })})
