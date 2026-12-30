import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"
import de from "../../../../locales/de/game.json"
import TrophySticker, { type TrophyStickerProps } from "../TrophySticker"

vi.mock("@razzoozle/web/features/theme/store", async () => {
  const { DEFAULT_THEME } = await import("@razzoozle/common/types/theme")
  return { useThemeStore: (select: (state: unknown) => unknown) => select({ theme: DEFAULT_THEME }) }
})

const i18n = createInstance()
void i18n.init({
  lng: "de",
  initAsync: false,
  resources: { de: { game: de } },
  interpolation: { escapeValue: false },
})

const visibleText = (props: Partial<TrophyStickerProps>) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <TrophySticker rank={1} name="Nuria" points={9840} subject="Schweizer Geografie" {...props} />
    </I18nextProvider>,
  ).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()

it("sticker_says_rank_once", () => {
  const text = visibleText({ playerCount: 24, achievements: ["first_correct"] })
  expect(text).toContain("Nuria, Platz 1")
  expect(text).toContain("von 24, mit 9’840 Punkten")
  expect(text).toContain("Schweizer Geografie")
  expect(text.match(/\b1\b/g)).toHaveLength(1)
  expect(text).not.toMatch(/Spitzenplatz|Rang|Pkt\.|„/)

  const withoutCount = visibleText({})
  expect(withoutCount).toContain("mit 9’840 Punkten")
  expect(withoutCount).not.toContain("von ")
  expect(visibleText({ points: 1 })).toContain("mit 1 Punkt ")
})
