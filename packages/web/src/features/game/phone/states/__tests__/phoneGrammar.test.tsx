import type { Player, PlayerRecap } from "@razzoozle/common/types/game"
import PublicErrorPage from "@razzoozle/web/components/ErrorPage"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { cleanup, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FinishTeams } from "../FinishTeams"
import { PhoneFinish } from "../PhoneFinish"
import { PhoneTeamStanding } from "../PhoneTeamStanding"

vi.mock("../../FitText", () => ({
  FitText: ({ text }: { text: string }) => <span>{text}</span>,
}))
vi.mock("@tanstack/react-router", async (actual) => ({
  ...(await actual<typeof import("@tanstack/react-router")>()),
  useNavigate: () => () => {},
  useRouterState: () => "/",
}))

const files = import.meta.glob<Record<string, unknown>>("../../../../../locales/*/{game,common}.json", { eager: true, import: "default" })

function render(lng: string, node: ReactNode) {
  const i18n = createInstance()
  const bundle = (ns: string) => files[`../../../../../locales/${lng}/${ns}.json`]
  void i18n.init({ lng, initAsync: false, interpolation: { escapeValue: false }, resources: { [lng]: { game: bundle("game"), common: bundle("common") } } })
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>)
}

beforeEach(() => {
  setupDom()
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  usePlayerStore.setState({ gameId: null, player: { username: "Levin", points: 412 }, experienceTransition: null, pyramidTeamSteps: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const recap = (correct: number): PlayerRecap => ({
  myRecap: { rank: 9, correct, wrong: 4 - correct, accuracyPct: 0, fastestMs: null, peakStreak: 1, achievements: [] },
})
const top: Player[] = [{ id: "1", clientId: "n", username: "Nuria", points: 9840, connected: true, streak: 0 }]

it.each([
  ["de", "1’000’000"], ["en", "1,000,000"], ["es", "1.000.000"],
  ["fr", "1\u202f000\u202f000"], ["it", "1.000.000"], ["zh", "1,000,000"],
])("groups team points in %s", (lng, score) => {
  const html = render(lng, <PhoneTeamStanding standing={{ rank: 1, points: 1_000_000 }} team="yellow" />)
  expect(html).toContain(score)
})

it.each([
  ["es", "acierto de 4", "aciertos de 4"],
  ["fr", "bonne réponse sur 4", "bonnes réponses sur 4"],
  ["it", "risposta giusta su 4", "risposte giuste su 4"],
])("finish_right_count_agrees_in_%s", (lng, one, other) => {
  const finish = (correct: number) =>
    render(lng, <PhoneFinish data={{ subject: "Orte", rank: 9, playerCount: 10, top, recap: recap(correct) }} />)
  expect(finish(1)).toContain(`>${one}<`)
  expect(finish(2)).toContain(`>${other}<`)
})

it.each([
  ["de", "Dein Team Fuchs gewinnt"],
  ["en", "Your team Fox wins"],
  ["es", "Tu equipo Zorro gana"],
  ["fr", "Ton équipe Renard gagne"],
  ["it", "La tua squadra Volpe vince"],
  ["zh", "你的狐狸队获胜"],
])("own_winning_team_reads_as_a_sentence_in_%s", (lng, sentence) => {
  const html = render(lng, (
    <FinishTeams rows={[{ team: "red", own: true, wins: true, value: { kind: "points", n: 2 } }, { team: "blue", own: false, wins: false, value: { kind: "points", n: 1 } }]} format={String}>
      <p />
    </FinishTeams>
  ))
  expect(html).toContain(`>${sentence}<`)
})

it.each([
  ["de", "hinter Team Fuchs"],
  ["en", "behind Team Fox"],
  ["es", "detrás del equipo Zorro"],
  ["fr", "derrière l’équipe Renard"],
  ["it", "dietro la squadra Volpe"],
  ["zh", "落后于狐狸队"],
])("team_ahead_has_an_article_in_%s", (lng, sentence) => {
  const html = render(lng, <PhoneTeamStanding standing={{ rank: 2, points: 1, teamAhead: "red" }} team="yellow" />)
  expect(html).toContain(`>${sentence}<`)
})

it.each([
  ["zh", "这个页面不存在。"],
  ["es", "Esta página no existe."],
])("error_heading_is_joined_for_%s", (lng, heading) => {
  const html = render(lng, <PublicErrorPage error={Object.assign(new Error("x"), { status: 404 })} />)
  expect(html).toContain(`>${heading}</h1>`)
})
