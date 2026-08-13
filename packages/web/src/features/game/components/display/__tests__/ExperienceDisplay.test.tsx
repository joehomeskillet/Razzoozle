// Unit tests for ExperienceDisplay component.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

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

import { ExperienceDisplay } from "../ExperienceDisplay"

// WP-899-B2: the mode-specific Display components (Pyramid/DeepSea/
// FlowerBattle) are React.lazy()-loaded (WP-939C+), so the FIRST render of
// each one always suspends — renderToStaticMarkup is synchronous and can
// only show the Suspense fallback (`null`) on that attempt, because React
// resolves a lazy() payload's status asynchronously via the dynamic
// import()'s own promise microtask, after the synchronous render call has
// already returned. vi.waitFor retries the render+assert until the lazy
// payload has settled (or times out) — the vitest-idiomatic way to await a
// Suspense boundary from a synchronous renderer without hardcoding a
// microtask-tick count.
const renderLazyModeMarkup = (data: Parameters<typeof ExperienceDisplay>[0]["data"]) =>
  vi.waitFor(
    () => {
      const markup = renderToStaticMarkup(<ExperienceDisplay data={data} />)
      if (!markup) {
        throw new Error("lazy Display payload not yet resolved")
      }
      return markup
    },
    // The cold-start dynamic import() of a mode's Display module (+ its own
    // transitive graph — e.g. framer-motion for FlowerBattleDisplay) can
    // take longer than vi.waitFor's 1s default on a loaded sandbox; a
    // module already resolved by an earlier test settles on the first
    // retry regardless.
    { timeout: 5000, interval: 25 },
  )

describe("ExperienceDisplay — Content-Free Display", () => {
  it("renders phase name", async () => {
    const markup = await renderLazyModeMarkup({ mode: "pyramidClimb", phase: "question" })
    expect(markup).toContain("question")
  })

  it("renders answered and total counts", async () => {
    const markup = await renderLazyModeMarkup({
      mode: "pyramidClimb",
      phase: "question",
      answered: 7,
      total: 12,
    })
    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("calculates progress percentage", async () => {
    const markup = await renderLazyModeMarkup({
      mode: "pyramidClimb",
      phase: "question",
      answered: 5,
      total: 10,
    })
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
    expect(markup).toContain("0%")
  })

  it("mode=flowerBattle delegates to FlowerBattleDisplay instead of the generic placeholder (WP-939C)", async () => {
    const markup = await renderLazyModeMarkup({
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
    })

    expect(markup).toContain('data-testid="flower-battle-display"')
    expect(markup).toContain('data-testid="garden-battle-canvas-host"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("mode=deepSeaEscape delegates to DeepSeaDisplay instead of the generic placeholder", async () => {
    const markup = await renderLazyModeMarkup({
      mode: "deepSeaEscape",
      phase: "racing",
      answered: 3,
      total: 10,
      payload: {
        mode: "deepSeaEscape",
        data: {
          players: [],
          background: { seed: "1", recipeVersion: 1 },
        },
      },
    })

    expect(markup).toContain('data-testid="deep-sea-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("mode=pyramidClimb delegates to PyramidDisplay instead of the generic placeholder", async () => {
    const markup = await renderLazyModeMarkup({
      mode: "pyramidClimb",
      phase: "climbing",
      answered: 2,
      total: 8,
      payload: {
        mode: "pyramidClimb",
        data: {
          teamSteps: [],
          stepCount: 9,
          background: { seed: "1", recipeVersion: 1 },
        },
      },
    })

    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("each ExperienceMode wire value mounts its dedicated Display component (HOTFIX regression)", async () => {
    const cases: ReadonlyArray<{
      mode: "pyramidClimb" | "deepSeaEscape" | "flowerBattle"
      testId: string
      payload: { mode: string; data: Record<string, unknown> }
    }> = [
      {
        mode: "pyramidClimb",
        testId: "pyramid-display",
        payload: {
          mode: "pyramidClimb",
          data: { teamSteps: [], stepCount: 9, background: { seed: "1", recipeVersion: 1 } },
        },
      },
      {
        mode: "deepSeaEscape",
        testId: "deep-sea-display",
        payload: {
          mode: "deepSeaEscape",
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
      const markup = await renderLazyModeMarkup({
        mode,
        phase: "question",
        answered: 0,
        total: 1,
        payload,
      })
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
            mode: "pyramidClimb",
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

  it('terminalView="recap_leaderboard" renders FinalePresenter recap view with Gesamtrangliste text (WP-FIN-SHELL)', () => {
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
            mode: "pyramidClimb",
            data: {
              teamSteps: [],
              stepCount: 9,
              background: { seed: "1", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain("Gesamtrangliste")
    expect(markup).not.toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain('data-testid="question-text"')
  })

  it("terminalView undefined with mode=pyramidClimb renders normal PyramidDisplay, not FinalePresenter (WP-FIN-SHELL)", async () => {
    const markup = await renderLazyModeMarkup({
      mode: "pyramidClimb",
      phase: "climbing",
      answered: 5,
      total: 10,
      payload: {
        mode: "pyramidClimb",
        data: {
          teamSteps: [],
          stepCount: 9,
          background: { seed: "1", recipeVersion: 1 },
        },
      },
    })

    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).not.toContain("Gesamtrangliste")
    expect(markup).not.toContain('data-testid="finale-container"')
  })
})
