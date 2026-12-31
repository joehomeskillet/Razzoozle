import { createInstance, type ResourceKey } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import StudentList from "../schueler/StudentList"
import ClassList from "./ClassList"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("../labels/useLabelManager", () => ({ useLabelManager: () => ({ labels: [] }) }))

const localeFiles = import.meta.glob<ResourceKey>("../../../../../locales/*/{common,manager}.json", {
  eager: true,
  import: "default",
})
const noop = () => undefined

it.each([
  ["de", "Klasse auswählen: 3a", "Lernende auswählen: Mia Keller"],
  ["en", "Select class: 3a", "Select student: Mia Keller"],
  ["es", "Seleccionar clase: 3a", "Seleccionar alumno: Mia Keller"],
  ["fr", "Sélectionner la classe\u00a0: 3a", "Sélectionner l’élève\u00a0: Mia Keller"],
  ["it", "Seleziona classe: 3a", "Seleziona alunno: Mia Keller"],
  ["zh", "选择班级：3a", "选择学生：Mia Keller"],
])("names the checkbox of a class and of a student in %s", async (lng, className, studentName) => {
  const i18n = createInstance()
  const ns = ["common", "manager"]
  await i18n.init({
    lng, ns, fallbackLng: false,
    resources: { [lng]: Object.fromEntries(ns.map((name) => [name, localeFiles[`../../../../../locales/${lng}/${name}.json`]])) },
  })
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ClassList classes={[{ id: 1, name: "3a", createdAt: "" }]} onToggleSelect={noop} onEditClass={noop}
        onDeleteClass={noop} onAddStudent={noop} onEditStudent={noop} onDeleteStudent={noop} />
      <StudentList students={[{ id: 7, displayName: "Mia Keller", classes: [] }]} classes={[]} onToggleSelect={noop}
        onToggleActive={noop} onShowPin={noop} onDelete={noop} onRemoveFromClass={noop} onAddToClass={noop} />
    </I18nextProvider>,
  )
  const names = (html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? []).map((tag) => /aria-label="([^"]*)"/.exec(tag)?.[1])
  expect(names).toEqual([className, studentName])
})
