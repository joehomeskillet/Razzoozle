import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"
import SlotDropdownBoard from "../features/game/components/answers/SlotDropdownBoard"
import SoloLeaderboard from "../features/game/components/SoloLeaderboard"
import { button, cleanup, click, find, render, setupDom } from "../features/quizz/components/__tests__/editorHarness"
import SubmitPage from "../features/submission/SubmitPage/SubmitPage"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("../features/quizz/components/__tests__/editorHarness")).socketContextMock,
)
vi.mock("@razzoozle/web/features/theme/store", () => ({ useThemeStore: () => ({ theme: {} }) }))
vi.mock("@razzoozle/web/components/LanguageSwitcher", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/submission/QuestionMarksField", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia", () => ({ default: () => null }))

afterEach(cleanup)

async function language(lng: string) {
  const game = (await import(`../locales/${lng}/game.json`)).default
  const i18n = createInstance()
  await i18n.init({ lng, fallbackLng: false, defaultNS: "game", resources: { [lng]: { game } } })
  return i18n
}

it.each(["de", "en", "es", "fr", "it", "zh"])("distinguishes matching from blanks and explains an empty leaderboard in %s", async (lng) => {
  const i18n = await language(lng)
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SlotDropdownBoard
        i18nPrefix="matching" labels={["Bern"]} slotOptions={[["CH"]]}
        value={[null]} disabled={false} onChange={vi.fn()} onSubmit={vi.fn()}
      />
      <SoloLeaderboard leaderboard={[]} playerName="Anna" totalPoints={0} />
    </I18nextProvider>,
  ).replaceAll("&#x27;", "'")
  expect(html).toContain(i18n.t("matching.fillAllSlots"))
  expect.soft(html).not.toContain(i18n.t("fillBlank.fillAllSlots"))
  expect(html).toContain(i18n.t("solo.noScores"))
  expect(i18n.t("solo.noScores")).toMatch(/\p{L}.*\p{L}/u)
})

it.each([
  ["de", "Bitte gib einen Namen ein"],
  ["fr", "Saisis un nom"],
])("asks for a name at the empty submission field in %s", async (lng, message) => {
  const i18n = await language(lng)
  setupDom()
  document.getElementById = () => null
  render(<I18nextProvider i18n={i18n}><SubmitPage /></I18nextProvider>)
  click(button("form.submitButton"))
  const field = find((props) => props.id === "submit-submitted-by")
  expect(find((props) => props.role === "alert" && props.id === field["aria-describedby"]).children).toBe(message)
})
