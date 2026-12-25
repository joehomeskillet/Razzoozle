// What Chrome 100 and iOS 16.0 paint: both lack color-mix(), so a translucent
// utility such as a field-ink background at 5% opacity falls back to the solid colour.
import { paint } from "@razzoozle/web/__tests__/legacyPaint"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import SoloLeaderboard from "@razzoozle/web/features/game/components/SoloLeaderboard"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import { contrastRatio } from "@razzoozle/web/features/manager/components/console/contrast"
import { DropPinReveal } from "@razzoozle/web/features/game/components/stage/DropPinReveal"
import PlayerFinished from "@razzoozle/web/features/game/components/states/PlayerFinished"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}))
vi.mock("@razzoozle/web/features/game/components/answers/imageContain", async (original) => ({
  ...(await original<object>()),
  useObjectContainBox: () => ({
    content: { x: 0, y: 0, width: 160, height: 90 },
    frame: { width: 160, height: 90 },
    ready: true,
    measure: () => {},
  }),
}))

afterEach(() => vi.unstubAllGlobals())

const classOf = (node: ReactNode, element: RegExp) => {
  const tag = element.exec(renderToStaticMarkup(node))?.[0] ?? ""
  return /class="([^"]*)"/.exec(tag)?.[1].replaceAll("&gt;", ">").replaceAll("&amp;", "&") ?? ""
}

const finished = {
  subject: "Quiz",
  rank: 5,
  top: [],
  recap: {
    myRecap: {
      accuracyPct: 50, achievements: [], correct: 1, fastestMs: 900, peakStreak: 1, rank: 5, wrong: 1,
    },
  },
} as unknown as CommonStatusDataMap["FINISHED"]

it("keeps the solo score readable", async () => {
  const score = classOf(
    <SoloLeaderboard
      leaderboard={[{ playerName: "Ada", score: 980, answeredAt: "2026-12-25" }] as never}
      playerName="Ada"
      totalPoints={980}
    />,
    /<span[^>]*>980</,
  )
  const { color, "background-color": background } = await paint(score)
  expect(color).toBe("var(--color-field-ink)")
  expect(background).toBeTruthy()
  expect(background).not.toBe(color)
})

it("keeps the names of earlier trophies readable", async () => {
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ first_correct: 1 }), setItem: () => {} })
  const tile = classOf(<PlayerFinished data={finished} />, /<div title="game:achievements.first_correct.name"[^>]*>/)
  const { "background-color": background } = await paint(tile)
  expect(background).toBeTruthy()
  // The name on it is ink.
  expect(background).not.toBe("var(--color-field-ink)")
})

it("does not cover the picture under a revealed drop-pin zone", async () => {
  const map = <DropPinReveal imageUrl="/map.png" hotspotSpace="image" hotspots={[{ x: 0, y: 0, w: 0.5, h: 0.5 }]} />
  const zone = await paint(classOf(map, /<div[^>]*data-testid="drop-pin-reveal-zone-0"[^>]*>/))
  const fill = await paint(classOf(map, /<span[^>]*>/))
  expect(zone["background-color"]).toBeUndefined()
  expect(zone["border-color"]).toBe("var(--color-state-correct)")
  expect(fill["background-color"]).toBe(zone["border-color"])
  const alpha = parseFloat(fill.opacity) / (fill.opacity.endsWith("%") ? 100 : 1)
  expect(alpha).toBeGreaterThan(0)
  expect(alpha).toBeLessThan(1)
})

it("labels the new-game link with the contrast colour of the themed primary", async () => {
  const link = classOf(<PlayerFinished data={finished} />, /<a[^>]*data-testid="player-finished-new-game"[^>]*>/)
  expect(await paint(link)).toMatchObject({
    "background-color": "var(--color-primary)",
    color: "var(--primary-contrast-text)",
  })
})

it("shows the count of the active filter", async () => {
  const count = classOf(<FilterPill active count={7} onClick={() => {}}>Alle</FilterPill>, /<span[^>]*>7</)
  expect((await paint(count)).color).toBe("var(--ink)")
  const { color, "background-color": background } = await paint(count, true)
  expect(contrastRatio(color, background)).toBeGreaterThanOrEqual(4.5)
})
