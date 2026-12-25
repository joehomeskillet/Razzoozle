// What Chrome 100 and iOS 16.0 paint: both lack color-mix(), so a translucent
// utility such as bg-field-ink/5 falls back to the solid colour.
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import SoloLeaderboard from "@razzoozle/web/features/game/components/SoloLeaderboard"
import { DropPinReveal } from "@razzoozle/web/features/game/components/stage/DropPinReveal"
import PlayerFinished from "@razzoozle/web/features/game/components/states/PlayerFinished"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { compile } from "tailwindcss"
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

const require = createRequire(import.meta.url)
const INDEX_CSS = fileURLToPath(new URL("index.css", import.meta.url))

/** Colours the product stylesheet gives an element at rest without color-mix(). */
async function paint(className: string) {
  const compiler = await compile(await readFile(INDEX_CSS, "utf8"), {
    base: dirname(INDEX_CSS),
    loadStylesheet: async (id, base) => {
      const path = id === "tailwindcss"
        ? require.resolve("tailwindcss/index.css")
        : createRequire(`${base}/`).resolve(id)
      return { path, base: dirname(path), content: await readFile(path, "utf8") }
    },
    loadModule: async (id, base) => {
      const path = createRequire(`${base}/`).resolve(id)
      return { path, base: dirname(path), module: (await import(path)).default }
    },
  })
  const names = className.split(/\s+/)
  const css = compiler.build(names)
  const colors: Record<string, string> = {}
  for (const name of names) {
    // The rule of a plain utility up to its first nested block. The color-mix()
    // variant sits in an @supports block of its own.
    const selector = `.${name.replace(/[^\w-]/g, "\\$&")} {`
    const start = css.indexOf(`  ${selector}`)
    if (start < 0) continue
    const body = css.slice(start + selector.length + 2).split(/[{}]/)[0]
    for (const [, property, value] of body.matchAll(/^\s*(color|background-color): ([^;]+);/gm)) {
      colors[property] = value
    }
  }
  return colors
}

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
  const zone = classOf(
    <DropPinReveal imageUrl="/map.png" hotspotSpace="image" hotspots={[{ x: 0, y: 0, w: 0.5, h: 0.5 }]} />,
    /<div[^>]*data-testid="drop-pin-reveal-zone-0"[^>]*>/,
  )
  const { "background-color": background } = await paint(zone)
  expect(background).toBeTruthy()
  expect(background).not.toBe("var(--color-state-correct)")
})

it("labels the new-game link with the contrast colour of the themed primary", async () => {
  const link = classOf(<PlayerFinished data={finished} />, /<a[^>]*data-testid="player-finished-new-game"[^>]*>/)
  expect(await paint(link)).toMatchObject({
    "background-color": "var(--color-primary)",
    color: "var(--primary-contrast-text)",
  })
})
