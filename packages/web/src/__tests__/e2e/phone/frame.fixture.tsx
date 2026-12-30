import { STATUS } from "@razzoozle/common/types/game/status"
import { createInstance } from "i18next"
import { useState, type JSX, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { socketClient, SocketContext } from "../../../features/game/contexts/socket-context"
import type { PhoneSelection } from "../../../features/game/phone/answers/types"
import { LeaveBoard } from "../../../features/game/phone/leave"
import { PhoneFrame } from "../../../features/game/phone/PhoneFrame"
import { usePhoneGame } from "../../../features/game/phone/phoneGame"
import { PhoneQuestion } from "../../../features/game/phone/states/PhoneQuestion"
import { usePlayerStore } from "../../../features/game/stores/player"
import { useQuestionStore } from "../../../features/game/stores/question"
import { useScene } from "../../../features/theme/scene"
import deCommon from "../../../locales/de/common.json"
import deGame from "../../../locales/de/game.json"
import frCommon from "../../../locales/fr/common.json"
import frGame from "../../../locales/fr/game.json"

const { lang } = document.documentElement
const french = lang === "fr"
const i18n = createInstance()
void i18n.init({
  lng: lang, initAsync: false,
  resources: { de: { common: deCommon, game: deGame }, fr: { common: frCommon, game: frGame } },
})

const noop = () => {}

function Live({ connected = true, children }: { connected?: boolean; children: ReactNode }) {
  useState(() => {
    usePlayerStore.setState({ gameId: "frame", player: { username: "Lena", teamId: "yellow" }, totalPlayers: 24 })
    useQuestionStore.getState().setQuestionStates({ current: 6, total: 12 })
    usePhoneGame.setState({ synced: connected })
  })
  return (
    <I18nextProvider i18n={i18n}>
      <SocketContext.Provider value={{
        socket: socketClient, isConnected: connected, clientId: "frame", connect: noop, disconnect: noop, reconnect: noop,
      }}>
        {children}
      </SocketContext.Provider>
    </I18nextProvider>
  )
}

const choice: PhoneSelection = {
  question: french ? "Quelle est la ville fédérale de la Suisse\u202f?" : "Wie heisst die Bundesstadt der Schweiz?",
  type: "choice", answers: french ? ["Zurich", "Berne", "Genève", "Bâle"] : ["Zürich", "Bern", "Genf", "Basel"],
  time: 20, totalPlayer: 24,
}
const text: PhoneSelection = {
  ...choice, type: "type-answer", answers: undefined,
  question: french ? "Quel lac se trouve entre Lucerne et Flüelen\u202f?" : "Welcher See liegt zwischen Luzern und Flüelen?",
}

const question = (data: PhoneSelection, connected = true, band = true) => function QuestionFixture() {
  return (
    <Live connected={connected}>
      <PhoneFrame statusName={STATUS.SELECT_ANSWER} announcement="">
        <PhoneQuestion data={data} band={band ? "yellow" : undefined} />
      </PhoneFrame>
    </Live>
  )
}

function LeaveFixture() {
  useScene("work", "phone")
  return <Live><p>{french ? "Partie" : "Spiel"}</p><LeaveBoard open onStay={noop} onLeave={noop} /></Live>
}

export const boards: Record<string, () => JSX.Element> = {
  "73-team-question": question(choice),
  "73-double": question({ ...choice, bonus: true }),
  "73-practice": question({ ...text, practice: true }),
  // Turns up after a second, in the motion run.
  "13-connection-lost": question(choice, false, false),
  "13-connection-lost-typing": question(text, false),
  "90-leave": LeaveFixture,
}
