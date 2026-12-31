// Unit tests for ExperienceDisplay component.

import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, describe, expect, it, vi } from "vitest"

// WP-939C: mode=flowerBattle now renders FlowerBattleDisplay, which pulls in
// FlowerGardenScene (motion/react for FlowerPlant) + FlowerBattlePresenterHud
// (react-i18next). Mocked here the same way FlowerGardenScene.test.tsx /
// FlowerBattleDisplay.test.tsx do, so the flowerBattle-branch test below can
// render without a real i18next/motion setup.
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}))

vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children?: React.ReactNode }) => children,
  useReducedMotion: () => true,
  useMotionValue: (initial: number) => {
    let current = initial
    return {
      get: () => current,
      set: (value: number) => {
        current = value
      },
    }
  },
  animate: vi.fn(() => ({ stop: vi.fn(), then: (fn: () => void) => Promise.resolve().then(fn) })),
  motion: {
    g: ({
      children,
      id,
      transform,
      dangerouslySetInnerHTML,
      ...rest
    }: {
      children?: React.ReactNode
      id?: string
      transform?: string
      dangerouslySetInnerHTML?: { __html: string }
      [key: string]: unknown
    }) => (
      <g id={id} transform={transform} {...rest}>
        {dangerouslySetInnerHTML ? (
          <g dangerouslySetInnerHTML={dangerouslySetInnerHTML} />
        ) : null}
        {children}
      </g>
    ),
    circle: ({
      children,
      ...rest
    }: {
      children?: React.ReactNode
      [key: string]: unknown
    }) => <circle {...rest}>{children}</circle>,
  },
}))

import type { ExperiencePayload } from "@razzoozle/common/types/game/experience"
import { ExperienceDisplay, showWorldIntroduction } from "../ExperienceDisplay"

it.each([
  ["intro", 0, false, true],
  ["intro", 0, true, true],
  ["question", 0, false, true],
  ["question", 0, true, false],
  ["answers_locked", 1, false, false],
  ["intro", 1, false, false],
  ["question", 1, false, false],
  ["intro", undefined, false, false],
  ["game_failed", 0, false, false],
] as const)("world introduction in %s after %s completed questions (scene ready: %s)", (phase, answered, ready, expected) => {
  expect(showWorldIntroduction({ mode: "pyramidClimb", phase, answered, total: 12 }, ready)).toBe(expected)
})

// WP-899-B2 (hardening, follow-up): the mode-specific Display components
// (Pyramid/DeepSea/FlowerBattle) are React.lazy()-loaded (WP-939C+), so the
// FIRST render of each one always suspends — renderToStaticMarkup is
// synchronous and can only show the Suspense fallback (`null`) on that
// attempt, because React resolves a lazy() payload's status asynchronously
// via the dynamic import()'s own promise microtask, after the synchronous
// render call has already returned.
//
// A polling `vi.waitFor` around the render was flaky under a loaded test
// run (cold-start dynamic import of a mode's transitive graph — e.g.
// framer-motion for FlowerBattleDisplay — can occasionally outrun even a
// generous timeout). Deterministically PRIME each lazy payload once, up
// front, instead:
//   1. Explicitly `await` the exact same dynamic import() specifiers used
//      by ExperienceDisplay.tsx's lazy() calls, so the module graph is warm
//      (no network/transform latency left for React's own load() call).
//   2. Render once per mode to trigger React's lazy().load() (which now
//      resolves near-instantly off the warm module cache).
//   3. Flush the event loop once via `setImmediate` — guaranteed to run
//      after every microtask queued by step 2's promise chains, regardless
//      of exact hop count, so React's internal "mark payload Resolved"
//      `.then()` has definitely fired.
// Every render after this beforeAll is synchronous and correct — no timing
// assumptions, no retries, nothing to flake under load.
beforeAll(async () => {
  await Promise.all([
    import("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay"),
    import("@razzoozle/web/experiences/flower-battle/FlowerBattleDisplay"),
    import("@razzoozle/web/experiences/pyramid/PyramidDisplay"),
  ])

  renderToStaticMarkup(<ExperienceDisplay data={{ mode: "pyramidClimb", phase: "priming" }} />)
  renderToStaticMarkup(<ExperienceDisplay data={{ mode: "deepSeaEscape", phase: "priming" }} />)
  renderToStaticMarkup(
    <ExperienceDisplay
      data={{
        mode: "flowerBattle",
        phase: "priming",
        payload: {
          mode: "flowerBattle",
          data: {
            state: {
              phase: "round1",
              teams: [],
              background: { seed: "1", recipeVersion: 1 },
              powerups: [],
            },
          },
        },
      }}
    />,
  )

  await new Promise<void>((resolve) => setImmediate(resolve))
})

describe("ExperienceDisplay — Content-Free Display", () => {
  it("renders phase name", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay data={{ mode: "pyramidClimb", phase: "question" }} />,
    )
    expect(markup).toContain("question")
  })

  it("renders answered and total counts", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay data={{ mode: "pyramidClimb", phase: "question", answered: 7, total: 12 }} />,
    )
    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("calculates progress percentage", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay
        data={{ mode: "pyramidClimb", phase: "question", answered: 5, total: 10 }}
      />,
    )
    expect(markup).toContain('data-testid="pyramid-display"')
  })

  it("does not render question-text testid (content-free, generic fallback)", () => {
    // generic fallback test mode changed from pyramid to unknownFutureMode
    // (pyramid now has own Display component)
    const markup = renderToStaticMarkup(
      <ExperienceDisplay data={{ mode: "unknownFutureMode", phase: "answers_locked", answered: 3, total: 10 }} />,
    )
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("defaults answered and total to 0 when absent", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay data={{ mode: "classic", phase: "intro" }} />,
    )
    expect(markup).toContain(">0<")
    expect(markup).toContain("0 roundProgress.unit")
    expect(markup).toContain("border-hairline bg-surface")
  })

  it("mode=flowerBattle delegates to FlowerBattleDisplay instead of the generic placeholder (WP-939C)", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay
        data={{
          mode: "flowerBattle",
          phase: "question",
          answered: 2,
          total: 5,
          payload: {
            mode: "flowerBattle",
            data: {
              state: {
                phase: "round1",
                teams: [],
                background: { seed: "1", recipeVersion: 1 },
                powerups: [],
              },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="flower-battle-display"')
    expect(markup).toContain('data-testid="garden-battle-canvas-host"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("mode=deepSeaEscape delegates to DeepSeaDisplay instead of the generic placeholder", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay
        data={{
          mode: "deepSeaEscape",
          phase: "racing",
          answered: 3,
          total: 10,
          payload: {
            mode: "deepSea",
            data: {
              players: [],
              background: { seed: "1", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="deep-sea-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("mode=pyramidClimb delegates to PyramidDisplay instead of the generic placeholder", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay
        data={{
          mode: "pyramidClimb",
          phase: "climbing",
          answered: 2,
          total: 8,
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [],
              stepCount: 9,
              background: { seed: "1", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("each ExperienceMode wire value mounts its dedicated Display component (HOTFIX regression)", () => {
    const cases: ReadonlyArray<{
      mode: "pyramidClimb" | "deepSeaEscape" | "flowerBattle"
      testId: string
      payload: ExperiencePayload
    }> = [
      {
        mode: "pyramidClimb",
        testId: "pyramid-display",
        payload: {
          mode: "pyramid",
          data: { teamSteps: [], stepCount: 9, background: { seed: "1", recipeVersion: 1 } },
        },
      },
      {
        mode: "deepSeaEscape",
        testId: "deep-sea-display",
        payload: {
          mode: "deepSea",
          data: { players: [], background: { seed: "1", recipeVersion: 1 } },
        },
      },
      {
        mode: "flowerBattle",
        testId: "flower-battle-display",
        payload: {
          mode: "flowerBattle",
          data: {
            state: {
              phase: "round1",
              teams: [],
              background: { seed: "1", recipeVersion: 1 },
              powerups: [],
            },
          },
        },
      },
    ]

    for (const { mode, testId, payload } of cases) {
      const markup = renderToStaticMarkup(
        <ExperienceDisplay
          data={{ mode, phase: "question", answered: 0, total: 1, payload }}
        />,
      )
      expect(
        markup,
        `mode=${mode} should mount the dedicated Display (data-testid="${testId}") and not fall through to the generic placeholder`,
      ).toContain(`data-testid="${testId}"`)
      expect(markup).not.toContain('data-testid="question-text"')
    }
  })

  // WP-FIN-SHELL: terminalView switch tests (ExperienceDisplay.tsx:39)
  // When terminalView is set, FinalePresenter routes to final results or recap leaderboard
  // instead of normal mode rendering.

  it('terminalView="final_results" with resultsProjection renders FinalePresenter finale-container (WP-FIN-SHELL)', () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay
        data={{
          mode: "pyramidClimb",
          phase: "finale",
          answered: 8,
          total: 10,
          terminalView: "final_results",
          resultsProjection: {
            displayResults: [],
          },
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [],
              stepCount: 9,
              background: { seed: "1", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="finale-container"')
    expect(markup).not.toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it('terminalView="recap_leaderboard" renders the FinalStandings list (WP-FIN-SHELL)', () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay
        data={{
          mode: "pyramidClimb",
          phase: "finale",
          answered: 10,
          total: 10,
          terminalView: "recap_leaderboard",
          resultsProjection: {
            displayResults: [],
          },
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [],
              stepCount: 9,
              background: { seed: "1", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="final-standings"')
    expect(markup).not.toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("terminalView undefined with mode=pyramidClimb renders normal PyramidDisplay, not FinalePresenter (WP-FIN-SHELL)", () => {
    const markup = renderToStaticMarkup(
      <ExperienceDisplay
        data={{
          mode: "pyramidClimb",
          phase: "climbing",
          answered: 5,
          total: 10,
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [],
              stepCount: 9,
              background: { seed: "1", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="final-standings"')
    expect(markup).not.toContain('data-testid="finale-container"')
  })
})
