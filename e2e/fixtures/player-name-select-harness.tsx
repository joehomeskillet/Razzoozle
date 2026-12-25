// Mounts the real class-roster listbox without a server. The spec serves this
// bundle itself and drives it with the browser's own Tab, arrows and clicks.
import { createRoot } from "react-dom/client"
import { I18nextProvider, initReactI18next } from "react-i18next"
import i18n from "i18next"
import "@razzoozle/web/index.css"
import PlayerNameSelect from "@razzoozle/web/features/game/components/join/PlayerNameSelect"

const picks: number[] = []
window.picks = picks

await i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  defaultNS: "game",
  ns: ["game"],
  resources: { en: { game: {} } },
  interpolation: { escapeValue: false },
})

const roster = Array.from({ length: 15 }, (_, index) => ({
  studentId: index + 1,
  displayName: `Kind ${String(index + 1).padStart(2, "0")}`,
  alreadyJoined: index === 7,
}))

const root = document.getElementById("root")
if (!root) throw new Error("missing root")

createRoot(root).render(
  <I18nextProvider i18n={i18n}>
    <PlayerNameSelect
      roster={roster}
      value={null}
      onChange={(studentId) => {
        picks.push(studentId)
      }}
    />
    <button type="button">After roster</button>
  </I18nextProvider>,
)
