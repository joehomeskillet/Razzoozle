import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { PhoneNotice } from "../../../features/game/phone/PhoneNotice"
import { useScene } from "../../../features/theme/scene"
import deGame from "../../../locales/de/game.json"
import frGame from "../../../locales/fr/game.json"

const i18n = createInstance()
void i18n.init({
  lng: document.documentElement.lang,
  initAsync: false,
  defaultNS: "game",
  resources: { de: { game: deGame }, fr: { game: frGame } },
})

function JoinNotice({ id }: { id: "full" | "locked" }) {
  useScene("start", "phone")
  return (
    <I18nextProvider i18n={i18n}>
      <div className="flex h-dvh flex-col">
        <PhoneNotice id={id} onAction={() => {}} onSecond={() => {}} />
      </div>
    </I18nextProvider>
  )
}

export const boards = {
  full: () => <JoinNotice id="full" />,
  locked: () => <JoinNotice id="locked" />,
}
