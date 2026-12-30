import { mergeAchievementsConfig, type MergedAchievement } from "@razzoozle/common/achievements"
import {
  button, cleanup, click, find, findAll, hasText, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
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

afterEach(cleanup)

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
const title = () => heading ? renderedText(heading as unknown as TestNode) : ""

it("collected_then_open", async () => {
  await showTrophies({ first_correct: 4, streak_3: 3, perfect_round: 10 })

  expect(title()).toBe("Deine Trophäen 2")
  expect(findAll((props) => props.style?.fontSize === "11.25rem")).toHaveLength(1)
  expect(rows().map(({ children: [name, count] }) => [name.props.children, count.props.children])).toEqual([
    ["3 richtig in Folge", "3-mal"],
    ["Erste richtige Antwort", "4-mal"],
  ])
  expect(findAll((props) => props.href === "/" && props.children === "Zurück")).toHaveLength(1)

  click(button("Noch offen"))
  expect(hasText("Noch 11 kannst du holen")).toBe(true)
  expect(rows()).toHaveLength(11)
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
  click(button("Noch offen"))
  expect(hasText("Noch 11 kannst du holen")).toBe(true)
  expect(hasText("Blitz")).toBe(true)
  expect(hasText("Kurz vor Schluss richtig")).toBe(false)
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
  click(button("Noch offen"))
  expect(hasText("Noch 13 kannst du holen")).toBe(true)
})

it("all_trophies_collected", async () => {
  await showTrophies(Object.fromEntries(catalog.map(({ id }) => [id, 1])))

  expect(title()).toBe("Du hast alle.")
  expect(findAll((props) => props.style?.fontSize === "11.25rem")).toHaveLength(1)
  expect(rows()).toHaveLength(13)
  expect(find((props) => props.href === "/" && props.children === "Neues Spiel").children).toBe("Neues Spiel")
  expect(findAll((props) => props.children === "Noch offen")).toHaveLength(0)
})

it("large_counts_use_swiss_grouping", async () => {
  await showTrophies({ first_correct: 1_234_567 })

  expect(hasText("1’234’567-mal")).toBe(true)
})
