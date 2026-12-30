import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { button, cleanup, click, findAll, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { createInstance } from "i18next"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import common from "@razzoozle/web/locales/de/common.json"
import game from "@razzoozle/web/locales/de/game.json"
import { PhoneNotice } from "../PhoneNotice"

// The window is tall enough for the landscape.
vi.mock("@razzoozle/web/components/landscapeFit", async (original) => ({
  ...(await original<typeof import("@razzoozle/web/components/landscapeFit")>()),
  useLandscapeHeight: () => 120,
}))
vi.mock("../FitText", () => ({
  FitText: ({ text }: { text: string }) => <span>{text}</span>,
}))

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, resources: { de: { common, game } } })

beforeEach(() => {
  setupDom()
  const html = createDomDocument().createElement("html")
  Object.defineProperty(document, "documentElement", { value: html })
  const createElement = document.createElement.bind(document)
  document.createElement = ((tag: string) => {
    const el = createElement(tag)
    el.focus = () => Object.defineProperty(document, "activeElement", { value: el, configurable: true })
    return el
  }) as typeof document.createElement
})
afterEach(cleanup)

it.each([
  ["late", "Deine Antwort kam", "zu spät.", "Sie zählt nicht. Bei der nächsten Frage bist du wieder dabei.", []],
  ["otherTab", "Du spielst in einem anderen", "Fenster.", "Hier ist nur eine Kopie offen.", ["Hier weiterspielen"]],
  ["kicked", "Du bist nicht mehr", "dabei.", "Vorne wurdest du aus dem Spiel genommen. Frag dort nach.", ["Neue PIN eingeben"]],
  ["ended", "Das Spiel ist", "vorbei.", "Die Spielleitung hat es beendet.", ["Neue PIN eingeben"]],
  ["gone", "Das Spiel ist", "vorbei.", "", ["Neue PIN eingeben"]],
  ["paused", "Kurze", "Pause.", "Gleich geht es weiter.", []],
  ["full", "Das Spiel ist", "voll.", "Sag vorne Bescheid. Sobald ein Platz frei ist, kannst du hinein.", ["Nochmals versuchen", "Andere PIN"]],
  ["locked", "Der Warteraum ist", "zu.", "Sag vorne Bescheid. Dort kann man ihn wieder öffnen.", ["Nochmals versuchen", "Andere PIN"]],
  ["notFound", "Diese Seite gibt es", "nicht.", "Der Link ist alt oder falsch abgetippt.", ["PIN eingeben"]],
  ["crash", "Hier ist etwas", "schiefgegangen.", "Lade die Seite neu. Deine Punkte bleiben.", ["Neu laden"]],
] as const)("phone_notice_content (%s)", (id, lead, word, description, actions) => {
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}><PhoneNotice id={id} onAction={() => {}} onSecond={() => {}} /></I18nextProvider>,
  )
  expect(html).toContain(`role="${id === "crash" ? "alert" : "status"}"`)
  expect(html).toContain(lead)
  expect(html).toContain(word)
  if (description) expect(html).toContain(description)
  else expect(html).not.toContain("Die Spielleitung hat es beendet.")
  expect(html.match(/<button\b/g) ?? []).toHaveLength(actions.length)
  for (const action of actions) expect(html).toContain(action)
  expect(html.includes('data-landscape="true"')).toBe(id === "paused")
})
it("phone_notice_focus_and_actions", () => {
  const retry = vi.fn()
  const other = vi.fn()
  const show = (props: ComponentProps<typeof PhoneNotice>) => render(
    <I18nextProvider i18n={i18n}><PhoneNotice {...props} /></I18nextProvider>,
  )
  const previouslyFocused = document.createElement("input")
  previouslyFocused.focus()
  show({ id: "full" })
  expect(findAll(p => p.type === "button")).toHaveLength(0)
  expect(document.activeElement).toBe(previouslyFocused)

  show({ id: "full", onSecond: other })
  expect(findAll(p => p.type === "button")).toHaveLength(1)
  expect(document.activeElement).toBe(previouslyFocused)
  click(button("Andere PIN"))
  expect(other).toHaveBeenCalledOnce()

  show({ id: "full", onAction: retry, onSecond: other })
  expect(document.activeElement?.children[0]?.textContent).toBe("Nochmals versuchen")
  click(button("Nochmals versuchen"))
  expect(retry).toHaveBeenCalledOnce()

  previouslyFocused.focus()
  show({ id: "late", onAction: retry, onSecond: other })
  expect(document.activeElement).toBe(previouslyFocused)
  expect(findAll(p => p.type === "button")).toHaveLength(0)
})

it.each([["start", "full"], ["lobby", "kicked"]] as const)(
  "phone_notice_keeps_route_scene (%s, %s)", (scene, id) => {
    function Route({ show }: { show: boolean }) {
      useScene(scene, "phone")
      return show ? <PhoneNotice id={id} /> : null
    }
    const show = (visible: boolean) => render(
      <I18nextProvider i18n={i18n}><Route show={visible} /></I18nextProvider>,
    )
    show(false)
    show(true)
    expect(document.documentElement.getAttribute("data-scene")).toBe(scene)
  },
)
