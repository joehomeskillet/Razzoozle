// Route-wiring regression test for `ThemedBackdrop` motif selection.
//
// Star-brand rollout (star-brand.md §Brand-Backdrop: Login, Spieler-Lobby,
// Presenter-Lobby):
//  - auth slot ("/")             → motif="brand", full dosage (login hero)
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

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

let mockPathname = "/"

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: () => null,
  useRouterState: () => mockPathname,
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({
    theme: { backgrounds: { animated: {}, animatedCss: undefined } },
    loaded: true,
    setTheme: vi.fn(),
  }),
}))

const { ThemedBackdrop } = await import("../__root")

describe("ThemedBackdrop route wiring", () => {
  it("forwards motif=\"brand\" (full dosage) to CreamBackdrop on the auth slot", () => {
    mockPathname = "/"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain('data-density="full"')
  })

  it("renders the brand motif in stage dosage on the presenter lobby (/party/manager/*)", () => {
    mockPathname = "/party/manager/game-a"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain('data-density="stage"')
  })

  it("renders the brand motif in stage dosage on the display kiosk (/display/*)", () => {
    mockPathname = "/display/play"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain('data-density="stage"')
  })

  it("keeps the academy default on the admin console (manager slot)", () => {
    mockPathname = "/manager/config"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).not.toContain('data-testid="cream-backdrop-brand"')
  })

  it("renders the brand motif in phone dosage on the player phone (party game) slot", () => {
    mockPathname = "/party/game-a"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
    expect(html).toContain('data-density="phone"')
  })})
