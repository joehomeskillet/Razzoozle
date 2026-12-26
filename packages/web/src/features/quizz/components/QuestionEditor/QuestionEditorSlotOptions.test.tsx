import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it } from "vitest"

import quizzDe from "@razzoozle/web/locales/de/quizz.json"

import { choice, cleanup, findAll, hasText, mountEditor, setupDom } from "../__tests__/editorHarness"
import QuestionEditorFillBlank from "./QuestionEditorFillBlank"
import QuestionEditorMatching from "./QuestionEditorMatching"

const slot = { options: ["Eins", "Zwei", "Drei"], correctIndex: 0 }
const forms = [
  [
    "fill-blank",
    QuestionEditorFillBlank,
    choice("Lücke", [], { type: "fill-blank", slots: [slot], segments: ["", ""] }),
  ],
  [
    "matching",
    QuestionEditorMatching,
    choice("Paare", [], { type: "matching", leftItems: [{ label: "Links", ...slot }] }),
  ],
] as const

beforeEach(setupDom)
afterEach(cleanup)

it.each(forms)("names the groups and option controls of the %s form", async (type, Form, question) => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", resources: { de: { quizz: quizzDe } } })
  mountEditor(
    <I18nextProvider i18n={i18n}>
      <Form />
    </I18nextProvider>,
    [question],
  )

  const names = (match: (_props: Record<string, unknown>) => boolean) =>
    findAll(match).map((props) => props["aria-label"])

  expect(findAll((props) => typeof props.placeholder === "string").map((props) => props.placeholder))
    .toEqual(type === "fill-blank"
      ? ["Text vor Lücke 1", "Option", "Option", "Option", "Text nach der letzten Lücke"]
      : ["Begriff", "Passt dazu", "Passt dazu", "Passt dazu"])
  expect(hasText(type === "fill-blank" ? "Auswahl für Lücke 1" : "Paar 1")).toBe(true)

  expect(names((props) => props.type === "radio")).toEqual([
    "Richtige Option 1",
    "Richtige Option 2",
    "Richtige Option 3",
  ])
  expect(
    names((props) => typeof props["aria-label"] === "string" && /entfernen|remove/i.test(props["aria-label"]) && /Option/i.test(props["aria-label"])),
  ).toEqual(["Option 1 entfernen", "Option 2 entfernen", "Option 3 entfernen"])
})
