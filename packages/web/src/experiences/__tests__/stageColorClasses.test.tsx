/**
 * A Tailwind class whose token is not registered in index.css produces no CSS
 * and fails silently: the surface is transparent, the text inherits. These
 * tests render the real components and compile their classes with the real
 * index.css, so an unmapped class shows up by name.
 */
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { compile } from "tailwindcss"
import { describe, expect, it, vi } from "vitest"

import { DeepSeaPlayerStatus } from "@razzoozle/web/features/game/components/player/DeepSeaPlayerStatus"

import { PyramidPresenterHud } from "../pyramid/PyramidPresenterHud"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("motion/react", () => ({ useReducedMotion: () => false }))

async function classesWithoutCss(element: ReactElement): Promise<string[]> {
  const require = createRequire(import.meta.url)
  const indexCss = fileURLToPath(new URL("../../index.css", import.meta.url))
  const compiler = await compile(readFileSync(indexCss, "utf8"), {
    loadStylesheet: async (id, base) => {
      const path = require.resolve(`${id}/index.css`)
      return { path, base, content: readFileSync(path, "utf8") }
    },
    loadModule: async (id, base) => ({
      path: id,
      base,
      module: (await import(/* @vite-ignore */ id)).default,
    }),
  })

  const html = renderToStaticMarkup(element)
  const classes = new Set(
    [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) =>
      match[1]!.split(/\s+/),
    ),
  )
  // `build` accumulates: a class without a rule leaves the output unchanged.
  let css = compiler.build([])
  return [...classes].filter((name) => {
    // lucide-react adds its own marker classes to every icon.
    if (!name || name.startsWith("lucide")) return false
    const next = compiler.build([name])
    const missing = next === css
    css = next
    return missing
  })
}

describe("stage color classes", () => {
  it("reports a class whose token is not registered", async () => {
    expect(
      await classesWithoutCss(<i className="bg-surface text-accent flex" />),
    ).toEqual(["bg-surface"])
  })

  it("Pyramid rank row uses only mapped classes", async () => {
    const team = {
      teamId: "t-1",
      name: "Jaguar",
      rank: 1,
      score: 10,
      step: 4,
      delta: 1,
      answeredCount: 5,
      memberCount: 3,
      lastRatio: 1,
    }
    expect(
      await classesWithoutCss(
        <PyramidPresenterHud teams={[team]} stepCount={9} isFinalStretch />,
      ),
    ).toEqual([])
  })

  it("Deep-Sea player status uses only mapped classes", async () => {
    expect(
      await classesWithoutCss(
        <DeepSeaPlayerStatus
          playerState={{
            playerId: "p-1",
            name: "Finn",
            avatar: "fish-01",
            rank: 3,
            score: 150,
            streak: 2,
            answered: true,
            progress: 0.65,
          }}
        />,
      ),
    ).toEqual([])
  })
})
