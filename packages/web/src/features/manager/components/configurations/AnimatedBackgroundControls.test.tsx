import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createInstance } from "i18next"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

import AnimatedBackgroundControls from "./AnimatedBackgroundControls"
import { mount, resetHarness } from "./testHarness"

vi.mock("lucide-react", async (original) => ({ ...(await original<object>()), Sparkles: () => null }))

afterEach(resetHarness)

const descendants = (node: DomElement): DomElement[] => [node, ...node.children.flatMap((child) =>
  child && typeof child === "object" && "tagName" in child ? descendants(child as DomElement) : [],
)]

const value = {
  ...DEFAULT_THEME.backgrounds.animated,
  managerGame: { ...DEFAULT_THEME.backgrounds.animated.managerGame, speed: 1.7, intensity: 0.35, iconCount: 7, color: "#295361" },
}

async function renderControls(language: string, onChange = vi.fn()) {
  const i18n = await managerI18n(language)
  return descendants(await mount(
    <I18nextProvider i18n={i18n}>
      <AnimatedBackgroundControls value={value} onChange={onChange} />
    </I18nextProvider>,
  ))
}

async function managerI18n(language: string) {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    fallbackLng: false,
    ns: ["manager"],
    resources: {
      [language]: {
        manager: (await import(`../../../../locales/${language}/manager.json`))
          .default,
      },
    },
  })
  return i18n
}

describe("AnimatedBackgroundControls", () => {
  it("offers two landscape switches and no sliders or color fields", async () => {
    const nodes = await renderControls("de")
    const switches = nodes.filter((node) => node.getAttribute("role") === "switch")
    expect(switches.map((node) => node.getAttribute("id"))).toEqual([
      "anim-bg-managerGame-toggle-switch", "anim-bg-playerGame-toggle-switch",
    ])
    expect(nodes.filter((node) => node.tagName === "INPUT")).toEqual([])
  })

  it("turns off only the chosen landscape and retains its stored settings", async () => {
    const onChange = vi.fn()
    const nodes = await renderControls("de", onChange)
    const button = nodes.find((node) => node.getAttribute("id") === "anim-bg-managerGame-toggle-switch")!
    const propsKey = Object.keys(button).find((key) => key.startsWith("__reactProps$"))!
    const { onClick } = (button as unknown as Record<string, { onClick: () => void }>)[propsKey]!
    await act(async () => onClick())
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...value, managerGame: { ...value.managerGame, type: "none" } })
  })

  it.each([
    "de", "en", "es", "fr", "it", "zh",
  ])("renders the landscape title and switch labels in %s", async (language) => {
    const i18n = await managerI18n(language)
    const markup = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <AnimatedBackgroundControls value={value} onChange={vi.fn()} />
      </I18nextProvider>,
    )
    for (const key of ["title", "stage", "phone"]) {
      const labelKey = `manager:theme.landscape.${key}`
      expect(i18n.exists(labelKey)).toBe(true)
      expect(markup).toContain(i18n.t(labelKey))
    }
  })
})
