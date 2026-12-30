import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { cleanup, findAll, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { SOUND_DEFAULTS } from "@razzoozle/common/constants"
import { createInstance } from "i18next"
import { act, type ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../../locales/de/game.json"
import { PhoneRead } from "../PhoneRead"

vi.mock("../../SoundSheet", () => ({ SoundSheet: () => null }))
const played = vi.hoisted(() => [] as [url: string, volume: number][])
vi.mock("@razzoozle/web/features/game/utils/useSfx", async () => {
  const { useCallback } = await import("react")
  return {
    loadClip: vi.fn(),
    useSfx: (url: string, volume: number) => useCallback(() => { played.push([url, volume]) }, [url, volume]),
  }
})
vi.mock("../../../components/CircularTimer", () => ({
  default: ({ seconds, total }: { seconds: number; total: number }) => <p>{`Uhr ${seconds}/${total}`}</p>,
}))

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, interpolation: { escapeValue: false }, resources: { de: { game: de } } })
type Node = DomElement & { textContent?: string; nodeValue?: string; children: Node[] }
const text = (node: Node): string => node.getAttribute?.("class")?.split(" ").includes("invisible") ? "" :
  node.children.length ? node.children.map(text).filter(Boolean).join(" ") : node.nodeValue ?? node.textContent ?? ""
let container: Node | null = null
const show = (element: ReactNode) => render(
  <div ref={node => { container = node as unknown as Node }}>
    <I18nextProvider i18n={i18n}>{element}</I18nextProvider>
  </div>,
)
const screen = () => text(container!).replace(/\s+/g, " ")
const stubDom = () => {
  setupDom()
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  Object.assign(document, { fonts: { ready: Promise.resolve() }, visibilityState: "visible" })
}

beforeEach(() => {
  played.length = 0
  vi.useFakeTimers()
  stubDom()
})
afterEach(async () => {
  // FitText refits once the fonts are ready: let React finish before the DOM goes.
  await act(() => vi.runOnlyPendingTimersAsync())
  cleanup()
  vi.useRealTimers()
})

it("names_who_suggested_the_question", () => {
  show(<PhoneRead data={{ question: "Welcher Berg?", cooldown: 3, submittedBy: "Noah" }} />)
  expect(screen()).toContain("Noah")
})

it("countdown_and_reading", () => {
  show(<PhoneRead data={{ question: "Wie heisst die Bundesstadt?", cooldown: 3 }} />)
  for (const line of ["Lies zuerst", "Gleich kannst du antworten.", "Uhr 3/3", "Wie heisst die Bundesstadt?"]) {
    expect(screen()).toContain(line)
  }
  expect(screen()).not.toContain("zählt")
  // The reading time runs without any answer time limit.
  act(() => { vi.advanceTimersByTime(1000) })
  expect(screen()).toContain("Uhr 2/3")
  act(() => { vi.advanceTimersByTime(5000) })
  expect(screen()).toContain("Uhr 0/3")
})

it.each([
  [{ bonus: true }, "Diese Frage zählt doppelt."],
  [{ practice: true }, "Diese Frage zählt nicht."],
])("reading_note_%o", (extra, note) => {
  show(<PhoneRead data={{ question: "Frage", cooldown: 3, ...extra }} />)
  expect(screen()).toContain(note)
})

it("picture_stands_with_the_question", () => {
  const media = { type: "image", url: "/media/tier.webp" } as const
  show(<PhoneRead data={{ question: "Welches Tier ist hier abgebildet?", cooldown: 3, media }} />)
  expect(findAll(p => p.src === media.url).map(p => p.alt)).toEqual(["Welches Tier ist hier abgebildet?"])
  for (const line of ["Lies zuerst", "Uhr 3/3", "Welches Tier ist hier abgebildet?"]) expect(screen()).toContain(line)
  act(() => { vi.advanceTimersByTime(1000) })
  expect(screen()).toContain("Uhr 2/3")
})

it("sound_waits_for_the_answers", () => {
  show(<PhoneRead data={{ question: "Was hörst du?", cooldown: 3, media: { type: "audio", url: "/media/ton.mp3" } }} />)
  expect(findAll(p => p.src !== undefined)).toEqual([])
})

it("question_is_heard_once_when_it_comes", () => {
  show(<PhoneRead data={{ totalAnswers: 4, questionNumber: 2 }} />)
  expect(played).toEqual([])
  show(<PhoneRead data={{ question: "Welcher Berg?", cooldown: 3 }} />)
  act(() => { vi.advanceTimersByTime(2000) })
  expect(played).toEqual([[SOUND_DEFAULTS.show, 0.5]])
})

it("prepared_has_no_question_yet", () => {
  show(<PhoneRead data={{ totalAnswers: 4, questionNumber: 2 }} />)
  expect(screen()).toContain("Schau nach vorn.")
  expect(screen()).not.toContain("Uhr")
})
