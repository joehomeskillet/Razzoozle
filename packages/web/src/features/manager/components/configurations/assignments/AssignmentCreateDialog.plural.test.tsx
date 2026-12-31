import { EVENTS } from "@razzoozle/common/constants"
import type { DialogPanelProps } from "@razzoozle/web/components/manager/DialogPanel"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import de from "@razzoozle/web/locales/de/manager.json"
import en from "@razzoozle/web/locales/en/manager.json"
import es from "@razzoozle/web/locales/es/manager.json"
import fr from "@razzoozle/web/locales/fr/manager.json"
import it_ from "@razzoozle/web/locales/it/manager.json"
import zh from "@razzoozle/web/locales/zh/manager.json"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"
import { mount, reply, resetHarness } from "../testHarness"
import AssignmentCreateDialog from "./AssignmentCreateDialog"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ children }: DialogPanelProps) => <>{children}</>,
}))

const texts = (node: DomElement & { textContent?: string }): string[] =>
  node.tagName === "P" ? [node.textContent ?? ""] : (node.children ?? []).flatMap((child) => texts(child as DomElement))

afterEach(resetHarness)

it.each([
  ["de", de, "Quiz · 1 Frage", "Quiz · 2 Fragen"],
  ["en", en, "Quiz · 1 question", "Quiz · 2 questions"],
  ["es", es, "Quiz · 1 pregunta", "Quiz · 2 preguntas"],
  ["fr", fr, "Quiz · 1 question", "Quiz · 2 questions"],
  ["it", it_, "Quiz · 1 domanda", "Quiz · 2 domande"],
  ["zh", zh, "Quiz · 1 道题", "Quiz · 2 道题"],
])("counts the questions of a quiz in %s", async (lng, manager, one, two) => {
  const i18n = createInstance()
  await i18n.init({ lng, resources: { [lng]: { manager } }, interpolation: { escapeValue: false } })
  const quiz = { id: "quiz", subject: "Quiz" }
  const container = await mount(
    <I18nextProvider i18n={i18n}>
      <AssignmentCreateDialog quiz={quiz} classes={[]} onClose={vi.fn()} />
    </I18nextProvider>,
  )
  for (const [count, text] of [[1, one], [2, two]] as const) {
    await reply(EVENTS.QUIZZ.DATA, { ...quiz, questions: Array.from({ length: count }, () => ({ type: "choice", question: "?" })) })
    expect(texts(container)).toContain(text)
  }
})
