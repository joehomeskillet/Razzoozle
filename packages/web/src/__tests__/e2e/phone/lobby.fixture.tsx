import { EVENTS } from "@razzoozle/common/constants"
import { createInstance } from "i18next"
import { useEffect, useState, type JSX, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { SocketContext } from "../../../features/game/contexts/socket-context"
import AvatarPicker from "../../../features/game/components/join/AvatarPicker"
import { usePhoneGame } from "../../../features/game/phone/phoneGame"
import { PhoneRead } from "../../../features/game/phone/states/PhoneRead"
import { PhoneStart } from "../../../features/game/phone/states/PhoneStart"
import { PhoneWait } from "../../../features/game/phone/states/PhoneWait"
import { usePlayerStore } from "../../../features/game/stores/player"
import { useQuestionStore } from "../../../features/game/stores/question"
import { useScene, type Scene } from "../../../features/theme/scene"
import { resources } from "./locales"

const { lang, dataset } = document.documentElement
const french = lang === "fr"
const long = dataset.phoneRun === "long"
const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false, interpolation: { escapeValue: false }, resources,
})

const name = long ? "W".repeat(40) : "Lena"
const others: [string, string][] = [
  ["Ben", "red"], ["Chiara", "red"], ["Tim", "red"],
  ["David", "blue"], ["Hannah", "blue"], ["Sofia", "blue"], ["Zoe", "blue"],
  ["Elif", "yellow"], ["Noah", "yellow"], ["Mia", "yellow"], ["Jonas", "yellow"], ["Amadou", "yellow"],
  ["Fabio", "green"], ["Nuria", "green"],
]
const rosterOf = (players: [string, string][]) => players.map(([username, teamId]) => ({
  username: long ? username + "W".repeat(24) : username, teamId,
}))
const teamRoster = rosterOf(others)
/** The other 23 of a full class that joined with first name and surname. */
const fullRoster = rosterOf([
  "Lea Baumgartner", "Jonas Aeschlimann", "Emma Gerber", "Noah Zimmermann", "Sofia Schneeberger", "Leon Rüegsegger",
  "Matteo Brunner", "Mia Hofstetter", "Ben Hugentobler", "Anna Siegenthaler", "Alina Stalder", "Luca Bernasconi",
  "Chiara Leuenberger", "Nuria Schwarzenbach", "Finn Oberholzer", "Elif Yıldırım", "Tim Wüthrich", "Amadou Diallo",
  "Sara Lehmann", "Nico Burkhalter", "Hannah Kaufmann", "Fabio Ferrari", "Zoe Zurbuchen",
].map((username, i) => [username, ["red", "blue", "yellow", "green"][i % 4]!]))
let answer = (_payload: unknown) => {}
const socket = {
  id: "me",
  // Refuses every team, as the server does with one the game does not have.
  emit: (event: string, payload: { teamId: string }) => {
    if (event !== EVENTS.PLAYER.SELECT_TEAM) return
    answer({ leaderboard: teamRoster.map(player => ({ ...player, id: player.username })), refusedTeam: payload.teamId })
  },
  off: () => {},
  on: (event: string, handler: typeof answer) => {
    if (event === EVENTS.PLAYER.UPDATE_LEADERBOARD) answer = handler
  },
}

const lobby = { text: "game:waitingForPlayers" }
const teams = { ...lobby, teamMode: true, teamRoster }
const waiting = { text: "game:waitingForAnswers" }
const subject = french ? "Géographie de la Suisse" : "Schweizer Geografie"
const question = french ? "Quelle est la ville fédérale de la Suisse ?" : "Wie heisst die Bundesstadt der Schweiz?"

/** A picture drawn here, so that no file is needed. */
const media = {
  type: "image" as const,
  url: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="100%" height="100%" fill="teal"/><circle cx="50%" cy="50%" r="20%" fill="gold"/></svg>',
  )}`,
}
const animal = french ? "Quel animal vois-tu sur cette image ?" : "Welches Tier ist hier abgebildet?"

const refuse = () => document.querySelector<HTMLButtonElement>('[data-team="yellow"]')!.click()
/** The server has given a team while the choice is open. */
const giveIn = (roster: typeof teamRoster) => () => answer({ leaderboard: [...roster, { username: name, teamId: "yellow" }].map((player, i, all) => ({ ...player, id: i === all.length - 1 ? "me" : player.username })) })
/** A photo that is still being read. */
const upload = () => {
  HTMLImageElement.prototype.decode = () => new Promise(() => {})
  const chosen = new DataTransfer()
  chosen.items.add(new File([""], "photo.jpg", { type: "image/jpeg" }))
  const input = document.querySelector<HTMLInputElement>("input[type=file]")!
  input.files = chosen.files
  input.dispatchEvent(new Event("change", { bubbles: true }))
}

/** The scene is the one of the page: the question has its own, from reading to waiting. */
function board(scene: Scene, children: ReactNode, { teamId, act }: { teamId?: string; act?: () => void } = {}) {
  return function LobbyBoard(): JSX.Element {
    useScene(scene, "phone")
    useEffect(() => act?.(), [])
    useState(() => {
      usePlayerStore.setState({
        player: { username: name, points: 0, teamId, avatar: "dicebear:fun:lobby" }, totalPlayers: 24,
      })
      useQuestionStore.setState({ questionStates: scene === "question" ? { current: 6, total: 12 } : null })
      usePhoneGame.setState({ answered: { question: 6, count: 17 } })
    })
    return (
      <I18nextProvider i18n={i18n}>
        <SocketContext.Provider value={{ socket } as never}>
          <div className="flex h-dvh flex-col">{children}</div>
        </SocketContext.Provider>
      </I18nextProvider>
    )
  }
}

export const boards = {
  "01-saved": board("question", <PhoneWait data={waiting} waitAnswer="game:hud.answerSaved" />),
  "01-sending": board("question", <PhoneWait data={waiting} waitAnswer="game:sending" />),
  "43-joined": board("lobby", <PhoneWait data={lobby} />),
  "44-avatar": board("lobby", <AvatarPicker board onDone={() => {}} />),
  "44-uploading": board("lobby", <AvatarPicker board onDone={() => {}} />, { act: upload }),
  "45-teams": board("lobby", <PhoneWait data={teams} />),
  "45-refused": board("lobby", <PhoneWait data={teams} />, { act: refuse }),
  "45-own": board("lobby", <PhoneWait data={teams} />, { act: giveIn(teamRoster) }),
  "45-full": board("lobby", <PhoneWait data={{ ...teams, teamRoster: fullRoster }} />),
  "45-full-own": board("lobby", <PhoneWait data={{ ...teams, teamRoster: fullRoster }} />, { act: giveIn(fullRoster) }),
  "46-team": board("lobby", <PhoneWait data={{ ...teams, teamAssignment: "auto" }} />, { teamId: "yellow" }),
  "47-countdown": board("lobby", <PhoneStart data={{ time: 3, subject, questionCount: 12 }} />),
  "48-read": board("question", <PhoneRead data={{ question, cooldown: 3, bonus: true }} />),
  "48-picture": board("question", <PhoneRead data={{ question: animal, cooldown: 3, bonus: true, media }} />),
  "48-prepared": board("question", <PhoneRead data={{ totalAnswers: 4, questionNumber: 6 }} />),
}
