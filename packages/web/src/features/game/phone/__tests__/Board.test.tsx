import { I18nextProvider } from "react-i18next"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { cleanup, find, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import de from "../../../../locales/de/game.json"
import italian from "../../../../locales/it/game.json"
import zh from "../../../../locales/zh/game.json"
import { Board, type BoardProps } from "../Board"

const markup = (lng: "de" | "it" | "zh", props: BoardProps) => {
  const i18n = createInstance()
  void i18n.init({
    lng, initAsync: false, interpolation: { escapeValue: false },
    resources: { de: { game: de }, it: { game: italian }, zh: { game: zh } },
  })
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}><Board {...props} /></I18nextProvider>)
}

beforeEach(() => { vi.stubGlobal("window", { innerHeight: 844 }) })
afterEach(() => vi.unstubAllGlobals())

it("board_reading_order", () => {
  const html = markup("de", {
    tone: "empty", band: "yellow", bar: <button type="button">Weiter</button>,
    below: <p>Bern</p>, above: <h1>Leider falsch</h1>,
  })
  const order = ["Team Biber", "Leider falsch", "Bern", "Weiter"].map(text => html.indexOf(text))
  expect(order).not.toContain(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
})

it("board_band_names_team", () => {
  expect(markup("de", { tone: "right", band: "yellow", above: null })).toContain(">Team Biber<")
  expect(markup("it", { tone: "right", band: "blue", above: null })).toContain(">Squadra Aquila<")
  // The Chinese names already end in the word for team.
  expect(markup("zh", { tone: "right", band: "yellow", above: null })).toContain(">海狸队<")
  expect(markup("de", { tone: "team", team: "yellow", above: null })).not.toContain("Biber")
})

it("board_reserves_the_landscape_only_where_it_is_drawn", () => {
  setupDom()
  const { theme } = useThemeStore.getState()
  Object.assign(document, { documentElement: { getAttribute: () => "lobby" } })
  const size = (innerWidth: number, innerHeight: number) => Object.assign(window, { innerWidth, innerHeight })
  const reserves = () => find(props => props["data-phone-board"])["data-landscape"] === true
  const show = (key: string) => render(<Board key={key} tone="scene" landscape above={null} />)
  try {
    size(390, 844)
    show("iPhone 13")
    expect(reserves()).toBe(true)
    size(375, 553)
    show("iPhone 8 with the bars of Safari")
    expect(reserves()).toBe(false)
    size(390, 844)
    show("picture on")
    expect(reserves()).toBe(true)
    perform(() => useThemeStore.setState({
      theme: { ...theme, backgrounds: { ...theme.backgrounds, animated: { playerGame: { type: "none" } } } } as typeof theme,
    }))
    expect(reserves()).toBe(false)
    // Without Raz and Zoo the place stays: no text of the board moves with the setting.
    for (const change of [{ characterMode: "off" }, { characterMode: "reduced" }, { logo: "/theme/school.svg" }] as const) {
      perform(() => useThemeStore.setState({ theme: { ...theme, ...change } }))
      expect(reserves()).toBe(true)
    }
    // An upright tablet had no picture before. It gets one, and no place without it.
    size(768, 1024)
    perform(() => useThemeStore.setState({ theme: { ...theme } }))
    show("iPad")
    expect(reserves()).toBe(true)
    perform(() => useThemeStore.setState({ theme: { ...theme, characterMode: "off" } }))
    expect(reserves()).toBe(false)
  } finally {
    useThemeStore.setState({ theme })
    cleanup()
  }
})
