import { EVENTS } from "@razzoozle/common/constants"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
import managerDe from "@razzoozle/web/locales/de/manager.json"

import ConfigGameMode from "./ConfigGameMode"
import { mount, reply, resetHarness, sent, setConnected } from "./testHarness"
import { ACK_TIMEOUT_MS } from "./useAckQueue"
import { useOptimisticConfigToggle } from "./useOptimisticConfigToggle"

vi.mock("./useOptimisticConfigToggle", { spy: true })
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({ useSelectConsoleTab: () => vi.fn() }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("./testHarness")).socketContext)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))

// Node-env SSR render (no jsdom — see vitest.config.ts). Same convention as
// ParticipantCapSetting.test.tsx: i18next mocked to return the raw key (or
// `defaultValue` when given), so assertions target stable key strings
// instead of locale copy that can change independently of this test.
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "de" },
    t: (key: string, options?: { defaultValue?: string; count?: number; threshold?: number }) => {
      const prefix = "manager:gameMode.flowerBattle."
      const name = key.slice(prefix.length)
      const flower = managerDe.gameMode.flowerBattle as Record<string, unknown>
      const message = flower[name]
      if (key.startsWith(prefix) && /^(powerups|acidRain)(On|Off)$|^powerupThresholdSaved$/.test(name) && typeof message === "string") {
        return message.replace("{{threshold}}", String(options?.threshold))
      }
      return options?.defaultValue ?? key
    },
  }),
}))

const baseConfig: ManagerConfig = {
  quizz: [],
  results: [],
  submissions: [],
}

function renderGameMode(config: ManagerConfig): string {
  return renderToStaticMarkup(
    <ConfigProvider data={config}>
      <ConfigGameMode />
    </ConfigProvider>,
  )
}

/** Extracts the aria-checked value of the toggle button that follows a given id. */
function toggleStateAfter(html: string, id: string): string | null {
  const marker = `id="${id}"`
  const start = html.indexOf(marker)
  if (start === -1) {
    return null
  }
  const match = /aria-checked="(true|false)"/.exec(html.slice(start))
  return match ? match[1] : null
}

describe("ConfigGameMode — experience-modes availability toggle (WP-EXP-05)", () => {
  it("renders the toggle unchecked and hides mode badges when no mode is unlocked", () => {
    const html = renderGameMode({
      ...baseConfig,
      experienceModesEnabled: "",
    })

    expect(html).toContain('id="setting-experience-modes"')
    expect(toggleStateAfter(html, "setting-experience-modes")).toBe("false")
    expect(html).not.toContain(
      "manager:selectQuizz.experienceMode.options.classic.name",
    )
  })

  it("renders the toggle unchecked when the field is absent (back-compat default)", () => {
    const html = renderGameMode(baseConfig)

    expect(toggleStateAfter(html, "setting-experience-modes")).toBe("false")
  })

  it("renders the toggle checked and shows one badge per unlocked mode", () => {
    const html = renderGameMode({
      ...baseConfig,
      experienceModesEnabled: "classic,pyramidclimb,deepseaescape",
    })

    expect(toggleStateAfter(html, "setting-experience-modes")).toBe("true")
    expect(html).toContain(
      "manager:selectQuizz.experienceMode.options.classic.name",
    )
    expect(html).toContain(
      "manager:selectQuizz.experienceMode.options.pyramid_climb.name",
    )
    expect(html).toContain(
      "manager:selectQuizz.experienceMode.options.deep_sea_escape.name",
    )
  })

  it("shows only the unlocked subset when the CSV allow-list is partial", () => {
    const html = renderGameMode({
      ...baseConfig,
      experienceModesEnabled: "classic",
    })

    expect(toggleStateAfter(html, "setting-experience-modes")).toBe("true")
    expect(html).toContain(
      "manager:selectQuizz.experienceMode.options.classic.name",
    )
    expect(html).not.toContain(
      "manager:selectQuizz.experienceMode.options.pyramid_climb.name",
    )
    expect(html).not.toContain(
      "manager:selectQuizz.experienceMode.options.deep_sea_escape.name",
    )
  })

  it("ignores an unknown CSV token without crashing and without a stray badge", () => {
    const html = renderGameMode({
      ...baseConfig,
      experienceModesEnabled: "classic,not-a-real-mode",
    })

    expect(toggleStateAfter(html, "setting-experience-modes")).toBe("true")
    expect(html).toContain(
      "manager:selectQuizz.experienceMode.options.classic.name",
    )
    expect(html).not.toContain("not-a-real-mode")
  })
})

describe("ConfigGameMode — Blüten-Battle mode card (WP-FLB-18)", () => {
  it("badges flowerbattle alongside the other three when fully unlocked", () => {
    const html = renderGameMode({
      ...baseConfig,
      experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle",
    })

    expect(toggleStateAfter(html, "setting-experience-modes")).toBe("true")
    expect(html).toContain(
      "manager:selectQuizz.experienceMode.options.flower_battle.name",
    )
  })

  it("keeps the mode settings available without duplicate headings or a locked world illustration", () => {
    const html = renderGameMode({
      ...baseConfig,
      experienceModesEnabled: "",
    })

    expect(html).toContain(">manager:gameMode.flowerBattle.name</h2>")
    expect(html).not.toContain("manager:gameMode.sections.flowerBattle")
    expect(html).toContain("manager:gameMode.flowerBattle.description")
    // One hint only: the team requirement. The page note covers when it applies.
    expect(html).toContain(
      "manager:selectQuizz.experienceMode.teamsRequiredHint",
    )
    expect(html).not.toContain("manager:selectQuizz.experienceMode.devicesOnlyHint")
    expect(html).not.toContain(
      "manager:gameMode.flowerBattle.recommendedParticipants",
    )
    expect(html).not.toContain("manager:gameMode.flowerBattle.nextGame")
    expect(html).not.toContain("manager:gameMode.flowerBattle.backgroundHint")
    expect(html).not.toContain("<img")
    // No background/seed selector — only the power-up settings.
    expect(html).not.toContain('id="setting-flower-battle-background"')
  })

  it("hides the legacy target level", () => {
    const html = renderGameMode({ ...baseConfig, flowerBattleTargetLevel: 20 })
    expect(html).not.toContain('id="flower-battle-target-level"')
  })

  it("provides concise, value-specific messages for acknowledged saves", () => {
    renderGameMode(baseConfig)
    const options = vi.mocked(useOptimisticConfigToggle).mock.calls.map(([option]) => option)
    const message = (key: string, value: boolean | number) =>
      options.find((option) => option.patchKey === key)?.toastMessage(value)
    expect(message("flowerBattlePowerupsEnabled", false)).toBe("Power-ups ausgeschaltet")
    expect(message("flowerBattlePowerupsEnabled", true)).toBe("Power-ups eingeschaltet")
    expect(message("flowerBattleAcidRainEnabled", false)).toBe("Saurer Regen ausgeschaltet")
    expect(message("flowerBattleAcidRainEnabled", true)).toBe("Saurer Regen eingeschaltet")
    expect(message("flowerBattlePowerupThreshold", 3)).toBe("Schwelle: 3 Sonnenpunkte")
  })

  it("renders exactly the 5 value-bounded power-up threshold options, default 3 selected", () => {
    const html = renderGameMode(baseConfig)

    const select = /<select[^>]*id="flower-battle-powerup-threshold"[^>]*>[\s\S]*?<\/select>/.exec(
      html,
    )?.[0]
    expect(select).toBeDefined()
    const optionValues = [...(select ?? "").matchAll(/<option value="(\d+)"/g)].map(
      (m) => m[1],
    )
    expect(optionValues).toEqual(["1", "2", "3", "4", "5"])
    expect(select).toContain('value="3" selected')
  })

  it("power-ups and acid-rain toggles default to checked (on)", () => {
    const html = renderGameMode(baseConfig)

    expect(toggleStateAfter(html, "setting-flower-battle-powerups")).toBe(
      "true",
    )
    expect(toggleStateAfter(html, "setting-flower-battle-acid-rain")).toBe(
      "true",
    )
  })

  it("reflects a persisted config value instead of the default", () => {
    const html = renderGameMode({
      ...baseConfig,
      flowerBattlePowerupsEnabled: false,
      flowerBattleAcidRainEnabled: false,
      flowerBattlePowerupThreshold: 1,
    })

    expect(toggleStateAfter(html, "setting-flower-battle-powerups")).toBe(
      "false",
    )
    expect(toggleStateAfter(html, "setting-flower-battle-acid-rain")).toBe(
      "false",
    )
    const thresholdSelect = /<select[^>]*id="flower-battle-powerup-threshold"[^>]*>[\s\S]*?<\/select>/.exec(
      html,
    )?.[0]
    expect(thresholdSelect).toContain('value="1" selected')
  })
})

function elementText(html: string, openAt: number): string | null {
  const openEnd = html.indexOf(">", openAt)
  const close = html.indexOf("</", openEnd)
  if (openEnd === -1 || close === -1) return null
  return html.slice(openEnd + 1, close)
}

describe("ConfigGameMode — page note", () => {
  it("says what the defaults are for and stays distinct from the team-mode switch", () => {
    const html = renderGameMode(baseConfig)
    const heading = html.indexOf("<h1")
    const note = elementText(html, html.indexOf("<p", heading))
    const teamDescription = elementText(
      html,
      html.indexOf('id="setting-team-mode-desc"'),
    )

    expect(note).toBe("manager:gameMode.note")
    expect(teamDescription).toBe("manager:gameMode.description")
    expect(note).not.toBe(teamDescription)
    expect(managerDe.gameMode.note).toBe(
      "Vorgaben für neue Spiele. Beim Start lassen sie sich für ein einzelnes Spiel ändern.",
    )
    expect(managerDe.gameMode.description).toBe(
      "Im Team-Modus werden Punkte pro Team aufsummiert und eine Team-Rangliste angezeigt.",
    )
  })

  it("does not display a restart-required badge on team mode or class mode", () => {
    const html = renderGameMode(baseConfig)
    expect(html).not.toContain("restartRequired")
    expect(html).not.toContain("common:restartRequired")
  })
})

const german = (key: string): string =>
  String(
    key
      .replace("manager:", "")
      .split(".")
      .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], managerDe),
  )

interface Node {
  id?: string
  textContent?: string
  nodeValue?: string
  children?: Node[]
  getAttribute?: (name: string) => string | null
}

const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)]
const textOf = (node: Node): string =>
  node.nodeValue ?? (node.children?.length ? node.children.map(textOf).join("") : (node.textContent ?? ""))

describe("ConfigGameMode — calmer defaults page", () => {
  afterEach(resetHarness)

  const everything: ManagerConfig = {
    ...baseConfig,
    experienceModesEnabled: "classic",
    teamMode: true,
  }

  async function defaults(config = baseConfig) {
    const container = (await mount(
      <ConfigProvider data={config}>
        <ConfigGameMode />
      </ConfigProvider>,
    )) as unknown as Node
    const find = (id: string) => {
      const node = all(container).find((n) => (n.id || n.getAttribute?.("id")) === id || n.getAttribute?.("data-testid") === id)
      if (!node) throw new Error(`Missing ${id}`)
      return node
    }
    const click = (id: string) =>
      act(async () => {
        const node = find(id)
        const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))!
        ;(node as unknown as Record<string, { onClick: () => void }>)[key].onClick()
      })
    const savedRows = () =>
      all(container)
        .filter((n) => (n.id || n.getAttribute?.("id") || "").startsWith("setting-"))
        .filter((n) => !/-(switch|title|desc|status|reason)$/.test(n.id || n.getAttribute?.("id") || ""))
        .filter((n) => textOf(n).includes("manager:design.saved"))
        .map((n) => n.id || n.getAttribute?.("id"))

    return { click, find, savedRows, saved: () => textOf(container).includes("manager:gameMode.autoSaved") }
  }

  it("keeps a legacy subset until the worlds switch explicitly writes none or all", async () => {
    const { click, find, saved } = await defaults({ ...baseConfig, experienceModesEnabled: "classic,flowerbattle" })
    await click("gamemode-worlds")
    expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG)).toEqual([])
    await click("setting-experience-modes-switch")
    expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG)).toEqual([{ experienceModesEnabled: "" }])
    await reply(EVENTS.MANAGER.CONFIG, { experienceModesEnabled: "" })
    expect(saved()).toBe(true)
    await click("setting-experience-modes-switch")
    expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG).at(-1)).toEqual({
      experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle",
    })
    expect(saved()).toBe(false)
    await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.saveFailed")
    expect(find("setting-experience-modes-switch").getAttribute?.("aria-checked")).toBe("false")
  })

  it("M11: a delayed first echo cannot confirm the second change, which is refused", async () => {
    const { click, find, savedRows, saved } = await defaults()
    const preference = vi.fn()
    Object.assign(window, { localStorage: { setItem: preference } })
    const writes = () => sent(EVENTS.MANAGER.SET_GAME_CONFIG)
    expect(saved()).toBe(false)
    await click("setting-lobby-locked-switch")
    await click("setting-low-latency-switch")
    expect(writes()).toEqual([{ joinLocked: true }])
    expect(preference).toHaveBeenLastCalledWith("razzoozle_low_latency_enabled", "1")
    await reply(EVENTS.MANAGER.CONFIG, { joinLocked: false, lowLatencyEnabled: false })
    expect(writes()).toHaveLength(1)
    expect(saved()).toBe(false)
    await reply(EVENTS.MANAGER.CONFIG, { joinLocked: true, lowLatencyEnabled: false })
    expect(writes()).toEqual([{ joinLocked: true }, { lowLatencyEnabled: true }])
    expect(savedRows()).toEqual([])
    expect(saved()).toBe(false)
    await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.saveFailed")
    expect(find("setting-lobby-locked-switch").getAttribute?.("aria-checked")).toBe("true")
    expect(find("setting-low-latency-switch").getAttribute?.("aria-checked")).toBe("false")
    expect(preference).toHaveBeenLastCalledWith("razzoozle_low_latency_enabled", "0")
    expect(saved()).toBe(false)
    await click("setting-low-latency-switch")
    await reply(EVENTS.MANAGER.CONFIG, { lowLatencyEnabled: true })
    expect(saved()).toBe(true)
  })

  it.each(["disconnect", "timeout"])("restores the local quick mode preference after %s", async reason => {
    const { click, saved, find } = await defaults()
    vi.useFakeTimers()
    const preference = vi.fn()
    Object.assign(window, { localStorage: { setItem: preference } })
    await click("setting-low-latency-switch")
    if (reason === "disconnect") await setConnected(false)
    else await act(async () => { vi.advanceTimersByTime(ACK_TIMEOUT_MS) })
    expect(find("setting-low-latency-switch").getAttribute?.("aria-checked")).toBe("false")
    expect(preference).toHaveBeenLastCalledWith("razzoozle_low_latency_enabled", "0")
    expect(saved()).toBe(false)
  })

  it("Gespeichert erscheint nur an der geänderten Zeile", async () => {
    const { click, savedRows } = await defaults()
    await click("setting-lobby-locked-switch")
    expect(savedRows()).toEqual([])
    await reply(EVENTS.MANAGER.CONFIG, { joinLocked: true })
    expect(savedRows()).toEqual(["setting-lobby-locked"])

    await click("gamemode-endScreen")
    await click("setting-end-screen-top3-switch")
    expect(savedRows()).toEqual([])
    await reply(EVENTS.MANAGER.CONFIG, { endScreenModes: "full,private" })
    expect(savedRows()).toEqual(["setting-end-screen-top3"])

    // A refused change leaves no claim behind.
    await click("gamemode-flow")
    await click("setting-lobby-locked-switch")
    await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.saveFailed")
    expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG)).toHaveLength(3)
    expect(savedRows()).toEqual([])
    expect(german("manager:design.saved")).toBe("Gespeichert")
  })

  it("letztes Schlussbild lässt sich nicht ausschalten, der Grund ist sichtbar", () => {
    const html = renderGameMode({ ...baseConfig, endScreenModes: "top3" })
    const last = /<button[^>]*id="setting-end-screen-top3-switch"[^>]*>/.exec(html)?.[0]
    expect(last).toContain('disabled=""')
    expect(html).toMatch(
      /<span id="setting-end-screen-top3-reason"[^>]*>manager:gameMode.endScreenMinOneActive<\/span>/,
    )
  })

  it("kein Abschnittstitel gleicht seiner einzigen Zeile", () => {
    for (const config of [baseConfig, everything]) {
      const sections = renderGameMode(config).split("<h2").slice(1)
      expect(sections.length).toBeGreaterThan(1)
      for (const section of sections) {
        const title = />([^<]*)<\/h2>/.exec(section)![1]
        const rows = [...section.matchAll(/id="setting-[^"]*-title"[^>]*>(?:<[^>]*>)*([^<]+)</g)]
        if (rows.length === 1) expect(german(rows[0][1])).not.toBe(german(title))
      }
    }
    const html = renderGameMode(baseConfig)
    expect(html).not.toContain("manager:gameMode.sections.experience")
    expect(html).not.toContain("manager:gameMode.sections.scoring")
  })

  it("keeps all controls in the four groups with scoring under game flow", () => {
    const ids = [...renderGameMode(everything).matchAll(/id="(setting-[^"]*?)-title"/g)].map((m) => m[1])
    expect(ids).toEqual([
      "setting-team-mode",
      "setting-low-latency",
      "setting-lobby-locked",
      "setting-randomize-answers",
      "setting-scoring-mode",
      "setting-experience-modes",
      "setting-flower-battle-powerups",
      "setting-flower-battle-acid-rain",
      "setting-flower-battle-powerup-threshold",
      "setting-end-screen-full",
      "setting-end-screen-top3",
      "setting-end-screen-private",
      "setting-klassen-mode",
    ])
  })
})
