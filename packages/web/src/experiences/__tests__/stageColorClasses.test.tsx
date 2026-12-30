/**
 * A Tailwind class whose token is not registered in index.css produces no CSS,
 * and a class that reads an undefined variable has no effect. Both fail
 * silently: the surface is transparent, the text inherits. These tests render
 * the real components and look their classes up in the CSS of a production
 * build, source scan included.
 */
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { build } from "vite"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { TEAMS } from "@razzoozle/common/constants"
import { renderSkeletonDemo } from "@razzoozle/common/skeleton-demo"
import CricleCheck from "@razzoozle/web/features/game/components/icons/CricleCheck"
import CricleXmark from "@razzoozle/web/features/game/components/icons/CricleXmark"
import { teamColor } from "@razzoozle/web/features/game/utils/teams"
import { DeepSeaFinalResults } from "@razzoozle/web/features/game/components/display/DeepSeaFinalResults"
import { DeepSeaPlayerStatus } from "@razzoozle/web/features/game/components/player/DeepSeaPlayerStatus"
import Podium from "@razzoozle/web/features/game/components/states/Podium"
import { applyTheme } from "@razzoozle/web/features/theme/apply"
import { getTokenCanvasRgba } from "@razzoozle/web/features/theme/hyperShaderTokenSync"

import { cssColorToPixiNumber } from "../_core/color/resolveThemeColor"
import { pixiContrastRatio } from "../_core/color/contrast"
import { FLOWER_BATTLE_TOKEN_MAP } from "../_core/svg-bake/configs"
import { bakeSvgForPixi } from "../_core/svg-bake/svg-bake"
import { DeepSeaPresenterHud } from "../deep-sea/DeepSeaPresenterHud"
import { PyramidPlayerStatus } from "../pyramid/PyramidPlayerStatus"
import { PyramidPresenterHud } from "../pyramid/PyramidPresenterHud"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("motion/react", async (original) => ({
  ...(await original<object>()),
  useReducedMotion: () => false,
}))
vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

// The static renderer only sees the initial state of the real store.
const appliedTheme = vi.hoisted(() => ({ current: null as unknown }))
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: (select: (_state: { theme: unknown }) => unknown) =>
    select({ theme: appliedTheme.current }),
}))

/** The part of PostCSS (a dependency of Vite) this test reads. */
interface CssParent {
  type: string
  selector?: string
  parent?: CssParent
}
interface CssDeclaration {
  prop: string
  value: string
  parent: CssParent
}
interface Postcss {
  parse(css: string): {
    walkDecls(visit: (declaration: CssDeclaration) => void): void
  }
}

/** Declarations per class, in cascade order. */
const classRules = new Map<
  string,
  { order: number; prop: string; value: string }[]
>()
const rootTokens = new Map<string, string>()

async function buildStylesheet(): Promise<string> {
  const root = fileURLToPath(new URL("../../../", import.meta.url))
  const result = await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [tailwindcss()],
    build: {
      write: false,
      rollupOptions: { input: `${root}src/index.css` },
    },
  })
  if (!("output" in result)) throw new Error("expected a single build output")
  const sheet = result.output.find((file) => file.fileName.endsWith(".css"))
  if (sheet?.type !== "asset") throw new Error("the build emitted no CSS")
  return String(sheet.source)
}

beforeAll(async () => {
  const fromVite = createRequire(
    createRequire(import.meta.url).resolve("vite"),
  )
  const postcss = fromVite("postcss") as Postcss
  let order = 0
  postcss.parse(await buildStylesheet()).walkDecls(({ prop, value, parent }) => {
    order += 1
    for (const selector of parent.selector?.split(/(?<!\\),/) ?? []) {
      if (selector === ":root" && prop.startsWith("--")) {
        rootTokens.set(prop, value)
      }
      // ":where(.space-y-2 > …)" styles children but is still that class's rule.
      const name = /^(?::where\()?\.((?:\\.|[\w-])+)/.exec(selector)?.[1]
      if (!name) continue
      const key = name.replace(/\\(.)/g, "$1")
      const rules = classRules.get(key) ?? []
      rules.push({ order, prop, value })
      classRules.set(key, rules)
    }
  })
})

/** The markup with class names as written: React escapes their quotes. */
const markupOf = (element: ReactElement) =>
  renderToStaticMarkup(element).replaceAll("&#x27;", "'")

/** Classes without a rule, or whose rule reads a variable nobody defines. */
function ineffectiveClasses(element: ReactElement): string[] {
  const classes = new Set(
    [...markupOf(element).matchAll(/class="([^"]*)"/g)].flatMap(
      (match) => match[1]!.split(/\s+/),
    ),
  )
  return [...classes].filter((name) => {
    // lucide-react adds its own marker classes to every icon.
    if (!name || name.startsWith("lucide")) return false
    const rules = classRules.get(name)
    if (!rules) return true
    // Tailwind registers --tw-* itself; var(--x, …) brings its own fallback.
    return rules.some(({ value }) =>
      [...value.matchAll(/var\((--(?!tw-)[\w-]+)\)/g)].some(
        (match) => !rootTokens.has(match[1]!),
      ),
    )
  })
}

/** The color an element with these classes gets, as 0xrrggbb. */
function effectiveColor(
  classNames: string,
  prop: string,
  overrides: Record<string, string> = {},
): number {
  // Every cream game shell sets the ink (design.md §3).
  const tokens = new Map([
    ...rootTokens,
    ["--game-fg", rootTokens.get("--color-field-ink")!] as const,
    ...Object.entries(overrides),
  ])
  const value =
    classNames
      .split(/\s+/)
      .flatMap((name) => classRules.get(name) ?? [])
      .filter((rule) => rule.prop === prop)
      .sort((a, b) => a.order - b.order)
      .at(-1)?.value ?? "unset"
  const resolved = resolveCssValue(value, tokens)
  const color = resolved === "white" ? 0xffffff : resolved === "black" ? 0 : cssColorToPixiNumber(resolved)
  if (color === null) throw new Error(`${prop} of "${classNames}" is ${resolved}`)
  return color
}

function resolveCssValue(value: string, tokens: Map<string, string>): string {
  let resolved = value
  for (
    let match = /^var\((--[\w-]+)\)$/.exec(resolved);
    match;
    match = /^var\((--[\w-]+)\)$/.exec(resolved)
  ) {
    resolved = tokens.get(match[1]!) ?? "undefined token"
  }
  return resolved
}

const pyramidHud = (
  <PyramidPresenterHud
    teams={[
      {
        teamId: "t-1",
        name: "Jaguar",
        rank: 1,
        score: 10,
        step: 4,
        delta: 1,
        answeredCount: 5,
        memberCount: 3,
        lastRatio: 1,
      },
    ]}
    stepCount={9}
    isFinalStretch
  />
)
const fish = {
  playerId: "p-1",
  name: "Finn",
  avatar: "fish-01",
  rank: 3,
  score: 150,
  streak: 2,
  answered: true,
  progress: 0.65,
}
const deepSeaStatus = <DeepSeaPlayerStatus playerState={fish} />
const deepSeaHud = <DeepSeaPresenterHud players={[fish]} isFinalStretch />
const deepSeaFinale = (
  <DeepSeaFinalResults
    heading="Finale"
    projection={{ displayResults: [{ username: "Finn", points: 150, rank: 1 }] }}
  />
)
const pyramidStatus = (delta: number) => (
  <PyramidPlayerStatus
    teamState={{
      teamId: "red",
      name: "Jaguar",
      rank: 1,
      score: 10,
      step: 4,
      delta,
      answeredCount: 2,
      memberCount: 3,
    }}
  />
)

/** Classes of the element with this test id. */
function classesOf(element: ReactElement, testId: string): string {
  const html = markupOf(element)
  const match = new RegExp(`data-testid="${testId}"[^>]*class="([^"]*)"`).exec(
    html,
  )
  if (!match) throw new Error(`${testId} is not rendered with classes`)
  return match[1]!
}

describe("stage color classes in the built CSS", () => {
  it.each([
    ["correct", <CricleCheck />],
    ["wrong", <CricleXmark />],
  ] as const)("uses contrasting theme ink in the %s result icon", (state, icon) => {
    const html = markupOf(icon)
    expect(html).toContain('fill="currentColor"')
    expect(html).toContain(`color="var(--state-${state}-text)"`)
    const fill = cssColorToPixiNumber(rootTokens.get(`--state-${state}`)!)!
    const ink = cssColorToPixiNumber(rootTokens.get(`--state-${state}-text`)!)!
    expect(pixiContrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5)
  })

  it("uses the Tagwerk defaults in the offline shader and console demo", () => {
    expect(getTokenCanvasRgba("--color-primary")).toBe("rgba(12, 49, 73, 1)")
    const demo = renderSkeletonDemo(DEFAULT_THEME).find(({ path }) => path === "demo/admin.html")!
    expect(demo.content).toContain(`--brand: ${DEFAULT_THEME.colorPrimary}`)
    expect(demo.content).toContain(`background:${DEFAULT_THEME.accentColor}`)
  })

  it("bakes Flower Battle's primary using the stage token value", () => {
    const baked = bakeSvgForPixi(
      '<svg><rect fill="var(--flower-battle-primary)"/></svg>',
      { fill: "white", ink: "black" },
      FLOWER_BATTLE_TOKEN_MAP,
    )
    expect(baked.toLowerCase()).toContain(`fill="${rootTokens.get("--flower-battle-primary")!.toLowerCase()}"`)
  })

  it("reports a class without a rule", () => {
    expect(
      ineffectiveClasses(<i className="bg-s4-missing-test-token text-accent flex" />),
    ).toEqual(["bg-s4-missing-test-token"])
  })

  it("reports a class whose token is undefined", () => {
    const surface = rootTokens.get("--surface")!
    rootTokens.delete("--surface")
    try {
      expect(ineffectiveClasses(pyramidHud)).toEqual(["bg-surface"])
    } finally {
      rootTokens.set("--surface", surface)
    }
  })

  it.each([
    ["Pyramid rank row", pyramidHud],
    ["Pyramid player status after a gain", pyramidStatus(1)],
    ["Pyramid player status after a loss", pyramidStatus(-1)],
    ["Deep-Sea rank row", deepSeaHud],
    ["Deep-Sea player status", deepSeaStatus],
    ["Deep-Sea final ranking", deepSeaFinale],
  ])("%s uses only effective classes", (_name, element) => {
    expect(ineffectiveClasses(element)).toEqual([])
  })

  it.each([
    ["Pyramid team pill", pyramidHud, "pyramid-team-card-t-1"],
    ["Pyramid gain pill", pyramidStatus(1), "pyramid-player-status-delta-pill"],
    ["Pyramid loss pill", pyramidStatus(-1), "pyramid-player-status-delta-pill"],
    ["Deep-Sea rank pill", deepSeaStatus, "deep-sea-player-status-rank-pill"],
    ["Deep-Sea score pill", deepSeaStatus, "deep-sea-player-status-score-pill"],
    [
      "Deep-Sea streak pill",
      deepSeaStatus,
      "deep-sea-player-status-streak-pill",
    ],
  ])("%s has a surface its text is readable on", (_name, element, testId) => {
    const classes = classesOf(element, testId)
    expect(
      pixiContrastRatio(
        effectiveColor(classes, "color"),
        effectiveColor(classes, "background-color"),
      ),
    ).toBeGreaterThanOrEqual(4.5)
  })

  it("shows the Pyramid final-stretch icon on a white pill without a cream shell", () => {
    const icon = /data-testid="pyramid-team-final-stretch-t-1"[^>]*><svg[^>]*class="([^"]*)"/.exec(
      markupOf(pyramidHud),
    )![1]!
    const pill = classesOf(pyramidHud, "pyramid-team-card-t-1")
    const whiteAccent = { "--color-accent": "#ffffff", "--game-fg": "#ffffff" }
    expect(
      pixiContrastRatio(
        effectiveColor(icon, "color", whiteAccent),
        effectiveColor(pill, "background-color", whiteAccent),
      ),
    ).toBeGreaterThanOrEqual(3)
  })

  it("shows the Deep-Sea final-stretch icon and text on their pill with any theme", () => {
    const icon = /data-testid="deep-sea-fish-final-stretch-p-1"[^>]*><svg[^>]*class="([^"]*)"/.exec(
      markupOf(deepSeaHud),
    )![1]!
    const pill = classesOf(deepSeaHud, "deep-sea-fish-card-p-1")
    // Themes that match the pill's own surface or ink are the worst case.
    for (const token of ["--surface", "--color-field-ink"]) {
      const color = rootTokens.get(token)!
      const theme = {
        "--color-primary": color,
        "--color-secondary": color,
        "--color-text": color,
        "--color-accent": color,
      }
      // Throws for a translucent pill: its color would depend on the scene.
      const surface = effectiveColor(pill, "background-color", theme)
      expect(
        pixiContrastRatio(effectiveColor(icon, "color", theme), surface),
      ).toBeGreaterThanOrEqual(3)
      expect(
        pixiContrastRatio(effectiveColor(pill, "color", theme), surface),
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("outlines the empty Deep-Sea track against the ground of the scene", () => {
    const empty = <DeepSeaPlayerStatus playerState={{ ...fish, progress: 0 }} />
    const track = classesOf(empty, "deep-sea-player-status-progress-bar")
    const border = effectiveColor(track, "border-color")
    const ground = effectiveColor("bg-scene-bg", "background-color")

    expect(pixiContrastRatio(border, ground)).toBeGreaterThanOrEqual(3)
    expect(
      pixiContrastRatio(border, effectiveColor(track, "background-color")),
    ).toBeGreaterThanOrEqual(3)
  })

  it("shows the Deep-Sea progress with any themed accent", () => {
    const track = classesOf(deepSeaStatus, "deep-sea-player-status-progress-bar")
    const fill = /role="progressbar"[^>]*><div class="([^"]*)"/.exec(
      markupOf(deepSeaStatus),
    )![1]!
    const whiteAccent = { "--color-accent": "#ffffff" }
    expect(
      pixiContrastRatio(
        effectiveColor(fill, "background-color", whiteAccent),
        effectiveColor(track, "background-color", whiteAccent),
      ),
    ).toBeGreaterThanOrEqual(3)
  })
})

/**
 * The app applies this accent; `stylesheet` is what the theme.css of a skeleton
 * sets on :root. Returns the winning variables on <html>.
 */
function applyAccent(
  accentColor: string,
  stylesheet: Record<string, string> = {},
  teamColors = DEFAULT_THEME.teamColors,
): Record<string, string> {
  const inline: Record<string, string> = {}
  vi.stubGlobal("document", {
    documentElement: {
      dataset: {},
      style: {
        setProperty: (name: string, value: string) => {
          inline[name] = value
        },
      },
    },
    getElementById: () => null,
  })
  const theme = { ...DEFAULT_THEME, accentColor, teamColors }
  appliedTheme.current = theme
  applyTheme(theme)
  const tokens = { ...stylesheet, ...inline }
  const computed = new Map([...rootTokens, ...Object.entries(tokens)])
  vi.stubGlobal("getComputedStyle", () => ({
    getPropertyValue: (name: string) =>
      resolveCssValue(computed.get(name) ?? "", computed),
  }))
  return tokens
}

it("Teamabzeichen bleiben auf hellen und dunklen Teamfarben lesbar", () => {
  try {
    for (const teamColors of [DEFAULT_THEME.teamColors, { red: "#ffe4e4", blue: "#e4f4ff", green: "#003621", yellow: "#4f3800" }]) {
      const tokens = applyAccent(DEFAULT_THEME.accentColor, {}, teamColors)
      for (const team of TEAMS) {
        const { bar, badgeText } = teamColor(team)
        const surface = effectiveColor(bar, "background-color", tokens)
        const ink = effectiveColor(badgeText, "color", tokens)
        expect(pixiContrastRatio(ink, surface), team).toBeGreaterThanOrEqual(4.5)
      }
    }
  } finally {
    vi.unstubAllGlobals()
    appliedTheme.current = DEFAULT_THEME
  }
})

describe("podium points on the accent block", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    appliedTheme.current = DEFAULT_THEME
  })

  /** Text and block color of every points label and number on the podium. */
  const pointsColors = (scores: number[], theme: Record<string, string>) => {
    const html = markupOf(
      <Podium
        data={{
          subject: "Quiz",
          top: scores.map((points) => ({
            id: `p-${points}`,
            clientId: `p-${points}`,
            connected: true,
            username: `P${points}`,
            points,
            streak: 0,
          })),
        }}
      />,
    )
    const blocks = html
      .split(/(?=<div class="[^"]*bg-brand-accent[^"]*")/)
      .slice(1)
    expect(blocks).toHaveLength(scores.length)

    return blocks.flatMap((block) => {
      const surface = /class="([^"]*)"/.exec(block)![1]!
      const texts = [
        ...block.matchAll(
          /<p class="([^"]*)">(?:game:podium\.points|\d{4})<\/p>/g,
        ),
      ]
      expect(texts).toHaveLength(2)
      return texts.map(([, text]) => {
        expect(text).not.toMatch(/(^|\s)opacity-/)
        return {
          // Text without its own color inherits the one of the block.
          text: effectiveColor(`${surface} ${text}`, "color", theme),
          block: effectiveColor(surface, "background-color", theme),
        }
      })
    })
  }

  it.each(
    [
      ["default", DEFAULT_THEME.accentColor],
      ["white", "#ffffff"],
      ["ink", "#0F2639"],
      ["night blue", DEFAULT_THEME.colorPrimary],
      // Neither ink nor white reaches 4.5:1 here.
      ["indigo", "#6366f1"],
    ].flatMap(([accent, color]) => [
      [accent!, "three winners", color!, [2103, 1850, 1732]] as const,
      [accent!, "a single winner", color!, [2103]] as const,
    ]),
  )("are readable on the %s accent for %s", (_accent, _name, color, scores) => {
    const theme = applyAccent(color)
    for (const { text, block } of pointsColors([...scores], theme)) {
      expect(pixiContrastRatio(text, block)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("keep the readable contrast color of a theme.css on a dark accent", () => {
    const cream = rootTokens.get("--color-field-cream")!
    const theme = applyAccent("#0F2639", { "--accent-contrast-text": cream })
    // Not only here: the variable stays what the stylesheet says everywhere.
    expect(theme["--accent-contrast-text"]).toBe(cream)
    for (const { text } of pointsColors([2103, 1850, 1732], theme)) {
      expect(text).toBe(effectiveColor("bg-field-cream", "background-color"))
    }
  })

  it("checks an RGB contrast token against the actual accent from the stylesheet", () => {
    const theme = applyAccent("#0F2639", {
      "--accent-contrast-text": "rgb(15 38 57)",
    })
    for (const scores of [[2103], [2103, 1850, 1732]]) {
      for (const { text, block } of pointsColors(scores, theme)) {
        expect(pixiContrastRatio(text, block)).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

describe("stage numerals", () => {
  const declared = (classNames: string, prop: string) =>
    classNames
      .split(/\s+/)
      .flatMap((name) => classRules.get(name) ?? [])
      .filter((rule) => rule.prop === prop)
      .map((rule) => rule.value)

  it("Pyramid rank row uses Rubik with tabular numerals", () => {
    const pill = classesOf(pyramidHud, "pyramid-team-card-t-1")

    expect(declared(pill, "font-family")).toEqual(["var(--font-display)"])
    expect(rootTokens.get("--font-display")).toContain("Rubik Variable")
    expect(declared(pill, "--tw-numeric-spacing")).toEqual(["tabular-nums"])
  })

  it("Pyramid rank row draws a slash onto every zero", () => {
    // lastRatio 1 renders "100%".
    const zeros = [
      ...markupOf(pyramidHud).matchAll(
        /<span data-slashed-zero="true" class="([^"]*)">0<span aria-hidden="true" class="([^"]*)">⁄<\/span><\/span>/g,
      ),
    ]

    expect(zeros).toHaveLength(2)
    for (const [, zero, slash] of zeros) {
      expect(declared(zero!, "position")).toEqual(["relative"])
      expect(declared(slash!, "position")).toEqual(["absolute"])
    }
  })
})
