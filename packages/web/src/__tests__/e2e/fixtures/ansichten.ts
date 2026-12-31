// Every view of the projector inventory that shows HTML (30.12.2026, 1 to 82),
// the Design page (83) and the classic play options (85).
// A letter tells apart parts that one line bundles
// but that different components draw. contrast.spec.ts opens and measures them.
import { expect, type Page } from "@playwright/test"
import { EVENTS } from "../../../../../common/src/constants"
import type { Player, QuestionType, TeamStanding } from "../../../../../common/src/types/game"
import type { ExperiencePayload, ExperienceTransition, FlowerBattleSeasonKind } from "../../../../../common/src/types/game/experience"
import type { Status, StatusDataMap } from "../../../../../common/src/types/game/status"
import common from "../../../locales/de/common.json" with { type: "json" }
import paired from "../../../locales/de/display.json" with { type: "json" }
import errors from "../../../locales/de/errors.json" with { type: "json" }
import hud from "../../../locales/de/experience_hud.json" with { type: "json" }
import game from "../../../locales/de/game.json" with { type: "json" }
import joinCopy from "../../../locales/de/join.json" with { type: "json" }
import manager from "../../../locales/de/manager.json" with { type: "json" }

export interface Ansicht {
  /** Number in the inventory. */
  id: string
  name: string
  audience: "presenter" | "display" | "player"
  /** Absent on pages outside a game. */
  status?: Status
  teams?: boolean
  data?: object
  /** Names in the game. */
  players?: string[]
  experience?: ExperienceTransition
  /** Default: the page of the audience in a running game. */
  path?: string
  /** Selector to wait for: the part that comes last. */
  shows: string
  /** Texts only this view has. Unless all of them are measured, the view counts as not measured. */
  content: string[]
  /** Include the time bar in the contrast measurement. */
  timeBar?: true
  /** Browser setup before route guards run. */
  beforeOpen?: (page: Page) => Promise<void>
  /** Last step before the view is ready. */
  act?: (page: Page, game: Game) => Promise<unknown>
  /** Moves on by itself: ms until the measurement, instead of 2000. */
  settle?: number
  /** Pages at arm's length have no minimum size for the last row. */
  stage?: false
  /** Without WebGL a scene takes the canvas renderer. With "pending" it loads for good. */
  webgl?: "none" | "pending"
}

/** What the server would send, and the end of the connection. */
export interface Game {
  receive: (event: string, ...args: unknown[]) => Promise<unknown>
  drop: () => Promise<void>
}

export const GAME_ID = "game-1"
export const INVITE_CODE = "123450"

/** Lines of the inventory without a row above, and why. */
export const NICHT_DARSTELLBAR: Record<string, string> = {
  80: "Leerer Bildschirm ohne Text, geprüft in A2",
}

/** Presenter-only controls and countdown. Their contrast still counts. */
export const AUSNAHMEN = [
  { selector: '[data-testid="presenter-auto-countdown"]', grund: "Zeigt der Lehrperson die Wartezeit der Automatik an." },
  { selector: '[data-testid="podium"] button', text: game.recap.sticker.create, grund: "Exportiert den Sticker am Gerät der Lehrperson." },
  { selector: '[data-testid="recap-sequence"] button', text: game.recap.pause, grund: "Hält den Rückblick für die Lehrperson an." },
  { selector: '[data-testid="recap-sequence"] button', text: common.skip, grund: "Überspringt den Rückblick auf dem Gerät der Lehrperson." },
  { selector: 'button[data-testid="recap-advance"], button[data-testid="recap-final-advance"]', text: game.recap.advance, grund: "Schaltet den Rückblick von Hand weiter." },
  { selector: 'button[data-testid="balance-teams-btn"]', text: manager.balanceTeams, grund: "Teilt Teams auf Anweisung der Lehrperson neu ein." },
  { selector: 'button[data-testid="join-qr"]', text: game.enlargeQr, grund: "Öffnet den grossen QR-Code auf Anweisung der Lehrperson." },
]

const NAMES = ["Lena", "Jonas", "Mia", "Elif", "Noah", "Amir", "Sofia", "Luca", "Anna", "Leon", "Zoé", "Nico", "Lara", "Tim", "Aline", "Matteo", "Emma", "Levin", "Nora", "Diego", "Alina", "Julian", "Selina", "Finn", "Chiara", "Samuel", "Yara", "Robin", "Malin", "Kian", "Léonie", "Ben", "Jana", "Arda", "Ronja", "Gian", "Fiona", "Milo", "Hanna", "Livio"]
const SURNAMES = ["Zimmermann", "Keller", "Wüthrich", "Yıldız", "Ammann", "Haddad", "Rossi", "Brunner", "Meier", "Schneider", "Favre", "Baumgartner"]
const TEAM_IDS = ["red", "blue", "green", "yellow"]
const avatar = (name: string) => `dicebear:people:${name}`

export const roster = (names: string[], teams = false): Player[] => names.map((username, i) => ({
  id: `player-${i}`, clientId: `client-${i}`, connected: true, username, avatar: avatar(username),
  points: Math.max(0, 9400 - i * 310), streak: i % 4, ...(teams && { teamId: TEAM_IDS[i % 4] }),
}))

/** Ties the data to the message it belongs to. */
const state = <S extends Status>(status: S, data: StatusDataMap[S]) => ({ status, data })

const lobby = state("SHOW_ROOM", { text: "game:waitingForPlayers", inviteCode: INVITE_CODE })
const PIN = '[data-testid="game-pin"]'
const QUESTION = '[data-testid="question-text"]'
const ANSWERS = '[data-testid="responses-view"]'

const MAP = "/media/karte.svg"
const image = { type: "image", url: MAP } as const
const choice = { question: "Wie heisst die Bundesstadt der Schweiz?", answers: ["Zürich", "Bern", "Genf", "Basel"] }
const long = {
  question: "Welche Aussage beschreibt am besten, weshalb das Wasser im Rheinfall bei Schaffhausen im Frühsommer besonders hoch steht, obwohl es in dieser Zeit im Mittelland oft tagelang gar nicht regnet?",
  answers: ["Weil der Schnee in den Alpen schmilzt und das Schmelzwasser über den Bodensee in den Rhein fliesst", "Weil die Stauseen im Tessin geleert werden", "Weil die Nordsee bei Flut Wasser zurückdrückt", "Weil im Winter mehr Wasser aus Quellen kommt als im Sommer"],
}

type Question<S extends Status> = Partial<StatusDataMap[S]> & { question: string }
const ask = (type: QuestionType, data: Question<"SELECT_ANSWER">) =>
  state("SELECT_ANSWER", { type, time: 60, totalPlayer: 24, ...data })
/** The question on the classic stage, with its clock. */
const stage = (type: QuestionType, data: Question<"SELECT_ANSWER">, ...content: string[]) =>
  ({ ...ask(type, data), shows: QUESTION, content: [data.question, ...content], timeBar: true as const })
const solve = (type: QuestionType, data: Question<"SHOW_RESPONSES">, ...content: string[]) => ({
  ...state("SHOW_RESPONSES", { type, answers: [], solutions: [], responses: {}, ...data }), shows: ANSWERS, content: [data.question, ...content],
})

const standings: TeamStanding[] = [["red", 21_400], ["green", 18_200], ["blue", 12_900], ["yellow", 0]]
  .map(([teamId, points], i) => ({ teamId: String(teamId), points: Number(points), playerCount: 3, rank: i + 1 }))
const board = (count: number, moved = false): StatusDataMap["SHOW_LEADERBOARD"] => {
  const leaderboard = roster(NAMES.slice(0, count))
  return { leaderboard, oldLeaderboard: moved ? [...leaderboard.slice(3), ...leaderboard.slice(0, 3)] : leaderboard }
}
const finished = (count: number, data: Partial<StatusDataMap["FINISHED"]> = {}) =>
  state("FINISHED", { subject: "Schweizer Geografie", top: roster(NAMES.slice(0, count)), endScreen: "full", ...data })

const projection = {
  displayResults: roster(NAMES.slice(0, 24)).map(({ username, points }, i) => ({ username, points, rank: i + 1 })),
  teamStandings: standings,
}
const background = { seed: "7", recipeVersion: 1 }
type Mode = "flowerBattle" | "pyramidClimb" | "deepSeaEscape"
const payloads: Record<Mode, ExperiencePayload> = {
  flowerBattle: { mode: "flowerBattle", data: { state: {
    phase: "round1", powerups: [], background,
    teams: TEAM_IDS.map((name, i) => ({ name, members: ["a", "b", "c"], hp: 100, shield: 0, effects: [], growthStage: 8 - i, sunPoints: 2 })),
  } } },
  pyramidClimb: { mode: "pyramid", data: { stepCount: 12, background, teamSteps: TEAM_IDS.map((teamId, i) => ({
    teamId, name: teamId, rank: i + 1, score: 4000 - i * 300, step: 9 - i * 2, delta: 1, answeredCount: 2, memberCount: 3,
  })) } },
  deepSeaEscape: { mode: "deepSea", data: { background, players: roster(NAMES.slice(0, 20)).map(({ id, username, points }, i) => ({
    playerId: id, name: username, rank: i + 1, score: points, streak: 0, answered: i % 2 === 0, progress: Math.max(0, 1 - i * 0.04),
  })) } },
}
const world = (mode: Mode, phase = "question", more: Partial<ExperienceTransition> = {}): ExperienceTransition => ({
  mode, phase, answered: 4, total: 12, revision: 1, phaseDurationMs: 60_000, payload: payloads[mode], ...more,
})
const gardenIn = (current: FlowerBattleSeasonKind) => {
  const garden = structuredClone(payloads.flowerBattle) as Extract<ExperiencePayload, { mode: "flowerBattle" }>
  garden.data.state.season = {
    mode: "balanced", current, roundsPerSeason: [1, 1, 1, 1], totalScoredRounds: 4,
    completedEligibleScoredRoundOrdinal: 3, activeWeather: { kind: "rain", roundsRemaining: 1 },
  }
  return { payload: garden }
}
const results = { terminalView: "final_results", resultsProjection: projection } as const
const overall = { terminalView: "recap_leaderboard", resultsProjection: projection } as const
const SUN = hud.flowerBattlePresenter.sunPoints.label
const ANSWERED = hud.answerCounter.suffix
const SCENE = '[data-ready="true"] canvas'
const FINALE = '[data-testid="finale-container"]'
const OVERALL = '[data-testid="final-standings"]'

/** The last step stands, after eight seconds. */
const PODIUM = '[data-testid="podium"] .anim-balanced'

/** The end of the game reaches a running scene, which closes for two seconds before the results. */
const finale = (mode: Mode, more: Partial<ExperienceTransition> = {}): Pick<Ansicht, "beforeOpen" | "act" | "shows" | "settle"> => ({
  shows: SCENE,
  settle: 0,
  beforeOpen: (page) => page.clock.install(),
  act: async (page, { receive }) => {
    await page.locator(SCENE).waitFor({ timeout: 60_000 })
    // Hold the scene halfway through its finale even if the measurement is delayed.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
    await receive(EVENTS.EXPERIENCE.TRANSITION, world(mode, "game_complete", { ...results, ...more, revision: 2 }))
    await page.clock.runFor(1000)
  },
})

const presenter = "presenter", display = "display"

const managerSession = async (page: Page) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("razzoozle_auth_state", JSON.stringify({ token: "fixture", role: "admin", username: "Test" }))
  })
}

export const DESIGN_VIEW: Ansicht = {
  id: "83", name: "Design", audience: presenter,
  path: "/manager/config/design", stage: false, shows: '[data-testid="design-save-btn"]',
  // The screens in the two frames are measured in their own views.
  content: [manager.design.logoHint, manager.design.colorHint, manager.design.test],
  beforeOpen: managerSession,
  act: (_page, { receive }) => receive(EVENTS.MANAGER.CONFIG, { quizz: [], results: [], submissions: [] }),
}

export const ANSICHTEN: Ansicht[] = [
  // Lobby
  { id: "1", name: "Warteraum leer", audience: presenter, ...lobby, players: [], shows: PIN, content: [game.waitingForPlayers] },
  { id: "2", name: "Warteraum, 20 Kinder", audience: presenter, ...lobby, players: NAMES.slice(0, 20), shows: PIN, content: ["Lena", "Diego"] },
  { id: "3", name: "Warteraum, 24 Kinder", audience: presenter, ...lobby, players: NAMES.slice(0, 24), shows: PIN, content: ["Lena", "Finn"] },
  { id: "4", name: "Warteraum, 45 Kinder", audience: presenter, ...lobby, players: [...NAMES, ...SURNAMES.slice(0, 5)], shows: '[data-testid="roster-overflow-btn"]', content: ["Lena", game.lobby.showAll] },
  { id: "5", name: "Warteraum, Klasse mit Nachnamen", audience: presenter, ...lobby, players: SURNAMES.map((name, i) => `${NAMES[i]} ${name}`), shows: PIN, content: ["Lena Zimmermann", "Nico Baumgartner"] },
  { id: "6", name: "Warteraum, ungleiche Teams", audience: presenter, teams: true, ...lobby, players: NAMES.slice(0, 6), shows: '[data-testid="teams-unbalanced-badge"]', content: [game.teams.unbalanced, manager.balanceTeams],
    act: (_page, { receive }) => receive(EVENTS.MANAGER.NEW_PLAYER, { ...roster(NAMES.slice(0, 6), true)[1], teamId: "red" }) },
  { id: "7", name: "Warteraum, 24 Kinder in Teams", audience: presenter, teams: true, ...lobby, players: NAMES.slice(0, 24), shows: '[data-testid="team-roster-counts"]', content: ["Finn", manager.balanceTeams] },
  { id: "8", name: "QR-Code gross", audience: presenter, ...lobby, players: NAMES.slice(0, 12), shows: '[role="alertdialog"]', content: [game.gamePinLabel],
    act: (page) => page.getByTestId("join-qr").first().click() },
  { id: "9", name: "Anzeige koppeln", audience: presenter, ...lobby, players: NAMES.slice(0, 12), shows: "#display-control-popover", content: [manager.satellite.codeLabel],
    act: (page) => page.locator('[aria-controls="display-control-popover"]').click() },
  // The presenter-only dialogs cover the stage. They are read at arm's length.
  { id: "10a", name: "Kind entfernen", audience: presenter, stage: false, ...lobby, players: NAMES.slice(0, 12), shows: '[data-testid="kick-confirm-btn"]', content: [manager.kickPlayer.title],
    act: (page) => page.getByTestId("kick-btn-player-0").click() },
  { id: "10b", name: "Spiel beenden", audience: presenter, stage: false, ...lobby, players: NAMES.slice(0, 12), shows: '[role="alertdialog"]', content: [manager.after.exitTitle],
    act: (page) => page.getByTestId("presenter-toolbar").locator("button:has(.lucide-log-out)").click() },
  { id: "10c", name: "Startwarnung", audience: presenter, stage: false, teams: true, ...lobby, players: NAMES.slice(0, 1), shows: '[role="alertdialog"]', content: [manager.startWarning.title],
    act: (_page, { receive }) => receive(EVENTS.MANAGER.START_WARNING, { gameId: GAME_ID, reason: "teamSetupIncomplete", confirmedRequired: true }) },
  { id: "11", name: "Gekoppelter Warteraum, 40 Kinder", audience: display, status: "SHOW_ROOM", players: NAMES, shows: PIN, content: ["Lena", "450"],
    data: { ...lobby.data, totalPlayers: 40, lobbyPlayers: roster(NAMES).map(({ id, username, avatar }) => ({ id, username, avatar, teamId: null })) } },
  // Start
  { id: "12", name: "Quiztitel", audience: presenter, ...state("SHOW_START", { time: 3, subject: "Schweizer Geografie" }), shows: "h2", content: ["Schweizer Geografie"] },
  { id: "13", name: "Countdown", audience: display, ...state("SHOW_START", { time: 3, subject: "Schweizer Geografie" }), shows: '[data-testid="start-countdown"]', content: ["3"],
    act: (_page, { receive }) => receive(EVENTS.GAME.START_COOLDOWN) },
  { id: "14", name: "Vorschau", audience: presenter, ...state("SHOW_PREPARED", { totalAnswers: 4, questionNumber: 2, type: "choice" }), shows: "h2", content: ["Frage 2 von 6"] },
  // Question
  { id: "15", name: "Lesezeit", audience: presenter, ...state("SHOW_QUESTION", { ...choice, cooldown: 60 }), shows: QUESTION, content: [choice.question], timeBar: true },
  { id: "16", name: "Mehrfachwahl", audience: presenter, ...stage("choice", choice, "Zürich", "Basel") },
  { id: "16b", name: "Mehrfachwahl, kurz vor Ablauf", audience: presenter, ...stage("choice", choice, "5 s"),
    act: (_page, { receive }) => receive(EVENTS.GAME.COOLDOWN, 5) },
  { id: "17", name: "Langer Text", audience: presenter, ...stage("choice", long, long.answers[3]!) },
  { id: "18", name: "Mit Bild", audience: presenter, ...stage("choice", { ...choice, media: image }, "Basel"), shows: 'img[src$="karte.svg"]' },
  { id: "19", name: "Mit Video", audience: presenter, ...stage("choice", { ...choice, media: { type: "video", url: "/sounds/ambient/garden-ambient.mp3" } }, "Basel"), shows: "video" },
  { id: "20", name: "Mit Ton", audience: presenter, ...stage("choice", { ...choice, media: { type: "audio", url: "/sounds/ambient/garden-ambient.mp3" } }, "Basel"), shows: "audio" },
  { id: "21", name: "Wahr/Falsch", audience: presenter, ...stage("boolean", { question: "Die Schweiz hat vier offizielle Landessprachen.", answers: ["Wahr", "Falsch"] }, "Wahr", "Falsch") },
  { id: "22", name: "Mehrere richtig", audience: presenter, ...stage("multiple-select", { question: "Welche Zahlen sind Primzahlen?", answers: ["2", "3", "4", "6"] }, "2", "6") },
  { id: "23", name: "Umfrage", audience: presenter, ...stage("poll", { question: "Welche Jahreszeit magst du am liebsten?", answers: ["Frühling", "Sommer", "Herbst", "Winter"] }, "Winter") },
  { id: "24", name: "Schieberegler", audience: presenter, ...stage("slider", { question: "Wie viele Kantone hat die Schweiz?", min: 1, max: 40, step: 1 }, "1", "40") },
  { id: "25", name: "Eintippen", audience: presenter, ...stage("type-answer", { question: "Wie heisst der höchste Berg der Schweiz?" }) },
  { id: "26", name: "Satz bauen", audience: presenter, ...stage("sentence-builder", { question: "Bilde einen Satz aus den Wörtern.", shuffledChunks: ["fahren wir", "Im Winter", "in die Berge", "mit dem Zug"] }, "in die Berge") },
  { id: "27", name: "Wortarten", audience: presenter, ...stage("wortarten", { question: "Bestimme die Wortarten im Satz.", sentence: "Der Hund läuft schnell", tokens: ["Der", "Hund", "läuft", "schnell"], posSet: ["Nomen", "Verb", "Adjektiv", "Artikel", "Adverb"] }, "schnell") },
  { id: "28", name: "Reihenfolge", audience: presenter, ...stage("sequencing", { question: "Bringe die Schritte beim Teekochen in die richtige Reihenfolge.", shuffledItems: [{ id: "c", label: "Fünf Minuten warten" }, { id: "a", label: "Wasser kochen" }, { id: "d", label: "Teebeutel herausnehmen" }, { id: "b", label: "Heisses Wasser eingiessen" }] }, "Wasser kochen") },
  { id: "29", name: "Lücken", audience: presenter, ...stage("fill-blank", { question: "Ergänze den Satz.", segments: ["Der Rhein entspringt im Kanton ", " und mündet in die ", "."], slotOptions: [["Graubünden", "Bern", "Uri"], ["Nordsee", "Ostsee", "Adria"]] }, "und mündet in die", "Graubünden", "Adria") },
  { id: "30", name: "Zuordnen", audience: presenter, ...stage("matching", { question: "Ordne jedem Land seine Hauptstadt zu.", matchItems: ["Frankreich", "Deutschland", "Italien"].map((label) => ({ label, options: ["Paris", "Berlin", "Rom"] })) }, "Italien", "Paris", "Berlin", "Rom") },
  { id: "31", name: "Ort markieren", audience: presenter, ...stage("drop-pin", { question: "Markiere Italien auf der Karte.", media: image, hotspotSpace: "image" }), shows: 'img[src$="karte.svg"]' },
  { id: "32", name: "Ideen sammeln", audience: presenter, ...stage("brainstorm", { question: "Nenne einen Vorteil von Velofahren.", answers: ["Bewegung", "Keine Abgase"] }, "Bewegung") },
  { id: "33", name: "Sicherheit", audience: presenter, ...stage("confidence", { question: "Wie sicher bist du beim Bruchrechnen?", answers: ["Sehr sicher", "Unsicher", "Geraten"] }, "Unsicher", "Geraten") },
  { id: "34", name: "Merktext", audience: presenter, ...stage("micro-lesson", { question: "Wusstest du das?", answers: ["Der Aletschgletscher ist der grösste Gletscher der Alpen."] }, "Der Aletschgletscher ist der grösste Gletscher der Alpen.") },
  { id: "35", name: "Wortwolke", audience: presenter, ...stage("word-cloud", { question: "Nenne ein Wort, das dir zum Sommer einfällt.", answers: ["Sonne", "Meer"] }, "Sonne") },
  // Reveal
  { id: "36", name: "Auflösung Balken und Kacheln", audience: presenter, ...solve("choice", { ...choice, solutions: [1], responses: { 0: 5, 1: 14, 2: 4, 3: 1 } }, "14", "Bern") },
  { id: "37a", name: "Auflösung Schätzwert", audience: presenter, ...solve("slider", { question: "Wie viele Kantone hat die Schweiz?", correct: 26, averageGuess: 22.4 }, "26") },
  { id: "37b", name: "Auflösung Rechenergebnis", audience: presenter, ...solve("mathematik", { question: "Was ist 6 mal 7?", correctAnswer: "42", textResponses: { 42: 9, 45: 3 } }, "42") },
  { id: "38", name: "Auflösung Eintippen", audience: presenter, ...solve("type-answer", { question: "Wie heisst der höchste Berg der Schweiz?", acceptedAnswers: ["Dufourspitze"], matchMode: "normalized", textResponses: { dufourspitze: 9, matterhorn: 5, eiger: 2, dom: 1 } }, "matterhorn") },
  { id: "39", name: "Auflösung Satz bauen", audience: presenter, ...solve("sentence-builder", { question: "Bilde einen Satz aus den Wörtern.", correctChunks: ["Im Winter", "fahren wir", "mit dem Zug", "in die Berge"] }, game.sentenceBuilder.correctSentence, "in die Berge") },
  { id: "40", name: "Auflösung Ort markieren", audience: presenter, ...solve("drop-pin", { question: "Markiere Italien auf der Karte.", correctHotspotIndex: 0, dropPin: { imageUrl: MAP, hotspotSpace: "image", hotspots: [{ x: 0.42, y: 0.6, w: 0.14, h: 0.2 }] } }, game.dropPin.correctLocation), shows: '[data-testid="drop-pin-reveal"]' },
  { id: "41a", name: "Auflösung Wortwolke", audience: presenter, ...solve("word-cloud", { question: "Nenne ein Wort, das dir zum Sommer einfällt.", textResponses: { sonne: 6, glace: 4, badi: 3, ferien: 2, meer: 1 } }, "glace") },
  { id: "41b", name: "Auflösung Ideen", audience: presenter, ...solve("brainstorm", { question: "Nenne einen Vorteil von Velofahren.", textResponses: { bewegung: 6, "keine abgase": 4, gesund: 3, "spart geld": 1 } }, "keine abgase") },
  { id: "42", name: "Auflösung Merktext", audience: presenter, ...solve("micro-lesson", { question: "Wusstest du das?", answers: ["Der Aletschgletscher ist der grösste Gletscher der Alpen."], solutions: [0], responses: { 0: 20 } }) },
  // Between the questions
  { id: "43", name: "Höhepunkte der Runde", audience: presenter, shows: '[data-testid="recap-sequence"]', content: [game.roundRecap.title, "Lena"],
    ...state("SHOW_ROUND_RECAP", { round: 1, roundRecap: [{ key: "fastest_finger", winnerName: "Lena", winnerAvatar: avatar("Lena"), value: 1500 }, { key: "streak", winnerName: "Mia", value: 3 }, { key: "rank_climber", winnerName: "Noah", value: 4 }] }) },
  { id: "44", name: "Rangliste", audience: presenter, ...state("SHOW_LEADERBOARD", { ...board(24), view: "top5" }), shows: '[data-testid="leaderboard-table"]', content: ["Lena", "Noah", "und 19 weitere"] },
  { id: "45", name: "Rangliste nach Bewegung", audience: presenter, ...state("SHOW_LEADERBOARD", { ...board(24, true), leaderboard: board(24).leaderboard.map((p, i) => i ? p : { ...p, achievements: ["first_correct"] }) }), shows: '[data-testid="leaderboard-table"]',
    content: ["Lena", "21", game.achievementBanner.wins.replace("{{trophy}}", game.achievements.first_correct.name)] },
  { id: "46", name: "Team-Rangliste", audience: presenter, teams: true, ...state("SHOW_LEADERBOARD", { ...board(12), view: "top5", teamStandings: standings }), shows: '[data-testid="leaderboard-table"]', content: [game.teams.red, "Lena"] },
  { id: "46b", name: "Rangliste, ganze Klasse in Teams", audience: presenter, teams: true, ...state("SHOW_LEADERBOARD", { ...board(24), teamStandings: standings }), shows: '[data-testid="team-strip"]', content: [game.teams.red, "Lena", "Finn"] },
  { id: "47a", name: "Pause", audience: presenter, ...state("PAUSED", {}), shows: '[data-testid="resume-game"]', content: [game.pause.paused, game.pause.resumeGame] },
  { id: "47b", name: "Pause, gekoppelt", audience: display, ...state("PAUSED", {}), shows: "h2", content: [game.pause.paused, game.pause.resumeHint] },
  { id: "48", name: "Automatik", audience: presenter, ...state("SHOW_LEADERBOARD", { ...board(24), autoMode: true } as StatusDataMap["SHOW_LEADERBOARD"]), shows: '[data-testid="presenter-auto-countdown"] [role="timer"]', content: ["Lena"],
    act: (_page, { receive }) => receive(EVENTS.MANAGER.AUTO_ADVANCE_STATUS, { gameId: GAME_ID, screen: "SHOW_LEADERBOARD", remainingMs: 20_000, deadlineAtServerMs: Date.now() + 20_000 }) },
  { id: "49", name: "QR-Code während des Spiels", audience: presenter, ...ask("choice", choice), shows: '[role="alertdialog"]', content: [game.rejoin],
    act: (page) => page.getByTestId("presenter-toolbar").locator("button:has(.lucide-qr-code)").click() },
  { id: "50", name: "Verbindung weg", audience: presenter, ...ask("choice", choice), shows: '[data-testid="offline-cover"]', content: [common.reconnecting],
    act: (_page, { drop }) => drop() },
  // End
  { id: "51", name: "Auszeichnungen", audience: presenter, shows: '[data-testid="recap-sequence"]', content: [game.recap.awardsTitle, "Lena"],
    ...finished(24, { recap: { superlatives: [{ key: "fastest_finger", winnerName: "Lena", winnerAvatar: avatar("Lena"), value: 604 }, { key: "longest_streak", winnerName: "Mia", value: 5 }] } }) },
  { id: "52", name: "Podest", audience: presenter, ...finished(24), shows: PODIUM, content: ["Lena", "Jonas", "Mia", "Elif"] },
  { id: "53", name: "Podest mit einem Kind", audience: presenter, ...finished(1), shows: '[data-testid="podium"]', content: [game.podium.firstPlace, "Lena"],
    // A single step does not sway. It is up after six seconds.
    act: (page) => page.waitForTimeout(6000) },
  { id: "54", name: "Podest, Schluss «Privat»", audience: presenter, ...finished(12, { endScreen: "private" }), shows: PODIUM, content: ["Lena", "Jonas", "Mia"] },
  { id: "55", name: "Podest mit Teams", audience: presenter, teams: true, ...finished(12, { teamStandings: standings }), shows: PODIUM, content: [game.teams.red, "Lena", "Elif"] },
  { id: "56", name: "Gesamtrangliste", audience: presenter, ...finished(24), experience: { mode: "classic", phase: "game_complete", ...overall }, shows: OVERALL, content: [game.finalResults.overall, "Lena"] },
  // Game worlds
  { id: "57", name: "Spielwelt, Warteraum", audience: presenter, teams: true, ...lobby, players: NAMES.slice(0, 12), shows: '[data-testid="team-roster-counts"]', content: ["450", manager.balanceTeams] },
  { id: "58", name: "Spielwelt lädt", audience: presenter, teams: true, ...state("SHOW_START", { time: 3, subject: "Schweizer Geografie" }), experience: world("flowerBattle", "intro", { subject: "Schweizer Geografie" }), webgl: "pending", shows: '[data-ready="false"]', content: ["Schweizer Geografie"] },
  { id: "58b", name: "Spielwelt lädt, gekoppelt", audience: display, ...state("SHOW_START", { time: 3, subject: "Schweizer Geografie" }), experience: world("deepSeaEscape", "intro", { subject: "Schweizer Geografie" }), webgl: "pending", shows: '[data-ready="false"]', content: ["Schweizer Geografie"] },
  { id: "59", name: "Blüten-Battle, Frage", audience: presenter, teams: true, ...ask("choice", choice), experience: world("flowerBattle"), shows: SCENE, content: [SUN, ANSWERED] },
  { id: "59b", name: "Blüten-Battle, gekoppelte Frage", audience: display, teams: true, ...ask("choice", choice), experience: world("flowerBattle"), shows: SCENE, content: ["von 12", SUN, ANSWERED] },
  { id: "60", name: "Blüten-Battle, Einsatz", audience: presenter, teams: true, ...solve("choice", { ...choice, solutions: [1] }), experience: world("flowerBattle", "resolution"),
    shows: '[data-testid="flower-event-bubble-card"]', content: [SUN, "Team Wolf: Saurer Regen"], settle: 0,
    act: async (page, { receive }) => {
      await page.locator(SCENE).waitFor({ timeout: 60_000 })
      // Play the entrance without letting the three-second message expire under load.
      await page.clock.install()
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
      await receive(EVENTS.FLOWER_BATTLE.POWERUP_APPLIED, { gameId: GAME_ID, sourceTeamId: "green", optionId: "acid_rain", targetTeamId: "blue", applied: {} })
      const bubble = page.getByTestId("flower-event-bubble")
      await bubble.waitFor({ state: "attached" })
      await page.clock.runFor(400)
      await expect(bubble).toHaveCSS("opacity", "1")
    } },
  { id: "61", name: "Blüten-Battle, Jahreszeit", audience: presenter, teams: true, ...ask("choice", choice), experience: world("flowerBattle", "question", gardenIn("winter")), shows: SCENE, content: [hud.flowerBattlePresenter.season.name.winter, ANSWERED] },
  { id: "62", name: "Blüten-Battle, Finale", audience: presenter, teams: true, ...finished(12), experience: world("flowerBattle"), ...finale("flowerBattle", gardenIn("finale")), content: [SUN, hud.flowerBattlePresenter.season.name.finale] },
  { id: "63", name: "Pyramide, Frage", audience: presenter, teams: true, ...ask("choice", choice), experience: world("pyramidClimb"), shows: SCENE, content: [ANSWERED] },
  { id: "63b", name: "Pyramide, gekoppelte Frage", audience: display, teams: true, ...ask("choice", choice), experience: world("pyramidClimb"), shows: SCENE, content: ["von 12", ANSWERED] },
  { id: "63c", name: "Pyramide, Spielbeginn", audience: display, teams: true, ...state("SHOW_START", { time: 3, subject: "Schweizer Geografie" }), experience: world("pyramidClimb", "intro", { answered: 0, subject: "Schweizer Geografie" }), shows: SCENE, content: [game.finalResults.pyramidRanking] },
  { id: "64", name: "Pyramide, Finale", audience: presenter, teams: true, ...finished(12), experience: world("pyramidClimb"), ...finale("pyramidClimb"), content: [game.finalResults.pyramidRanking] },
  { id: "65", name: "Tiefsee, Frage", audience: presenter, ...ask("choice", choice), experience: world("deepSeaEscape"), shows: SCENE, content: [ANSWERED] },
  { id: "65b", name: "Tiefsee, gekoppelte Frage", audience: display, ...ask("choice", choice), experience: world("deepSeaEscape"), shows: SCENE, content: ["von 12", ANSWERED] },
  { id: "66", name: "Tiefsee, Finale", audience: presenter, ...finished(20), experience: world("deepSeaEscape"), ...finale("deepSeaEscape"), content: [manager.after.allPlaces] },
  { id: "67", name: "Spielwelt, Pause", audience: presenter, teams: true, ...state("PAUSED", {}), experience: world("flowerBattle"), shows: '[data-testid="resume-game"]', content: [game.pause.paused, game.pause.resumeGame],
    act: async (page) => {
      // The pause button can appear while the garden still shows its loading cover.
      await page.locator(SCENE).waitFor({ timeout: 60_000 })
      await page.getByTestId("plant-team-card").filter({ hasText: SUN }).first().waitFor({ timeout: 60_000 })
    } },
  { id: "68", name: "Spielwelt, Verbindung weg", audience: presenter, teams: true, ...ask("choice", choice), experience: world("pyramidClimb"), shows: '[data-testid="offline-cover"]', content: [common.reconnecting],
    act: async (page, { drop }) => {
      await page.locator(SCENE).waitFor({ timeout: 60_000 })
      await drop()
    } },
  { id: "69a", name: "Blüten-Battle, Endergebnis", audience: presenter, teams: true, ...finished(24, { teamStandings: standings }), experience: world("flowerBattle", "game_complete", results), shows: FINALE, content: [game.finalResults.standings, game.finalResults.flowerNoWinner] },
  { id: "69b", name: "Pyramide, Endergebnis", audience: presenter, teams: true, ...finished(24, { teamStandings: standings }), experience: world("pyramidClimb", "game_complete", results), shows: FINALE, content: [game.finalResults.standings, game.finalResults.pyramidRanking] },
  { id: "69c", name: "Tiefsee, Endergebnis", audience: presenter, ...finished(24), experience: world("deepSeaEscape", "game_complete", results), shows: FINALE, content: [game.finalResults.standings, "Lena", "Finn"] },
  { id: "70", name: "Spielwelt, Gesamtrangliste", audience: presenter, teams: true, ...finished(24), experience: world("flowerBattle", "game_complete", overall), shows: OVERALL, content: [game.finalResults.overall, "Lena"] },
  { id: "71", name: "Spielwelt ohne WebGL", audience: display, teams: true, ...ask("choice", choice), experience: world("flowerBattle"), webgl: "none", shows: SCENE, content: [SUN, ANSWERED] },
  // Pairing, waiting, errors
  { id: "72", name: "Kopplungsseite", audience: display, path: "/display", shows: "text=ABC123", content: ["ABC123", paired.enterCode],
    act: (_page, { receive }) => receive(EVENTS.DISPLAY.REGISTERED, { code: "ABC123" }) },
  { id: "73", name: "Kopplungsseite ohne Verbindung", audience: display, path: "/display", shows: `text=${common.connecting}`, content: [common.connecting], act: (_page, { drop }) => drop() },
  { id: "74a", name: "PIN-Eingabe", audience: display, path: "/display/play", shows: "form input", content: [game.pinLabel] },
  { id: "74b", name: "Falscher PIN", audience: display, path: "/display/play", shows: "text=Spiel nicht gefunden", content: [game.pinLabel, joinCopy.game.notFound],
    act: async (page, { receive }) => {
      await page.locator("form input").first().click()
      await page.keyboard.type("000000")
      await page.locator('form [type="submit"]').click()
      await receive(EVENTS.DISPLAY.PAIR_ERROR, "errors:game.notFound")
    } },
  { id: "75", name: "Kopplung verloren", audience: display, path: `/display/play?gameId=${GAME_ID}`, shows: '[role="alert"]', content: [paired.pairingLost],
    act: (_page, { receive }) => receive(EVENTS.MANAGER.UNAUTHORIZED) },
  { id: "76", name: "Wartet auf Spielstart", audience: display, path: `/display/play?gameId=${GAME_ID}`, shows: "text=Warten auf den Spielstart", content: [paired.waitingForGame] },
  { id: "77", name: "Gekoppelte Frage", audience: display, ...stage("choice", choice, "Zürich", "Basel") },
  { id: "78", name: "Seite nicht gefunden", audience: display, path: "/gibt-es-nicht", stage: false, shows: "[data-phone-board] button", content: [common.phone.notices.notFound.description, common.phone.notices.actions.pin] },
  { id: "79", name: "Fehlerseite", audience: display, path: "/display", stage: false, shows: "text=/Fehler|schief/", content: [errors.generic.title],
    act: (_page, { receive }) => receive(EVENTS.DISPLAY.REGISTERED, { code: { broken: 1 } }) },
  { id: "81", name: "Offline-Seite", audience: display, path: "/offline.html", stage: false, shows: "h1", content: [common.offlinePage.word, common.offlinePage.description] },
  { id: "82", name: "Anmeldung nach Sitzungsverlust", audience: presenter, path: `/manager?redirect=/party/manager/${GAME_ID}`, stage: false, shows: 'input[type="password"]', content: [common.entry.teachers] },
  DESIGN_VIEW,
  { id: "85", name: "Klassische Spieloptionen", audience: presenter, path: "/manager/config/play", stage: false,
    beforeOpen: managerSession, shows: '[data-testid="play-options-panel"]',
    content: [manager.play.ranking, manager.play.rankingTop5, manager.play.rankingAll],
    act: async (page, { receive }) => {
      await receive(EVENTS.MANAGER.CONFIG, {
        quizz: [{ id: "geografie", subject: "Schweizer Geografie" }], results: [], submissions: [],
        experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle",
      })
      await page.getByTestId("quizz-row-geografie").click()
      await page.getByTestId("play-options-btn").click()
      await page.getByTestId("leaderboard-select").scrollIntoViewIfNeeded()
    } },
]
