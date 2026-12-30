import { mountHook, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import TrophySticker from "../components/TrophySticker"
import useStickerExport from "./useStickerExport"

let theme = DEFAULT_THEME
vi.mock("@razzoozle/web/assets/logo-mark.svg", () => ({ default: "/logo-mark.svg" }))
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: (select: (state: { theme: Theme }) => Theme) => select({ theme }),
}))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const loadExporter = vi.hoisted(() => vi.fn())
vi.mock("./stickerExport", async (original) => {
  loadExporter()
  return original()
})
vi.mock("modern-screenshot", () => ({
  domToBlob: async () => new Blob(["test"], { type: "image/png" }),
}))

afterEach(() => {
  theme = DEFAULT_THEME
  return resetHarness()
})

it("exports the default mark or school logo and honours the attribution switch", () => {
  const render = () => renderToStaticMarkup(<TrophySticker rank={1} name="Leo" points={120} subject="Quiz" />)
  const standard = render()
  expect(standard).toContain('src="/logo-mark.svg"')
  expect(standard).toContain("game:recap.sticker.attribution")
  theme = { ...DEFAULT_THEME, appTitle: " rAzZoOzLe " }
  expect(render()).toBe(standard)
  theme = { ...DEFAULT_THEME, logo: "/media/school.svg", showBranding: false }
  const school = render()
  expect(school).toContain('src="/media/school.svg"')
  expect(school).not.toContain("/logo-mark.svg")
  expect(school).not.toContain("game:recap.sticker.attribution")
})

it("prints the same ungrouped score as the player screen", () => {
  const sticker = renderToStaticMarkup(<TrophySticker rank={1} name="Leo" points={9081} subject="Quiz" />)
  expect(sticker).toContain(">9081 ")
})

it("Aufkleber trägt die Grundwerte", () => {
  theme = { ...DEFAULT_THEME, accentColor: "invalid" }
  const sticker = renderToStaticMarkup(<TrophySticker rank={1} name="Leo" points={9081} subject="Quiz" />)
  expect(sticker).toContain(DEFAULT_THEME.colorPrimary)
  expect(sticker).toContain(DEFAULT_THEME.accentColor)
  expect(sticker).not.toContain("#7c3aed")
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
