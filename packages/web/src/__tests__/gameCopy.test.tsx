import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"
import { button, cleanup, click, find, render, setupDom } from "../features/quizz/components/__tests__/editorHarness"
import SubmitPage from "../features/submission/SubmitPage/SubmitPage"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("../features/quizz/components/__tests__/editorHarness")).socketContextMock,
)
vi.mock("@razzoozle/web/features/theme/store", () => ({ useThemeStore: () => ({ theme: {} }) }))
vi.mock("@razzoozle/web/components/LanguageSwitcher", () => ({ default: () => null }))

afterEach(cleanup)

async function language(lng: string) {
  const game = (await import(`../locales/${lng}/game.json`)).default
  const join = (await import(`../locales/${lng}/join.json`)).default
  const i18n = createInstance()
  await i18n.init({ lng, fallbackLng: false, defaultNS: "game", fallbackNS: "join", resources: { [lng]: { game, join } } })
  return i18n
}

it.each([
  ["de", "Bitte gib einen Namen ein"],
  ["fr", "Saisis un nom"],
])("asks for a name at the empty submission field in %s", async (lng, message) => {
  const i18n = await language(lng)
  setupDom()
  const createElement = document.createElement.bind(document)
  document.createElement = (tag: string) => Object.assign(createElement(tag), { querySelectorAll: () => [], querySelector: () => null })
  render(<I18nextProvider i18n={i18n}><SubmitPage /></I18nextProvider>)
  click(button("form.submitButton"))
  const field = find((props) => props.id === "submit-submitted-by")
  expect(find((props) => props.role === "alert" && props.id === field["aria-describedby"]).children).toBe(message)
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

  const rankings = [game.leaderboard.title, game.finalResults.standings, game.finalResults.overall, manager.showLeaderboard]
  expect(new Set(rankings)).toEqual(new Set([game.leaderboard.title]))

  const teams = ["red", "blue", "yellow", "green"].map((id) => game.teams[id])
  expect(teams).toEqual(animals)
  expect(new Set(teams).size).toBe(4)
  for (const color of colors) expect(teams).not.toContain(color)
  expect(game.flowerBattle.teams).toBeUndefined()

  for (const text of [
    game.hud.questionOf, game.stage?.choices, game.teams.balanceShort,
  ]) expect(text).toBeTruthy()
})
