import { mergeAchievementsConfig, type MergedAchievement } from "@razzoozle/common/achievements"
import {
  button, cleanup, click, find, findAll, hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { trophyArt, trophyAssets } from "@razzoozle/web/features/characters/art/trophy"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import game from "@razzoozle/web/locales/de/game.json"
import common from "@razzoozle/web/locales/de/common.json"
import { Route } from "@razzoozle/web/pages/trophies"
import { createInstance } from "i18next"
import { act, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import TrophyGallery from "../TrophyGallery"
import { afterEach, expect, it, vi } from "vitest"
import { loadAchievementMeta } from "../../utils/achievements"

vi.mock("../../utils/achievements", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../utils/achievements")>(),
  loadAchievementMeta: vi.fn(),
}))

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
  useRouterState: () => "phone",
}))

afterEach(() => {
  cleanup()
  useThemeStore.setState(useThemeStore.getInitialState(), true)
})

const catalog = mergeAchievementsConfig({})
const writeStorage = vi.fn()
let heading: HTMLElement | undefined

type TestNode = Pick<HTMLElement, "getAttribute"> & {
  children?: TestNode[]; nodeValue?: string; textContent?: string
}

function renderedText(node: TestNode): string {
  if (node.getAttribute?.("aria-hidden") === "true") return ""
  if (node.children?.length) return node.children.map(renderedText).join("")
  return node.nodeValue ?? node.textContent ?? ""
}

async function showTrophies(counts: Record<string, number>, achievements: MergedAchievement[] = []) {
  setupDom()
  Object.assign(window, {
    matchMedia: (query: string) => ({
      matches: query === "(min-height: 480px)",
      addEventListener() {},
      removeEventListener() {},
    }),
  })
  heading = undefined
  const createElement = document.createElement.bind(document)
  vi.spyOn(document, "createElement").mockImplementation((tag) => {
    const element = createElement(tag)
    if (tag === "h1") heading = element
    Object.assign(element, { clientWidth: 320 })
    return element
  })
  Object.assign(document, { fonts: { ready: Promise.resolve() } })
  vi.stubGlobal("getComputedStyle", () => ({ paddingLeft: "0", paddingRight: "0", width: "100", fontSize: "16" }))
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  })
  const stored = JSON.stringify(counts)
  vi.stubGlobal("localStorage", { getItem: vi.fn().mockReturnValue(stored), setItem: writeStorage })
  vi.mocked(loadAchievementMeta).mockResolvedValue(achievements)
  const i18n = createInstance()
  await i18n.init({ lng: "de", initAsync: false, resources: { de: { game, common } } })
  const Page = Route.options.component as ComponentType
  await act(async () => render(<I18nextProvider i18n={i18n}><Page /></I18nextProvider>))
}

const rows = () => findAll((props) => props["data-testid"] === "trophy-row")
const figureLayers = () => findAll((props) => props["aria-hidden"] === "true" && props.className?.includes("pointer-events-none"))
const medals = () => findAll((props) => Object.values(trophyAssets).includes(props.src))
const tiles = () => findAll((props) => props["data-testid"] === "achievement-tile")
const title = () => heading ? renderedText(heading as unknown as TestNode) : ""

it("collected_then_open", async () => {
  await showTrophies({ first_correct: 4, streak_3: 3, perfect_round: 10 })

  expect(title()).toBe("Deine Trophäen 2")
  expect(findAll((props) => props.style?.fontSize === "11.25rem")).toHaveLength(1)
  expect(rows()).toHaveLength(2)
  expect(hasText("3 richtig in Folge")).toBe(true)
  expect(hasText("3-mal")).toBe(true)
  expect(hasText("Erste richtige Antwort")).toBe(true)
  expect(hasText("4-mal")).toBe(true)
  expect(medals().map(({ src, alt }) => [src, alt])).toEqual([
    [trophyArt.streak_3, ""], [trophyArt.first_correct, ""],
  ])
  expect(findAll((props) => props.href === "/" && props.children === "Zurück")).toHaveLength(1)

  click(button("Noch offen"))
  expect(hasText("Noch 11 kannst du holen")).toBe(true)
  expect(rows()).toHaveLength(11)
  expect(medals()).toHaveLength(11)
  expect(medals().map(({ src }) => src)).toContain(trophyAssets["streak_10-locked"])
  expect(tiles().every(({ style }) => style.backgroundImage.includes(trophyAssets["field-locked"]))).toBe(true)
  expect(hasText("gesperrt")).toBe(true)
  expect(hasText("Kurz vor Schluss richtig")).toBe(true)
  expect(hasText("Erste richtige Antwort")).toBe(false)
  expect(find((props) => props.href === "/").children).toBe("Neues Spiel")

  click(button("Zurück"))
  expect(title()).toBe("Deine Trophäen 2")
  expect(writeStorage).not.toHaveBeenCalled()
})

it("only_enabled_trophies_and_manager_names", async () => {
  const configured = catalog.map((item) => {
    if (item.id === "streak_3") return { ...item, threshold: 4 }
    if (item.id === "lucky_guess") return { ...item, enabled: false }
    if (item.id === "first_responder") return { ...item, name: "Blitz" }
    return item
  })
  await showTrophies({ streak_3: 1, lucky_guess: 2 }, configured)

  expect(title()).toBe("Deine Trophäen 1")
  expect(hasText("4 richtig in Folge")).toBe(true)
  expect(medals().map(({ src }) => src)).not.toContain(trophyArt.streak_3)
  expect(medals().map(({ src }) => src)).toContain(trophyAssets["streak_3-flamme"])
  click(button("Noch offen"))
  expect(hasText("Noch 11 kannst du holen")).toBe(true)
  expect(hasText("Blitz")).toBe(true)
  expect(hasText("Kurz vor Schluss richtig")).toBe(false)
  expect(medals().map(({ src }) => src)).toContain(trophyAssets["first_responder-locked"])
  expect(medals().map(({ src }) => src)).not.toContain(trophyAssets["lucky_guess-locked"])
})

it("reads stored trophies before the empty sentence can paint", async () => {
  const setItem = vi.fn()
  vi.stubGlobal("localStorage", {
    getItem: () => JSON.stringify({ first_correct: 2 }),
    setItem,
  })
  const i18n = createInstance()
  await i18n.init({ lng: "de", initAsync: false, resources: { de: { game, common } } })
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <TrophyGallery back={<a href="/">Zurück</a>} />
    </I18nextProvider>,
  )
  expect(html).not.toContain("Noch keine Trophäe")
  expect(html).toContain("2-mal")
  expect(setItem).not.toHaveBeenCalled()
})

it("no_trophies_collected", async () => {
  await showTrophies({})

  expect(hasText("Noch keine Trophäe")).toBe(true)
  expect(hasText("Die meisten holst du im Spiel mit anderen.")).toBe(true)
  expect(rows()).toHaveLength(0)
  expect(figureLayers()).toHaveLength(1)
  click(button("Noch offen"))
  expect(hasText("Noch 13 kannst du holen")).toBe(true)
  expect(figureLayers()).toHaveLength(0)
})

it("all_trophies_collected", async () => {
  await showTrophies(Object.fromEntries(catalog.map(({ id }) => [id, 1])))

  expect(title()).toBe("Du hast alle.")
  expect(findAll((props) => props.style?.fontSize === "11.25rem")).toHaveLength(1)
  expect(rows()).toHaveLength(13)
  expect(medals().map(({ src }) => src).sort()).toEqual(Object.values(trophyArt).sort())
  expect(find((props) => props.href === "/" && props.children === "Neues Spiel").children).toBe("Neues Spiel")
  expect(findAll((props) => props.children === "Noch offen")).toHaveLength(0)
})

it("keeps the text after an image error and recolours only the chosen tier field", async () => {
  await showTrophies({ first_correct: 1, streak_3: 1 })

  const first = find((props) => props.src === trophyArt.first_correct)
  perform(() => first.onError())
  expect(medals().map(({ src }) => src)).toEqual([trophyArt.streak_3])
  expect(hasText("Erste richtige Antwort")).toBe(true)

  perform(() => useThemeStore.getState().setTheme({
    ...DEFAULT_THEME,
    tierColors: { ...DEFAULT_THEME.tierColors, silver: DEFAULT_THEME.tierColors.gold },
  }))
  expect(medals().map(({ src }) => src)).toEqual([trophyArt.streak_3])
  expect(tiles()[0]).toMatchObject({ className: expect.stringContaining("bg-tier-silver"), style: undefined })
  expect(tiles()[1].style.backgroundImage).toContain(trophyAssets["field-bronze"])
})

it.each([{ characterMode: "off" }, { logo: "/theme/school.svg" }] as const)(
  "leaves the empty field clear and shows object-only artwork with %o",
  async (theme) => {
    useThemeStore.getState().setTheme({ ...DEFAULT_THEME, ...theme })
    await showTrophies({})
    expect(hasText("Noch keine Trophäe")).toBe(true)
    expect(figureLayers()).toHaveLength(0)
    click(button("Noch offen"))
    expect(rows()).toHaveLength(13)
    expect(medals()).toHaveLength(13)
    expect(medals().map(({ src }) => src)).toContain(trophyAssets["first_correct-locked-plain"])
  },
)

it("large_counts_use_swiss_grouping", async () => {
  await showTrophies({ first_correct: 1_234_567 })

  expect(hasText("1’234’567-mal")).toBe(true)
})
