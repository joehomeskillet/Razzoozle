import type { Player } from "@razzoozle/common/types/game"
import { createInstance } from "i18next"
import { useLayoutEffect, useState } from "react"
import { I18nextProvider } from "react-i18next"
import { PhoneHead } from "../../../features/game/phone/PhoneHead"
import { PhoneFinish } from "../../../features/game/phone/states/PhoneFinish"
import { usePlayerStore } from "../../../features/game/stores/player"
import { useScene } from "../../../features/theme/scene"
import deCommon from "../../../locales/de/common.json"
import de from "../../../locales/de/game.json"
import deSubmit from "../../../locales/de/submit.json"
import frCommon from "../../../locales/fr/common.json"
import fr from "../../../locales/fr/game.json"
import frSubmit from "../../../locales/fr/submit.json"

const { lang, dataset } = document.documentElement
const long = dataset.phoneRun === "long"
const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false,
  resources: { de: { game: de, common: deCommon, submit: deSubmit }, fr: { game: fr, common: frCommon, submit: frSubmit } },
})
const top = ["Nuria", "Samuel", "Elif", "Amadou"].map((username, i): Player => ({
  id: String(i), clientId: username, username, points: [9840, 9415, 8960, 8720][i], connected: true, streak: 0,
}))
const medals = ["speedy_gonzales", "streak_5", "first_correct", "climber", "lucky_guess"]

interface Example {
  name: string
  subject?: string
  points: number
  rank: number
  correct: number
  trophies?: number
  privateGame?: boolean
  teams?: string[]
  own?: string
  flower?: boolean
  open?: "details" | "ranking" | "trophies"
}

function example({ name, subject = "Orte", points, rank, correct, trophies, privateGame, teams, own, flower, open }: Example) {
  const teamStandings = teams?.map((teamId, index) => ({
    teamId, playerCount: 6, points: long ? 1234567 - index : [48210, 45980, 31905, 28360][index],
    growthStage: flower ? [9, 7, 6, 5][index] : undefined,
  }))
  return function ExampleBoard() {
    useScene("podium", "phone")
    const [ready, setReady] = useState(false)
    useLayoutEffect(() => {
      usePlayerStore.setState({
        gameId: "finish",
        player: { username: long ? "W".repeat(40) : name, points: long ? 1234567 : points, teamId: own },
        experienceTransition: {
          mode: flower ? "flowerBattle" : "classic", phase: "gameComplete",
          resultsProjection: { displayResults: [], teamStandings, winnerTeamIds: flower ? ["yellow"] : undefined },
        },
      })
      setReady(true)
    }, [])
    useLayoutEffect(() => {
      if (ready && open) document.getElementById(`finish-${open}`)!.click()
    }, [ready])
    if (!ready) return null
    return (
      <I18nextProvider i18n={i18n}>
        <div className="flex h-dvh flex-col">
          <PhoneHead />
          <PhoneFinish data={{
            subject, top, rank, playerCount: 24, quizId: "orte", studyAllowed: true,
            endScreen: privateGame ? "private" : "full",
            recap: { myRecap: {
              correct, wrong: 12 - correct, peakStreak: 1, accuracyPct: 0, fastestMs: null,
              achievements: medals.slice(0, trophies ?? 0),
            } },
          }} />
        </div>
      </I18nextProvider>
    )
  }
}

const first = { name: "Nuria", points: 9840, rank: 1, correct: 11, trophies: 5 }
const upper = { name: "Levin", points: 6480, rank: 9, correct: 8, trophies: 2 }
const few = { name: "Mia", points: 412, rank: 23, correct: 1 }
const team = { name: "Elif", points: 4310, rank: 5, correct: 7, trophies: 1 }

export const boards = {
  "finish-sticker": example({ ...first, name: "Maximilian Alexander", subject: "Die erstaunliche Geografie der Schweizer Seen und Berge" }),
  finish15: example(first),
  finish16: example(upper),
  finish17: example({ ...first, open: "trophies" }),
  finish19: example({ ...team, teams: ["blue", "green"], own: "blue" }),
  finish20: example({ ...team, teams: ["green", "yellow", "red"], own: "yellow" }),
  finish21: example({ ...team, teams: ["red", "blue", "yellow", "green"], own: "green" }),
  finish30: example({ ...upper, open: "ranking" }),
  finish83: example({ ...team, name: "Lena", rank: 16, teams: ["yellow", "red", "blue", "green"], own: "yellow", flower: true }),
  finish84: example({ name: "Matteo", points: 3120, rank: 17, correct: 5 }),
  finish85: example(few),
  finish86: example({ ...few, trophies: 1, open: "details" }),
  finish87: example({ ...team, rank: 1, correct: 9, privateGame: true }),
}
