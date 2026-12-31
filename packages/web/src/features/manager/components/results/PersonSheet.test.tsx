import { EVENTS } from "@razzoozle/common/constants"
import type { GameResult } from "@razzoozle/common/types/game"
import ConfigResults from "@razzoozle/web/features/manager/components/configurations/ConfigResults"
import {
  button, byLabel, cleanup, click, emit, find, findAll, fire, hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { validateConsoleSearch } from "@razzoozle/web/pages/manager/-configSearch"
import { createMemoryHistory, defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router"
import { type ReactNode, useSyncExternalStore } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("@radix-ui/react-dropdown-menu", async () => (await import("./testDropdownMenu")).dropdownMenu)
const dialog = vi.hoisted(() => ({ close: () => {} }))
// The shim has no portals or focus traps; the dialog parts only pass their content on.
vi.mock("@radix-ui/react-dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => children
  const Content = ({ children, onCloseAutoFocus: _, ...props }: { children?: ReactNode; onCloseAutoFocus?: unknown }) =>
    <div {...props}>{children}</div>
  const Root = ({ children, onOpenChange }: { children?: ReactNode; onOpenChange?: (open: boolean) => void }) => {
    dialog.close = () => onOpenChange?.(false)
    return children
  }
  return { Root, Portal: Pass, Overlay: () => null, Content, Title: Pass, Close: Pass }
})
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({
    results: [{ id: "r1", subject: "Bruchrechnen", date: "2026-12-28T13:53:00", playerCount: 3 }],
    klassenEnabled: false,
    quizz: [],
  }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({ useSelectConsoleTab: () => vi.fn() }))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/DateInput", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/SelectionBar", () => ({ SelectionBar: () => null }))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: () => null, ListRow: () => null, SearchField: () => null,
}))
vi.mock("@razzoozle/web/features/manager/components/console/workspace", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/features/manager/components/console/workspace")>()),
  WorkspaceList: ({ children }: { children: ReactNode }) => children,
  WorkspaceSplit: ({ children, detail }: { children: (open: () => void) => ReactNode; detail: ReactNode }) =>
    <>{children(() => {})}{detail}</>,
}))
vi.mock("react-i18next", async () => {
  const { createInstance } = await import("i18next")
  const { default: manager } = await import("@razzoozle/web/locales/de/manager.json")
  const { default: common } = await import("@razzoozle/web/locales/de/common.json")
  const { default: quizz } = await import("@razzoozle/web/locales/de/quizz.json")
  const { default: game } = await import("@razzoozle/web/locales/de/game.json")
  const i18n = createInstance()
  await i18n.init({ lng: "de", fallbackLng: false, resources: { de: { manager, common, quizz, game } } })
  return { useTranslation: () => ({ t: i18n.t, i18n }) }
})

// Noah hits the zone, Arda misses it, Elif sets no pin. The last one is practice.
const pinQuestion = {
  question: "Wo liegt Bern?", type: "drop-pin" as const, cooldown: 3, time: 20,
  media: { type: "image" as const, url: "/media/karte.png" },
  hotspots: [{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }],
  hotspotSpace: "image" as const,
  playerAnswers: [
    { playerName: "Noah", playerId: "n", answerId: null, answerText: '{"x":0.5,"y":0.5}' },
    { playerName: "Arda", playerId: "a", answerId: null, answerText: '{"x":0.1,"y":0.8}' },
  ],
}

// Saved in another order than the places.
const result: GameResult = {
  id: "r1",
  subject: "Bruchrechnen",
  date: "2026-12-28T13:53:00",
  players: [
    { username: "Elif", playerId: "e", points: 0, rank: 3 },
    { username: "Noah", playerId: "n", points: 1000, rank: 1 },
    { username: "Arda", playerId: "a", points: 900, rank: 2 },
  ],
  questions: [
    {
      question: "Ein Halb plus ein Halb?", type: "choice", cooldown: 3, time: 20, answers: ["Eins", "Zwei"], solutions: [0],
      playerAnswers: [
        { playerName: "Noah", playerId: "n", answerId: 0 },
        { playerName: "Arda", playerId: "a", answerId: 0 },
        { playerName: "Elif", playerId: "e", answerId: 1 },
      ],
    },
    {
      question: "Ein Drittel von neun?", type: "type-answer", cooldown: 3, time: 20, acceptedAnswers: ["drei", "3"],
      playerAnswers: [
        { playerName: "Noah", playerId: "n", answerId: null, answerText: "drei" },
        { playerName: "Arda", playerId: "a", answerId: null, answerText: "sechs" },
      ],
    },
    {
      question: "Wie war es?", type: "poll", cooldown: 3, time: 20, answers: ["Gut", "Schlecht"],
      playerAnswers: [{ playerName: "Elif", playerId: "e", answerId: 0 }],
    },
  ],
}

const NAMES = ["Noah", "Arda", "Elif"]
let shown = result

// The router's own history and query format; only the route tree is left out.
const nav = vi.hoisted(() => ({ history: null as unknown as ReturnType<typeof createMemoryHistory> }))
const search = () => validateConsoleSearch(defaultParseSearch(nav.history.location.search))
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const original = await importOriginal<typeof import("@tanstack/react-router")>()
  const navigate = (to: { search: object; replace?: boolean; state?: object }) => {
    const href = `/manager/config/results${original.defaultStringifySearch(to.search as Record<string, unknown>)}`
    nav.history[to.replace ? "replace" : "push"](href, to.state)
  }
  const router = {
    get history() { return nav.history },
    get latestLocation() { return { search: search(), state: nav.history.location.state } },
  }
  return {
    ...original,
    useNavigate: () => navigate,
    useRouter: () => router,
    useSearch: () => {
      const address = useSyncExternalStore(
        (notify) => nav.history.subscribe(notify),
        () => nav.history.location.search,
      )
      return validateConsoleSearch(original.defaultParseSearch(address))
    },
  }
})

// A fresh mount of an address, as after a reload or a new sign-in. `fromList` puts the list behind it.
const load = (query: string, fromList = false) => {
  render(null)
  emit.mockClear()
  const entries = [...(fromList ? ["/manager/config/results"] : []), `/manager/config/results${query}`]
  nav.history = createMemoryHistory({ initialEntries: entries, initialIndex: entries.length - 1 })
  render(<ConfigResults />)
  expect(emit).toHaveBeenCalledWith(EVENTS.RESULTS.GET, "r1")
  fire(EVENTS.RESULTS.DATA, shown)
}
const press = (text: string) => click(button(text))
const sheet = () => findAll((p) => p["data-person-sheet"] !== undefined).length > 0
/** Every text and attribute that reached the DOM. */
const dom = () => findAll(() => true).flatMap((p) => Object.values(p).flat())
  .filter((value) => typeof value === "string" || typeof value === "number").join("\n")
const namesInDom = () => NAMES.filter((name) => dom().includes(name))
const heading = () => find((p) => p.id === "result-modal-title").children
const answers = () => findAll((p) => p["data-answer"] !== undefined)
const textIn = (node: unknown): string =>
  typeof node === "string" || typeof node === "number" ? String(node)
    : Array.isArray(node) ? node.map(textIn).join("")
      : textIn((node as { props?: { children?: unknown; text?: string } } | null)?.props?.children ??
        (node as { props?: { text?: string } } | null)?.props?.text ?? "")

beforeEach(() => {
  shown = result
  setupDom()
})
afterEach(cleanup)

it("kein anderer Name im DOM, auch nicht in aria-label oder title", () => {
  for (const [key, name] of [["n", "Noah"], ["a", "Arda"], ["e", "Elif"]]) {
    load(`?result=r1&person=${key}`)
    expect(sheet()).toBe(true)
    expect(namesInDom()).toEqual([name])
  }
})

it("ausgeblendete Namen: Blatt zeigt Person 3", () => {
  load("?result=r1&view=personen")
  press("Namen ausblenden")
  press("Person 3")

  expect(search()).toEqual({ result: "r1", view: "personen", person: "e" })
  expect(heading()).toBe("Person 3")
  expect(namesInDom()).toEqual([])
  press("Vorherige Person")
  expect(textIn(find((p) => p.role === "status").children)).toContain("Person 2, 1 von 2 richtig")
  expect(namesInDom()).toEqual([])
})

it("auch die Tabelle einer Frage führt am Namen zum Blatt", () => {
  load("?result=r1")
  press("Arda")

  expect(search()).toEqual({ result: "r1", person: "a" })
  expect(heading()).toBe("Arda")
  press("Zurück zur Übersicht")
  expect(search()).toEqual({ result: "r1" })
  expect(sheet()).toBe(false)
})

it("keine Antwort steht als Satz, nicht als Kreuz allein", () => {
  load("?result=r1&person=e")

  expect(hasText("0 von 2 richtig")).toBe(true)
  expect(answers().map((p) => p["data-answer"])).toEqual(["wrong", "none", "unscored"])
  expect(textIn(answers()[1].children)).toBe("Keine Antwort")
  expect(findAll((p) => p["aria-label"] === "Falsch")).toHaveLength(1)
  // «Richtig ist» stands beside a wrong and a missing answer, never beside a poll.
  expect(findAll((p) => p["data-solution"] !== undefined).map((p) => textIn(p.children))).toEqual(["Eins", "drei / 3", ""])
})

it("schreibt Zahlen wie überall im Spiel: Komma und Tausenderzeichen", () => {
  shown = { ...result, questions: [
    {
      question: "Wie schwer?", type: "slider", cooldown: 3, time: 20, min: 0, max: 5, step: 0.5, correct: 2.5, unit: "kg", solutions: [],
      playerAnswers: [{ playerName: "Arda", playerId: "a", answerId: 1.5 }],
    },
    {
      question: "Wie viele?", type: "mathematik", cooldown: 3, time: 20, correct: 420000, tolerance: 0,
      playerAnswers: [{ playerName: "Arda", playerId: "a", answerId: null, answerText: "120000" }],
    },
  ] }
  load("?result=r1&person=a")

  expect(findAll((p) => p["data-solution"] !== undefined).map((p) => textIn(p.children))).toEqual(["2,5 kg", "420’000"])
  expect(answers().map((p) => textIn(p.children))).toEqual(["1,5 kg", "120’000"])
})

it("zeigt bei einer genauen Schätzfrage den wählbaren Zielwert", () => {
  shown = { ...result, questions: [{
    question: "Wie viel?", type: "slider", cooldown: 3, time: 20,
    min: 0, max: 100, step: 5, correct: 33, precision: "exact", unit: "%",
    playerAnswers: [{ playerName: "Arda", playerId: "a", answerId: 20 }],
  }] }
  load("?result=r1&person=a")

  expect(textIn(find((p) => p["data-solution"] !== undefined).children)).toBe("35 %")
})

it("zeigt bei einer falschen Texteingabe die anerkannten Antworten", () => {
  load("?result=r1&person=a")

  expect(hasText("1 von 2 richtig")).toBe(true)
  expect(findAll((p) => p["data-solution"] !== undefined).map((p) => textIn(p.children))).toEqual(["", "drei / 3", ""])
})

it("Bild-Pin: Bild mit gesetztem Punkt, die Zonen nur bei falsch oder ohne Antwort", () => {
  shown = { ...result, questions: [pinQuestion] }
  const marks = (attribute: string) => findAll((p) => p[attribute] !== undefined).map((p) => [p.style.left, p.style.top])
  const zone = [["40%", "40%"]]

  for (const [key, point, zones] of [["n", [["50%", "50%"]], []], ["a", [["10%", "80%"]], zone], ["e", [], zone]] as const) {
    load(`?result=r1&person=${key}`)
    expect(findAll((p) => p.src === pinQuestion.media.url)).toHaveLength(1)
    expect(marks("data-pin-point")).toEqual(point)
    expect(marks("data-pin-zone")).toEqual(zones)
  }
})

it("eine nicht gewertete Bild-Pin-Frage zeigt nie Falsch und keine Zonen", () => {
  shown = { ...result, questions: [{ ...pinQuestion, practice: true } as GameResult["questions"][number]] }
  load("?result=r1&person=a")

  expect(findAll((p) => p["data-pin-point"] !== undefined)).toHaveLength(1)
  expect(findAll((p) => p["data-pin-zone"] !== undefined)).toEqual([])
  expect(findAll((p) => p["aria-label"] === "Falsch")).toEqual([])
  expect(textIn(answers()[0].children)).not.toContain("Falsch")

  // Without the picture the position still stands there as text.
  shown = { ...result, questions: [{ ...pinQuestion, practice: true, media: undefined } as GameResult["questions"][number]] }
  load("?result=r1&person=a")
  expect(textIn(answers()[0].children)).toBe("10 % / 80 %")
})

it("Vorherige/Nächste folgt den Plätzen", () => {
  load("?result=r1&person=n")
  const report = find((p) => p.role === "region" && p["aria-labelledby"] === "result-modal-title")
  expect(report.tabIndex).toBe(0)
  expect(button("Vorherige Person")["aria-disabled"]).toBe(true)
  press("Vorherige Person")
  expect(heading()).toBe("Noah")

  press("Nächste Person")
  expect(heading()).toBe("Arda")
  const announcements = findAll((p) => p.role === "status" && p["aria-atomic"] === "true")
  expect(announcements.map((p) => textIn(p.children))).toEqual(["Arda, 1 von 2 richtig"])
  press("Nächste Person")
  expect(heading()).toBe("Elif")
  expect(button("Nächste Person")["aria-disabled"]).toBe(true)
  press("Vorherige Person")
  expect(search()).toEqual({ result: "r1", person: "a" })
})

it("Neu laden, Anmelden nach Ablauf und Browser-Zurück landen wieder beim Blatt bzw. bei der Tabelle", () => {
  load("?result=r1&view=personen")
  press("Arda")
  press("Nächste Person")
  const address = nav.history.location.search

  // Paging through people adds no steps: Back leads to the table.
  perform(() => nav.history.back())
  expect(search()).toEqual({ result: "r1", view: "personen" })
  expect(sheet()).toBe(false)

  load(address)
  expect(heading()).toBe("Elif")

  // The sign-in page hands the validated search back.
  const restored = validateConsoleSearch(defaultParseSearch(address))
  load(defaultStringifySearch(restored as Record<string, unknown>))
  expect(heading()).toBe("Elif")
  // Opened from an address there is no table behind it: the button still leads there.
  press("Zurück zur Übersicht")
  expect(search()).toEqual({ result: "r1", view: "personen" })
  expect(sheet()).toBe(false)
})

it("Schliessen vom Blatt führt mit Browser-Zurück zur Liste, nicht ins Ergebnis", () => {
  load("?result=r1&view=personen", true)
  press("Arda")
  press("Nächste Person")

  perform(() => dialog.close())
  expect(search()).toEqual({})
  perform(() => nav.history.back())
  expect(search()).toEqual({})
})

it("ein unbekannter Schlüssel führt zur Tabelle", () => {
  load("?result=r1&view=personen&person=weg")

  expect(search()).toEqual({ result: "r1", view: "personen" })
  expect(sheet()).toBe(false)
  expect(byLabel("Frage 1: Ein Halb plus ein Halb?")).toBeTruthy()
})

it("druckt das Blatt und merkt das nur, solange es offen ist", () => {
  const [first, ...rest] = result.questions
  shown = {
    ...result,
    questions: [{ ...first, question: "1. Aufgabe: 5*3*2 = ?", answers: ["2*3*4", "30"] }, ...rest],
  }
  load("?result=r1&person=n")
  const print = vi.fn()
  Object.assign(window, { print })
  press("Blatt drucken")

  expect(print).toHaveBeenCalledOnce()
  expect(hasText("1. Aufgabe: 5*3*2 = ?")).toBe(true)
  expect(textIn(answers()[0].children)).toContain("2*3*4")
  expect(document.body.getAttribute("data-print-person")).not.toBeNull()
  expect(find((p) => p["data-person-dialog"] !== undefined)).toBeTruthy()
  press("Zurück zur Übersicht")
  expect(document.body.getAttribute("data-print-person")).toBeNull()
})
