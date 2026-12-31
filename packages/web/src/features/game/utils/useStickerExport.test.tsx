import { mountHook, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { LEGACY_THEME_DEFAULTS } from "@razzoozle/common/theme-legacy"
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import TrophySticker from "../components/TrophySticker"
import useStickerExport from "./useStickerExport"

let theme = DEFAULT_THEME
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: (select: (state: { theme: Theme }) => Theme) => select({ theme }),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "de" },
    t: (key: string, options?: { points?: string }) => [key, options?.points].filter(Boolean).join(" "),
  }),
}))

const loadExporter = vi.hoisted(() => vi.fn())
const domToBlob = vi.hoisted(() => vi.fn())
vi.mock("./stickerExport", async (original) => {
  loadExporter()
  return original()
})
vi.mock("modern-screenshot", () => ({
  domToBlob: domToBlob.mockImplementation(async () => new Blob(["test"], { type: "image/png" })),
}))

afterEach(() => {
  theme = DEFAULT_THEME
  return resetHarness()
})

it("exports the default mark or school logo and honours the attribution switch", () => {
  const render = () => renderToStaticMarkup(<TrophySticker rank={1} name="Leo" points={120} subject="Quiz" />)
  const standard = render()
  expect(standard).toContain('aria-label="Razzoozle"')
  expect(standard).toContain("game:recap.sticker.attribution")
  theme = { ...DEFAULT_THEME, appTitle: " rAzZoOzLe " }
  expect(render()).toBe(standard)
  theme = { ...DEFAULT_THEME, logo: "/media/school.svg", showBranding: false }
  const school = render()
  expect(school).toContain('src="/media/school.svg"')
  expect(school).not.toContain('aria-label="Razzoozle"')
  expect(school).not.toContain("game:recap.sticker.attribution")
})

it("prints the same grouped score as the player screen", () => {
  const sticker = renderToStaticMarkup(<TrophySticker rank={1} name="Leo" points={9081} subject="Quiz" />)
  expect(sticker).toContain("9’081")
})

it("Aufkleber trägt die Grundwerte", () => {
  theme = { ...DEFAULT_THEME, accentColor: "invalid" }
  const sticker = renderToStaticMarkup(<TrophySticker rank={1} name="Leo" points={9081} subject="Quiz" />)
  expect(sticker).toContain(DEFAULT_THEME.colorPrimary)
  expect(sticker).toContain(DEFAULT_THEME.accentColor)
  expect(sticker).not.toContain(LEGACY_THEME_DEFAULTS.colorPrimary)
})

it("loads the exporter on the first tap and starts sharing synchronously on the second", async () => {
  const get = await mountHook(useStickerExport)
  const share = vi.fn(async (_data: ShareData) => undefined)
  vi.stubGlobal("navigator", { share, canShare: () => true })
  expect(loadExporter).not.toHaveBeenCalled()

  await act(async () => { await get().generateSticker(document.createElement("div")) })
  expect(loadExporter).toHaveBeenCalledTimes(1)
  expect(get().hasGenerated).toBe(true)
  expect(share).not.toHaveBeenCalled()

  await act(async () => {
    const outcome = get().shareGenerated()
    expect(share).toHaveBeenCalledWith({ files: [expect.objectContaining({ type: "image/png" })] })
    await expect(outcome).resolves.toBe("shared")
  })
})

it("sticker_waits_for_font", async () => {
  const { rasterize } = await import("./stickerExport")
  let loaded = () => {}
  const load = vi.fn(() => new Promise<void>((resolve) => { loaded = resolve }))
  vi.stubGlobal("document", { fonts: { load } })
  domToBlob.mockClear()
  const node = { textContent: "Nuria" } as HTMLElement

  const drawn = rasterize(node, undefined)
  await vi.waitFor(() => expect(load).toHaveBeenCalledWith("700 40px Rubik Variable", "Nuria"))
  expect(domToBlob).not.toHaveBeenCalled()
  loaded()
  await drawn
  // Embedding is domToBlob's default; the pixels are checked in phoneBounds.
  expect(domToBlob).toHaveBeenCalledWith(node, expect.objectContaining({ scale: 2 }))
  expect(domToBlob.mock.calls[0][1]).not.toHaveProperty("font")
})
