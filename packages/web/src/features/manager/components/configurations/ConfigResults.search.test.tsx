// The result dialog follows the address. Real route and texts, fake socket.
import { EVENTS } from "@razzoozle/common/constants"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  button, cleanup, click, emitted, find, findAll, fire, hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { Route as ConfigTabRoute } from "@razzoozle/web/pages/manager/config.$tab"
import {
  createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider, type AnyRoute,
} from "@tanstack/react-router"
import { act, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const config = vi.hoisted(() => ({
  quizz: [],
  submissions: [],
  klassenEnabled: false,
  results: ["Brüche", "Kantone"].map((subject, i) => ({
    id: `r${i + 1}`, subject, date: "2026-12-28T13:53:00", playerCount: 22,
  })),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({ useConfig: () => config }))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({ useSelectConsoleTab: () => () => {} }))
vi.mock("@razzoozle/web/features/manager/components/configurations", async () => await import("./ConfigResults"))
vi.mock("./assignments/AssignmentList", () => ({ default: () => <p>Auftragsliste</p> }))
vi.mock("@razzoozle/web/features/manager/components/console/workspace", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/features/manager/components/console/workspace")>()),
  WorkspaceList: ({ children }: { children: ReactNode }) => children,
  WorkspaceSplit: ({ children, detail }: { children: (open: () => void) => ReactNode; detail: ReactNode }) =>
    <>{children(() => {})}{detail}</>,
}))
vi.mock("@razzoozle/web/features/manager/components/ResultModal", () => ({
  default: (props: { result: { id: string }; view: string; onViewChange: (view: string) => void; onClose: () => void }) => (
    <section data-testid="dialog" data-view={props.view}>
      <p>{`Fenster ${props.result.id}`}</p>
      <button type="button" onClick={() => props.onViewChange("personen")}>Nach Person</button>
      <button type="button" onClick={() => props.onClose()}>Zu</button>
    </section>
  ),
}))
vi.mock("react-i18next", async () => {
  const { createInstance } = await import("i18next")
  const { default: manager } = await import("@razzoozle/web/locales/de/manager.json")
  const { default: common } = await import("@razzoozle/web/locales/de/common.json")
  const { default: errors } = await import("@razzoozle/web/locales/de/errors.json")
  const i18n = createInstance()
  await i18n.init({ lng: "de", fallbackLng: false, resources: { de: { manager, common, errors } } })
  return { useTranslation: () => ({ t: i18n.t, i18n }) }
})

const open = async (path = "/manager/config/results") => {
  const root = createRootRoute({ component: Outlet })
  const path$tab = "/manager/config/$tab"
  // As the generated route tree wires the file route.
  const tab = (ConfigTabRoute as unknown as { update: (options: object) => AnyRoute })
    .update({ id: path$tab, path: path$tab, getParentRoute: () => root })
  const router = createRouter({
    routeTree: root.addChildren([tab]),
    history: createMemoryHistory({ initialEntries: [path] }),
    isServer: false,
  })
  await act(async () => {
    await router.load()
    render(<RouterProvider router={router} />)
  })
  return router
}
const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 5) }) })
const details = (id: string) => ({ id, subject: id, date: "", players: [], questions: [] })
const dialog = () => findAll((props) => props["data-testid"] === "dialog")
const row = (subject: string) => find((props) => props["aria-label"] === `Ergebnis für «${subject} · Montag, 28. Dezember 2026, 13:53» öffnen`)

beforeEach(() => {
  setupDom()
  vi.stubGlobal("self", window)
  vi.stubGlobal("scrollTo", vi.fn())
  config.klassenEnabled = false
  useManagerStore.setState({ token: "token", role: "user", config })
})
afterEach(cleanup)

it("Schulmodus aus: das Wort Aufträge kommt nicht vor", async () => {
  await open()
  expect(hasText("Brüche")).toBe(true)
  expect(hasText("28. Dez. 2026, 13:53")).toBe(true)
  expect(findAll((props) => `${props["aria-label"]} ${props.title}`.includes("Auftr"))).toEqual([])
  expect(hasText("Auftr")).toBe(false)
})

it("Schulmodus an: der Umschalter führt zu den Aufträgen", async () => {
  config.klassenEnabled = true
  await open()
  click(button("Aufträge"))
  expect(hasText("Auftragsliste")).toBe(true)
})

it("Öffnen setzt die Adresse, Zurück und Schliessen führen zur Liste mit gleicher Suche", async () => {
  const router = await open()
  perform(() => find((props) => props.id === "results-search").onChange({ target: { value: "brü" } }))
  expect(hasText("Kantone")).toBe(false)

  click(row("Brüche"))
  await settle()
  expect(router.state.location.search).toEqual({})
  expect(emitted(EVENTS.RESULTS.GET)).toEqual(["r1"])
  fire(EVENTS.RESULTS.DATA, details("r1"))
  click(button("Auswertung öffnen"))
  await settle()
  expect(router.state.location.search).toEqual({ result: "r1" })
  expect(hasText("Fenster r1")).toBe(true)

  act(() => router.history.back())
  await settle()
  expect(dialog()).toEqual([])
  expect(find((props) => props.id === "results-search").value).toBe("brü")
  expect(hasText("Kantone")).toBe(false)

  click(button("Auswertung öffnen"))
  await settle()
  click(button("Nach Person"))
  await settle()
  expect(router.state.location.search).toEqual({ result: "r1", view: "personen" })
  expect(dialog()[0]["data-view"]).toBe("personen")

  click(button("Zu"))
  await settle()
  expect(dialog()).toEqual([])
  expect(router.state.location.search).toEqual({})
  expect(find((props) => props.id === "results-search").value).toBe("brü")

  // The dialog leaves no step of its own behind.
  act(() => router.history.back())
  await settle()
  expect(dialog()).toEqual([])
})

it("die Suche findet einzelne Wörter ohne Akzente", async () => {
  await open()
  const search = (value: string) => perform(() => find((props) => props.id === "results-search").onChange({ target: { value } }))
  search(" bruche ")
  expect(hasText("Brüche")).toBe(true)
  expect(hasText("Kantone")).toBe(false)
  search("   ")
  expect(hasText("Kantone")).toBe(true)
})

it("die Adresse öffnet das Ergebnis in der gewählten Ansicht", async () => {
  await open("/manager/config/results?result=r2&view=personen")
  expect(emitted(EVENTS.RESULTS.GET)).toEqual(["r2"])
  fire(EVENTS.RESULTS.DATA, details("r2"))
  expect(hasText("Fenster r2")).toBe(true)
  expect(dialog()[0]["data-view"]).toBe("personen")
})

it("?result=<unbekannt> zeigt die Liste mit Satz, kein leeres Fenster", async () => {
  const router = await open("/manager/config/results?result=weg")
  expect(emitted(EVENTS.RESULTS.GET)).toEqual(["weg"])
  fire(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.notFound")
  await settle()

  expect(find((props) => props.role === "alert")).toBeTruthy()
  expect(hasText("Ergebnis nicht gefunden.")).toBe(true)
  expect(hasText("Brüche")).toBe(true)
  expect(dialog()).toEqual([])
  expect(router.state.location.search).toEqual({})

  click(row("Brüche"))
  await settle()
  expect(hasText("Ergebnis nicht gefunden.")).toBe(false)
})

const reject = () => fire(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.notFound")

it("zwei schnelle Klicks: nur das letzte Ergebnis lässt sich auswerten", async () => {
  const router = await open()
  click(row("Brüche"))
  click(row("Kantone"))
  await settle()
  expect(router.state.location.search).toEqual({})

  expect(emitted(EVENTS.RESULTS.GET)).toEqual(["r1"])
  fire(EVENTS.RESULTS.DATA, details("r1"))
  expect(hasText("Auswertung öffnen")).toBe(false)
  expect(emitted(EVENTS.RESULTS.GET)).toEqual(["r1", "r2"])
  fire(EVENTS.RESULTS.DATA, details("r2"))
  click(button("Auswertung öffnen"))
  await settle()
  expect(hasText("Fenster r2")).toBe(true)

  act(() => router.history.back())
  await settle()
  expect(router.state.location.search).toEqual({})
  expect(dialog()).toEqual([])
})

it("wechselt die Adresse, verschwindet das alte Fenster sofort", async () => {
  const router = await open("/manager/config/results?result=r1")
  fire(EVENTS.RESULTS.DATA, details("r1"))
  expect(hasText("Fenster r1")).toBe(true)

  await act(async () => {
    await router.navigate({ to: "/manager/config/$tab", params: { tab: "results" }, search: { result: "r2" } } as never)
  })
  expect(dialog()).toEqual([])
  fire(EVENTS.RESULTS.DATA, details("r2"))
  expect(hasText("Fenster r2")).toBe(true)
})

it("ein Fehler gehört zu seiner Anfrage, auch bei zwei schnellen Klicks", async () => {
  const router = await open()
  click(row("Brüche"))
  await settle()
  click(row("Kantone"))
  await settle()

  reject()
  await settle()
  expect(hasText("Ergebnis nicht gefunden.")).toBe(false)
  expect(router.state.location.search).toEqual({})
  expect(emitted(EVENTS.RESULTS.GET)).toEqual(["r1", "r2"])

  reject()
  await settle()
  expect(hasText("Ergebnis nicht gefunden.")).toBe(true)
  expect(router.state.location.search).toEqual({})
})

it.each(["a.b", "..%2Fx", "__proto__"])("die ungültige Kennung %s zeigt denselben Hinweis, ohne den Server zu fragen", async (id) => {
  const router = await open(`/manager/config/results?result=${id}`)
  await settle()

  expect(emitted(EVENTS.RESULTS.GET)).toEqual([])
  expect(hasText("Ergebnis nicht gefunden.")).toBe(true)
  expect(hasText("Brüche")).toBe(true)
  expect(router.state.location.search).toEqual({})
})
