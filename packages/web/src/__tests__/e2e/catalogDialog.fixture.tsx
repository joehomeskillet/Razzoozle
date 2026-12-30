// Mounted by catalogDialog.spec.ts: the real catalog window, mode from the query string.
import "@fontsource-variable/rubik/wght.css"
import "@razzoozle/web/index.css"
import { CatalogQuestionModal } from "@razzoozle/web/features/manager/components/configurations/catalog/CatalogQuestionModal"
import common from "@razzoozle/web/locales/de/common.json"
import errors from "@razzoozle/web/locales/de/errors.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import quizz from "@razzoozle/web/locales/de/quizz.json"
import { createInstance } from "i18next"
import { createRoot } from "react-dom/client"
import { I18nextProvider, initReactI18next } from "react-i18next"

const mode = new URLSearchParams(window.location.search).get("mode") === "view" ? "view" : "add"
const entry = {
  id: "fremd",
  addedAt: "2025-12-21T12:00:00",
  canEdit: false,
  question: { question: "Wie hoch ist der Säntis?", answers: ["2502 m", "1800 m"], solutions: [0], cooldown: 5, time: 20 },
}
const close = () => {}

const i18n = createInstance()
await i18n.use(initReactI18next).init({ lng: "de", ns: ["common"], defaultNS: "common", resources: { de: { common, errors, manager, quizz } } })
createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18n}>
    <CatalogQuestionModal open mode={mode} editingEntry={mode === "view" ? entry : null} opener={null} onClose={close} onSaveStart={close} saving={false} />
  </I18nextProvider>,
)
