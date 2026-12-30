// Renders the real ResultModalTable through ResultModalProvider.
// Vitest runs in node. Interaction tests mount on the repository's DOM shim.

import type { GameResult } from "@razzoozle/common/types/game"
import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { ResultModalProvider } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import ResultModalTable from "@razzoozle/web/features/manager/components/ResultModal/ResultModalTable"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

type ScoreRow = {
  name: string
  points: number
  playerId?: string
}

const makeResult = (rows: readonly ScoreRow[]): GameResult => ({
  id: "result-gk05",
  subject: "Probe",
  date: "2026-12-24T00:00:00.000Z",
  players: rows.map((row, index) => ({
    username: row.name,
    points: row.points,
    rank: index + 1,
    playerId: row.playerId,
  })),
  questions: [
    {
      question: "Welche Reihenfolge?",
      type: "choice",
      answers: ["A", "B"],
      solutions: [0],
      cooldown: 3,
      time: 5,
      playerAnswers: rows.map((row) => ({
        playerName: row.name,
        answerId: 0,
        playerId: row.playerId,
      })),
    },
  ],
})

const tableElement = async (result: GameResult) => {
  const i18n = createInstance()

  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager"],
    resources: { de: { manager: managerDe } },
  })

  return (
    <I18nextProvider i18n={i18n}>
      <ResultModalProvider result={result} onClose={() => {}}>
        <ResultModalTable />
      </ResultModalProvider>
    </I18nextProvider>
  )
}

const renderTable = async (result: GameResult) =>
  renderToStaticMarkup(await tableElement(result))

const mountTable = async (result: GameResult) => {
  const doc = createDomDocument()

  Object.assign(doc, {
    createElementNS: (_namespace: string, tag: string) =>
      doc.createElement(tag),
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
  })
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  const element = await tableElement(result)

  await act(async () => root.render(element))

  return { container, unmount: () => act(async () => root.unmount()) }
}

type ScrollBox = DomElement & { scrollLeft: number }

const rowGroups = (node: DomElement): ScrollBox[] =>
  (node.children as DomElement[]).flatMap((child) => {
    if (child.nodeType !== 1) {
      return []
    }

    return child.getAttribute("role") === "rowgroup"
      ? [child as ScrollBox]
      : rowGroups(child)
  })

// Scrolls as the browser does: new position first, then the scroll event.
const scrollSideways = (target: ScrollBox, scrollLeft: number) => {
  target.scrollLeft = scrollLeft

  for (const [name, listener] of vi.mocked(target.addEventListener).mock
    .calls) {
    if (name === "scroll") {
      ;(listener as (event: unknown) => void)({
        type: "scroll",
        target,
        timeStamp: 0,
      })
    }
  }
}

const bodyRows = (markup: string): string[] => {
  const bodyStart = markup.indexOf("<tbody")
  const body = bodyStart >= 0 ? markup.slice(bodyStart) : markup

  return body
    .split(/<tr\b[^>]*>/)
    .slice(1)
    .map((row) =>
      row
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
}

const trailingPoints = (row: string): string => {
  const match = /(\d+)$/.exec(row)

  if (!match?.[1]) {
    throw new Error(`no points in row: ${row}`)
  }

  return match[1]
}

const playerLabel = (row: string): string => {
  return row.split(" ")[0]
}

describe("ResultModalTable", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("renders both responsive points labels and sorts totals descending", async () => {
    // Engine order, not score order. 898 stands before 1796.
    const rows: ScoreRow[] = [
      { name: "Ada", points: 898 },
      { name: "Bea", points: 3213 },
      { name: "Cleo", points: 1796 },
      { name: "Dora", points: 2858 },
    ]
    const result = makeResult(rows)
    const question = result.questions[0]

    if (!question) {
      throw new Error("fixture missing question")
    }

    const answerNames = question.playerAnswers.map((pa) => pa.playerName)
    const playerNames = result.players.map((player) => player.username)
    const playerPoints = result.players.map((player) => player.points)

    const markup = await renderTable(result)
    const rendered = bodyRows(markup)

    expect(markup).toContain("Gesamtpunkte")
    expect(markup).toContain(">Punkte<")
    expect(rendered.map(trailingPoints)).toEqual([
      "3213",
      "2858",
      "1796",
      "898",
    ])
    expect(question.playerAnswers.map((pa) => pa.playerName)).toEqual(
      answerNames,
    )
    expect(result.players.map((player) => player.username)).toEqual(playerNames)
    expect(result.players.map((player) => player.points)).toEqual(playerPoints)
  })

  it("matches duplicate names by result ID even when answers are in a different order", async () => {
    const result = makeResult([
      { name: "Mia", points: 1000, playerId: "a" },
      { name: "Mia", points: 400, playerId: "b" },
    ])
    const answers = result.questions[0].playerAnswers
    answers[0].answerId = 1
    answers.reverse()

    expect(bodyRows(await renderTable(result))).toEqual([
      "Mia B B Falsch 1000",
      "Mia (2) A A Richtig 400",
    ])
  })

  it("leaves ambiguous legacy points unassigned and keeps unique names working", async () => {
    const result = makeResult([
      { name: "Mia", points: 1000 },
      { name: "Mia", points: 400 },
      { name: "Ada", points: 0 },
    ])

    expect(bodyRows(await renderTable(result))).toEqual([
      "Ada A A Richtig 0",
      "Mia A A Richtig Nicht zuordenbar",
      "Mia A A Richtig Nicht zuordenbar",
    ])
  })

  it("fehlende Antwort: kein Kreuz und kein Falsch, sondern «Keine Antwort»", async () => {
    const result = makeResult([
      { name: "Ada", points: 10 },
      { name: "Bea", points: 0 },
      { name: "Cleo", points: 0 },
    ])
    const [, bea, cleo] = result.questions[0].playerAnswers
    bea.answerId = null
    cleo.answerId = 1
    const markup = await renderTable(result)

    expect(bodyRows(markup)).toEqual([
      "Ada A A Richtig 10",
      "Bea — Keine Antwort 0",
      "Cleo B B Falsch 0",
    ])
    expect(markup.match(/bg-status-offline-bg/g)).toHaveLength(1)
  })

  it("keeps the original order when two totals tie", async () => {
    // Bea (index 1) and Dina (index 3) share 500. Bea stays ahead of Dina.
    const result = makeResult([
      { name: "Ann", points: 100 },
      { name: "Bea", points: 500 },
      { name: "Cara", points: 900 },
      { name: "Dina", points: 500 },
    ])

    const rendered = bodyRows(await renderTable(result))

    expect(rendered.map(playerLabel)).toEqual([
      "Cara",
      "Bea",
      "Dina",
      "Ann",
    ])
    expect(rendered.map(trailingPoints)).toEqual(["900", "500", "500", "100"])
  })

  it("scrolls the rows in a named, focusable box below one shared head", async () => {
    const markup = await renderTable(makeResult([{ name: "Ada", points: 10 }]))
    const scroller =
      /<div[^>]*tabindex="0"[^>]*>/.exec(markup)?.[0] ?? "no scroller"
    const scrollerAt = markup.indexOf(scroller)

    expect(scroller).toContain('role="rowgroup"')
    expect(scroller).toContain('aria-label="Lernendentabelle"')
    expect(scroller).toContain("overflow-x-auto")
    expect(scroller).toContain("console-scroll")
    // The head stays outside the scroller, otherwise it stops being sticky.
    expect(markup.lastIndexOf('role="columnheader"')).toBeLessThan(scrollerAt)
    expect(markup.indexOf('role="cell"')).toBeGreaterThan(scrollerAt)
    // Two boxes, but one table for assistive technology.
    expect(markup.match(/role="table"/g)).toHaveLength(1)
    expect(markup.match(/<table[^>]*>/g)).toHaveLength(2)
    expect(markup.match(/<table[^>]*role="presentation"/g)).toHaveLength(2)
  })

  it("moves the column titles along when the rows scroll sideways", async () => {
    const { container, unmount } = await mountTable(
      makeResult([{ name: "Ada", points: 10 }]),
    )
    const [head, scroller] = rowGroups(container)

    if (!head || !scroller) {
      throw new Error("table needs a head and a body box")
    }

    scrollSideways(scroller, 84)
    expect(head.scrollLeft).toBe(84)

    scrollSideways(scroller, 0)
    expect(head.scrollLeft).toBe(0)

    await unmount()
  })

  it("keeps a long slider unit inside its column", async () => {
    const unit = "MikrogrammproKubikmeterLuft"
    const result = makeResult([{ name: "Ada", points: 10 }])
    const question = result.questions[0]

    if (!question) {
      throw new Error("fixture missing question")
    }

    question.type = "slider"
    question.unit = unit
    question.playerAnswers = [{ playerName: "Ada", answerId: 42 }]

    const markup = await renderTable(result)
    const badge = new RegExp(`<span class="([^"]*)">42 ${unit}</span>`).exec(
      markup,
    )
    const classes = badge?.[1]?.split(" ") ?? []

    // An inline-flex badge grows past the cell, a limited block wraps in it.
    expect(classes).toContain("max-w-full")
    expect(classes).toContain("wrap-anywhere")
  })

  it.each([
    ["single answers", { answerId: 0 }],
    ["multiple answers", { answerId: null, answerIds: [0, 1] }],
  ])("uses no game-stage colors for %s", async (_name, answer) => {
    const result = makeResult([
      { name: "Ada", points: 10 },
      { name: "Bea", points: 0 },
    ])
    const question = result.questions[0]

    if (!question) {
      throw new Error("fixture missing question")
    }

    question.playerAnswers = [
      { playerName: "Ada", ...answer },
      { playerName: "Bea", answerId: 1 },
    ]

    const markup = await renderTable(result)

    expect(markup).toContain("Falsch")
    expect(markup).not.toMatch(
      /answer-[1-4]|answer-text|text-white|state-(correct|wrong)/, // token-ok: checks forbidden classes are absent
    )
  })

  it("applies the table focus outline via focus-visible state without :has()", async () => {
    const { container, unmount } = await mountTable(
      makeResult([{ name: "Ada", points: 10 }]),
    )
    const tableWrapper = (container.children as DomElement[]).find(
      (node) => node.nodeType === 1 && node.getAttribute("role") === "table",
    )
    const [, scroller] = rowGroups(container)
    expect(tableWrapper).toBeDefined()
    expect(scroller).toBeDefined()
    expect(tableWrapper!.getAttribute("class")).not.toContain("has-focus-visible")

    const reactPropsKey = Object.keys(scroller!).find((k) =>
      k.startsWith("__reactProps$"),
    )
    const props = reactPropsKey
      ? (Reflect.get(scroller!, reactPropsKey) as {
          onFocus?: (e: unknown) => void
          onBlur?: () => void
        })
      : undefined
    expect(props?.onFocus).toBeTypeOf("function")

    await act(async () => {
      props!.onFocus!({
        target: { matches: (sel: string) => sel === ":focus-visible" },
      })
    })
    expect(tableWrapper!.getAttribute("class")?.split(/\s+/)).toContain(
      "after:outline-2",
    )

    await act(async () => {
      props!.onBlur?.()
    })
    expect(tableWrapper!.getAttribute("class")?.split(/\s+/)).not.toContain(
      "after:outline-2",
    )

    await unmount()
  })
})
