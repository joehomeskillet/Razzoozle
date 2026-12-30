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
  const join = (await import(`../locales/${lng}/join.json`)).default
  const i18n = createInstance()
  await i18n.init({ lng, fallbackLng: false, defaultNS: "game", fallbackNS: "join", resources: { [lng]: { game, join } } })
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

it("shows shared ranks and uses the game language for solo score dates", async () => {
  const i18n = await language("fr")
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SoloLeaderboard
        leaderboard={["Ada", "Bea", "Celia"].map((playerName, index) => ({
          playerName,
          score: index < 2 ? 200 : 100,
          answeredAt: "2026-09-02T12:00:00Z",
        }))}
        playerName="Celia"
        totalPoints={100}
      />
    </I18nextProvider>,
  )
  expect([...html.matchAll(/<li[^>]* value="(\d+)"/g)].map(([, rank]) => rank)).toEqual(["1", "1", "3"])
  expect(html).toContain("02/09/2026")
})

it.each([
  ["de", ["Fuchs", "Adler", "Biber", "Wolf"], ["Rot", "Blau", "Gelb", "Grün"]],
  ["en", ["Fox", "Eagle", "Beaver", "Wolf"], ["Red", "Blue", "Yellow", "Green"]],
  ["es", ["Zorro", "Águila", "Castor", "Lobo"], ["Rojo", "Azul", "Amarillo", "Verde"]],
  ["fr", ["Renard", "Aigle", "Castor", "Loup"], ["Rouge", "Bleu", "Jaune", "Vert"]],
  ["it", ["Volpe", "Aquila", "Castoro", "Lupo"], ["Rosso", "Blu", "Giallo", "Verde"]],
  ["zh", ["狐狸队", "老鹰队", "海狸队", "狼队"], ["红队", "蓝队", "黄队", "绿队"]],
])("jede Sprache nennt die Rangliste mit einem Wort (%s)", async (lng, animals, colors) => {
  const game = (await import(`../locales/${lng}/game.json`)).default
  const manager = (await import(`../locales/${lng}/manager.json`)).default

  const rankings = [game.leaderboard.title, game.solo.soloLeaderboard, game.finalResults.standings, game.finalResults.overall, manager.showLeaderboard]
  expect(new Set(rankings)).toEqual(new Set([game.leaderboard.title]))

  const teams = ["red", "blue", "yellow", "green"].map((id) => game.teams[id])
  expect(teams).toEqual(animals)
  expect(new Set(teams).size).toBe(4)
  for (const color of colors) expect(teams).not.toContain(color)
  expect(game.flowerBattle.teams).toBeUndefined()

  for (const text of [
    game.hud.questionOf, game.stage?.choices, game.teams.balanceShort,
    manager.gameMode.leaderboardTitle, manager.gameMode.leaderboard?.top5, manager.gameMode.leaderboard?.all,
    manager.theme.landscape?.title, manager.theme.landscape?.stage, manager.theme.landscape?.phone,
  ]) expect(text).toBeTruthy()
})
