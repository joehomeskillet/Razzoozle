import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import type { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import ConfigAchievements from "./ConfigAchievements"

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>()
  return {
    ...actual,
    useReducedMotion: () => true,
    AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  }
})

vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn(), success: vi.fn() },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: vi.fn(),
  useSocket: () => ({ socket: { emit: vi.fn(), connected: true } }),
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ achievements: [] }),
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
