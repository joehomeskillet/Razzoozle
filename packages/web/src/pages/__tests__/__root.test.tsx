// Route-wiring regression test: `ThemedBackdrop` must pass `motif="brand"`
// to CreamBackdrop for the auth slot. Before this fix __root.tsx never
// forwarded a `motif` prop at all, so every screen (including the login
// hero) silently fell back to CreamBackdrop's "academy" default — the
// finished, tested motif="brand" branch in CreamBackdrop.tsx was dead code
// in production. This test fails on the pre-fix wiring and passes once the
// auth slot forwards motif="brand" while other slots keep the academy
// default.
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
    setTheme: vi.fn(),
  }),
}))

const { ThemedBackdrop } = await import("../__root")

describe("ThemedBackdrop route wiring", () => {
  it("forwards motif=\"brand\" to CreamBackdrop on the auth slot", () => {
    mockPathname = "/"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).toContain('data-testid="cream-backdrop-brand"')
  })

  it("keeps the academy default on the manager slot", () => {
    mockPathname = "/manager/config"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).not.toContain('data-testid="cream-backdrop-brand"')
  })

  it("keeps the academy default on the party (player game) slot", () => {
    mockPathname = "/party/game-a"
    const html = renderToStaticMarkup(<ThemedBackdrop />)
    expect(html).not.toContain('data-testid="cream-backdrop-brand"')
  })
})
