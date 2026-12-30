import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createInstance } from "i18next"
import { act } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

import gameDe from "@razzoozle/web/locales/de/game.json"
import { useHapticsStore } from "@razzoozle/web/features/game/stores/haptics"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import {
  mount,
  resetHarness,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"

import AvToggles from "./AvToggles"

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...actual,
    createDomDocument: () => {
      const document = actual.createDomDocument()
      const createElement = document.createElement
      return Object.assign(document, {
        createElementNS: (_namespace: string, tag: string) => createElement(tag),
      })
    },
  }
})

vi.mock("@razzoozle/web/features/game/utils/haptics", () => ({
  hapticConfirm: vi.fn(),
  isHapticsSupported: () => true,
}))

const findButtons = (node: DomElement): DomElement[] => {
  const found: DomElement[] = []
  if (node.tagName === "BUTTON") found.push(node)
  for (const child of node.children) {
    if ((child as DomElement).nodeType === 1) {
      found.push(...findButtons(child as DomElement))
    }
  }
  return found
}

const mountToggles = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    ns: ["game"],
    defaultNS: "game",
    resources: { de: { game: gameDe } },
  })
  return mount(
    <I18nextProvider i18n={i18n}>
      <AvToggles />
    </I18nextProvider>,
  )
}

afterEach(async () => {
  await resetHarness()
  useSoundStore.setState({ muted: false, localMuted: false, displayMuted: null })
  useHapticsStore.setState({ enabled: true })
})

describe("AvToggles accessibility", () => {
  it("omits aria-pressed when using action labels for sound and haptics", async () => {
    await act(async () => {
      useSoundStore.setState({ muted: true, localMuted: true, displayMuted: null })
      useHapticsStore.setState({ enabled: true })
    })

    const container = await mountToggles()
    const [muteBtn, hapticsBtn] = findButtons(container)

    expect(muteBtn.getAttribute("aria-label")).toBe("Ton an")
    expect(muteBtn.hasAttribute("aria-pressed")).toBe(false)
    expect(hapticsBtn.getAttribute("aria-label")).toBe("Vibration aus")
    expect(hapticsBtn.hasAttribute("aria-pressed")).toBe(false)
  })

  it("keeps action labels consistent without aria-pressed in the opposite state too", async () => {
    await act(async () => {
      useSoundStore.setState({ muted: false, localMuted: false, displayMuted: null })
      useHapticsStore.setState({ enabled: false })
    })

    const container = await mountToggles()
    const [muteBtn, hapticsBtn] = findButtons(container)

    expect(muteBtn.getAttribute("aria-label")).toBe("Ton aus")
    expect(muteBtn.hasAttribute("aria-pressed")).toBe(false)
    expect(hapticsBtn.getAttribute("aria-label")).toBe("Vibration an")
    expect(hapticsBtn.hasAttribute("aria-pressed")).toBe(false)
  })
})
