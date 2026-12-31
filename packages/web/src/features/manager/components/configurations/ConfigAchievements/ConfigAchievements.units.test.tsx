import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createInstance } from "i18next"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import type { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import ConfigAchievements from "./ConfigAchievements"

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => ({ status: "idle" }) }))

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>()
  return {
    ...actual,
    useReducedMotion: () => true,
    AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  }
})

const mocks = vi.hoisted(() => ({
  emit: vi.fn(),
  emitWithAck: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  config: { achievements: [] as Array<Record<string, unknown>> },
}))

vi.mock("react-hot-toast", () => ({
  default: { error: mocks.toastError, success: mocks.toastSuccess },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: vi.fn(),
  useSocket: () => ({
    socket: {
      emit: mocks.emit,
      connected: true,
      timeout: () => ({ emitWithAck: mocks.emitWithAck }),
    },
  }),
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => mocks.config,
}))

vi.mock(
  "@razzoozle/web/features/manager/contexts/action-footer-host-context",
  () => ({
    useActionFooterHostOptional: () => ({
      target: {} as HTMLElement,
      register: vi.fn(() => () => undefined),
      registrationCount: 1,
      setTarget: vi.fn(),
      variant: "compact",
    }),
  }),
)

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return { ...actual, createPortal: (children: ReactNode) => children }
})

async function achievementsI18n(language: string) {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    fallbackLng: false,
    ns: ["manager", "game", "common"],
    resources: {
      [language]: {
        manager: (await import(`../../../../../locales/${language}/manager.json`))
          .default,
        game: (await import(`../../../../../locales/${language}/game.json`))
          .default,
        common: (await import(`../../../../../locales/${language}/common.json`))
          .default,
      },
    },
  })
  return i18n
}

describe("ConfigAchievements threshold unit rendering", () => {
  it.each([
    ["de", "Plätze", "Pkt"],
    ["en", "places", "pts"],
    ["es", "Lugares", "Ptos"],
    ["fr", "Places", "Pts"],
    ["it", "Posizioni", "Pti"],
    ["zh", "个位置", "分"],
  ] as const)(
    "renders translated threshold units instead of raw i18n keys in %s",
    async (language, placesLabel, pointsLabel) => {
      const i18n = await achievementsI18n(language)
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ConfigAchievements />
        </I18nextProvider>,
      )

      expect(html).not.toContain("achievements.places")
      expect(html).not.toContain("achievements.points")
      expect(html).toContain(placesLabel)
      expect(html).toContain(pointsLabel)
    },
  )
})

type Props = Record<string, unknown>

const reactProps = (node: DomElement): Props =>
  (node as unknown as Record<string, Props>)[
    Object.keys(node).find((key) => key.startsWith("__reactProps$")) ?? ""
  ] ?? {}

function find(node: DomElement, match: (props: Props) => boolean): DomElement {
  const walk = (current: DomElement): DomElement | undefined => {
    if (current.nodeType !== 1) return undefined
    if (match(reactProps(current))) return current
    for (const child of current.children as DomElement[]) {
      const hit = walk(child)
      if (hit) return hit
    }
    return undefined
  }
  const found = walk(node)
  if (!found) throw new Error("Element was not rendered")
  return found
}

describe("ConfigAchievements one line per trophy", () => {
  let root: Root | undefined
  let container: DomElement

  beforeEach(() => {
    mocks.config = { achievements: [] }
    mocks.emit.mockReset()
    mocks.emitWithAck.mockReset()
    mocks.toastError.mockReset()
    mocks.toastSuccess.mockReset()
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterEach(async () => {
    await flushAct(() => root?.unmount())
    root = undefined
    vi.unstubAllGlobals()
  })

  const mount = async () => {
    const i18n = await achievementsI18n("de")
    const doc = createDomDocument()
    // The medal is an SVG, which the shim does not build on its own.
    Object.assign(doc, {
      createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
    })
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", doc.defaultView)
    container = doc.createElement("div")
    doc.body.appendChild(container)
    root = createRoot(container as unknown as Element)
    await flushAct(() =>
      root!.render(
        <I18nextProvider i18n={i18n}>
          <ConfigAchievements />
        </I18nextProvider>,
      ),
    )
    return i18n
  }

  const field = (id: string) => reactProps(find(container, (p) => p.id === id))
  const saveButton = () =>
    reactProps(
      find(container, (p) => p["data-testid"] === "achievements-save-btn"),
    )
  const type = async (id: string, value: string) => {
    await flushAct(() =>
      (field(id).onChange as (event: unknown) => void)({ target: { value } }),
    )
    await flushAct(() => (field(id).onBlur as (() => void) | undefined)?.())
  }
  const save = () =>
    // Braces: act must not wait for the answer the test has yet to give.
    flushAct(() => {
      ;(saveButton().onClick as (event: unknown) => void)({})
    })
  const sent = () =>
    (mocks.emitWithAck.mock.calls.at(-1) as [string, { config: Record<string, Props> }])

  it("eigener Name bleibt, sonst steht der Name aus Teil 02", async () => {
    mocks.config = { achievements: [{ id: "first_correct", name: "Pokal" }] }
    const i18n = await achievementsI18n("de")
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ConfigAchievements />
      </I18nextProvider>,
    )

    expect(html).toContain('value="Pokal"')
    expect(html).not.toContain(`>${i18n.t("game:achievements.first_correct.name")}<`)
    expect(html).toContain(
      `placeholder="${i18n.t("game:achievements.participation.name")}"`,
    )
  })

  it("Ablehnung des Servers: Fehler, Eingaben bleiben, Speichern bleibt möglich", async () => {
    let answer!: (value: boolean) => void
    mocks.emitWithAck.mockImplementation(
      () => new Promise<boolean>((resolve) => { answer = resolve }),
    )
    const i18n = await mount()
    await type("ach-name-streak_3", "Pokal")

    await save()
    expect(sent()[0]).toBe(EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG)
    expect(mocks.toastSuccess).not.toHaveBeenCalled()

    await flushAct(() => answer(false))
    expect(mocks.toastSuccess).not.toHaveBeenCalled()
    expect(mocks.toastError).toHaveBeenCalledWith(
      i18n.t("errors:manager.saveFailed"),
      expect.anything(),
    )
    expect(field("ach-name-streak_3").value).toBe("Pokal")
    expect(saveButton()["aria-disabled"]).toBeFalsy()

    await save()
    await flushAct(() => answer(true))
    expect(mocks.emitWithAck).toHaveBeenCalledTimes(2)
    expect(mocks.toastSuccess).toHaveBeenCalledTimes(1)
    expect(saveButton()["aria-label"]).toBe(
      i18n.t("manager:achievementsConfig.saved"),
    )
  })

  it("geleerte eigene Namen und Beschreibungen gehen ausdrücklich leer an den Server", async () => {
    mocks.config = { achievements: [
      { id: "streak_3", name: "Pokal", description: "Drei Siege" },
      { id: "streak_5", name: "Krone", description: "Fünf Siege" },
    ] }
    mocks.emitWithAck.mockResolvedValue(false)
    await mount()
    await type("ach-name-streak_3", "")
    await type("ach-desc-streak_3", "")
    await save()
    const { config } = sent()[1]
    expect(config.streak_3.name).toBe("")
    expect(config.streak_3.description).toBe("")
    expect(config.streak_5.name).toBe("Krone")
    expect(config.streak_5.description).toBe("Fünf Siege")
    // Never named here: another admin may have done so meanwhile.
    expect(config.streak_10.name).toBeUndefined()
    expect(config.streak_10.description).toBeUndefined()
  })

  it("«0,4» bei speedy_gonzales sendet 400, «0,05» wird auf 100 begrenzt", async () => {
    mocks.config = { achievements: [{ id: "speedy_gonzales", threshold: 500 }] }
    mocks.emitWithAck.mockResolvedValue(false)
    await mount()
    expect(field("ach-thresh-speed_demon").value).toBe("1")
    expect(field("ach-thresh-speedy_gonzales").value).toBe("0,5")

    await type("ach-thresh-speedy_gonzales", "0,4")
    expect(field("ach-thresh-speedy_gonzales").value).toBe("0,4")
    await save()
    expect(sent()[1].config.speedy_gonzales.threshold).toBe(400)

    await type("ach-thresh-speedy_gonzales", "0,05")
    await save()
    expect(sent()[1].config.speedy_gonzales.threshold).toBe(100)
    expect(field("ach-thresh-speedy_gonzales").value).toBe("0,1")
  })

  it("Trophäe aus: Felder gedämpft, aber lesbar", async () => {
    mocks.config = { achievements: [{ id: "streak_3", enabled: false }] }
    await mount()

    for (const part of ["name", "desc", "thresh", "bonus"]) {
      const off = field(`ach-${part}-streak_3`)
      expect(String(off.className)).toContain("text-ink-subtle ")
      expect(String(off.className)).not.toMatch(/(^| )opacity-/)
      expect(off.disabled).toBeFalsy()
    }
    expect(String(field("ach-name-streak_5").className)).not.toMatch(
      /(^| )text-ink-subtle( |$)/,
    )
  })

  const change = (id: string, value: string) =>
    flushAct(() =>
      (field(id).onChange as (event: unknown) => void)({ target: { value } }),
    )

  it("rundet jede Schwelle auf eine ganze Zahl", async () => {
    mocks.emitWithAck.mockResolvedValue(false)
    await mount()

    await type("ach-thresh-streak_3", "3,5")
    await type("ach-thresh-sharpshooter", "95.4")
    await save()

    expect(sent()[1].config.streak_3.threshold).toBe(4)
    expect(sent()[1].config.sharpshooter.threshold).toBe(95)
  })

  it("rundet die Bonuspunkte auf eine ganze Zahl", async () => {
    mocks.emitWithAck.mockResolvedValue(false)
    await mount()

    await change("ach-bonus-streak_3", "3.5")
    await save()

    expect(sent()[1].config.streak_3.bonus).toBe(4)
  })

  it("Speichern wird schon beim Tippen einer Schwelle aktiv", async () => {
    mocks.emitWithAck.mockResolvedValue(false)
    await mount()
    expect(saveButton()["aria-disabled"]).toBeTruthy()

    await change("ach-thresh-speedy_gonzales", "0,8")
    expect(saveButton()["aria-disabled"]).toBeFalsy()
    await save()
    expect(sent()[1].config.speedy_gonzales.threshold).toBe(800)

    // Emptied again: the value from before the edit counts, not a step between.
    await change("ach-thresh-sharpshooter", "6")
    await change("ach-thresh-sharpshooter", "")
    await save()
    expect(sent()[1].config.sharpshooter.threshold).toBe(95)
  })

  it("sperrt die Felder, solange gespeichert wird", async () => {
    let answer!: (value: boolean) => void
    mocks.emitWithAck.mockImplementation(
      () => new Promise<boolean>((resolve) => { answer = resolve }),
    )
    await mount()
    const locked = () => {
      let node = find(container, (p) => p.id === "ach-name-streak_3")
      while (node.tagName !== "FIELDSET") {
        if (!node.parentNode) throw new Error("Fields have no fieldset")
        node = node.parentNode
      }
      return reactProps(node).disabled
    }
    await type("ach-name-streak_3", "Pokal")
    expect(locked()).toBe(false)

    await save()
    expect(locked()).toBe(true)

    await flushAct(() => answer(false))
    expect(locked()).toBe(false)
  })

  it("das sichtbare «Ab» ist der Name, der Hinweis die Beschreibung", async () => {
    const i18n = await mount()
    const input = field("ach-thresh-streak_3")

    expect(input["aria-label"]).toBeUndefined()
    expect(
      find(container, (p) => p.htmlFor === "ach-thresh-streak_3"),
    ).toBeTruthy()
    const hint = find(container, (p) => p.id === input["aria-describedby"])
    expect(reactProps(hint).children).toBe(
      i18n.t("manager:achievementsConfig.thresholdHint.streak"),
    )
    expect(String(reactProps(hint).className)).not.toContain("hidden")
  })
})
