// Unit tests for PyramidDisplay component.
// pyr-p3-e: mount sanity suite — validates that PyramidDisplay correctly
// wires the ExperienceCanvasHost with attachPyramidPixiApplication.
// The real Pixi/mount behavior is tested in attachPyramidPixiApplication.test.ts.

import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

// Mock the attach function to prevent Pixi initialization
vi.mock("../attachPyramidPixiApplication", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../attachPyramidPixiApplication")>()
  return {
    ...actual,
    attachPyramidPixiApplication: vi.fn(),
  }
})

import { GameAudienceContext } from "../../../features/game/audience"
import deHud from "../../../locales/de/experience_hud.json"
import deGame from "../../../locales/de/game.json"
import { PyramidDisplay } from "../PyramidDisplay"

describe("PyramidDisplay — Content-Free Display (static fallback, SSR)", () => {
  it("counts the questions on the paired screen only", () => {
    const render = (audience: "display" | "presenter") => renderToStaticMarkup(
      <GameAudienceContext.Provider value={audience}>
        <PyramidDisplay quality="static" data={{
          mode: "pyramidClimb", phase: "question", answered: 2, total: 8,
          payload: { mode: "pyramid", data: { background: { seed: "1", recipeVersion: 1 }, stepCount: 9, teamSteps: [] } },
        }} />
      </GameAudienceContext.Provider>,
    )
    expect(render("display")).toContain("3 phaseIndicator.of 8")
    expect(render("presenter")).not.toContain("phaseIndicator.of")
  })

  it("shows remaining seconds and sums the teams' answers and members", () => {
    const html = renderToStaticMarkup(
      <PyramidDisplay quality="static" data={{
        mode: "pyramidClimb", phase: "question", phaseDurationMs: 17_000,
        answered: 0, total: 3,
        payload: { mode: "pyramid", data: {
          background: { seed: "1", recipeVersion: 1 }, stepCount: 9,
          teamSteps: [
            { teamId: "red", name: "Red", rank: 1, score: 0, step: 0, delta: 0, answeredCount: 2, memberCount: 5 },
            { teamId: "blue", name: "Blue", rank: 2, score: 0, step: 0, delta: 0, answeredCount: 1, memberCount: 4 },
          ],
        } },
      }} />,
    )
    expect(html).toContain(">17 s<")
    expect(html).toContain(">3/9<")
  })

  it("renders teams sorted by rank with data-step in the static fallback", () => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay
        quality="static"
        data={{
          mode: "pyramid",
          phase: "climbing",
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [
                {
                  teamId: "t1",
                  name: "Jaguar",
                  rank: 1,
                  score: 9000,
                  step: 4,
                  delta: 1,
                  answeredCount: 5,
                  memberCount: 3,
                },
                {
                  teamId: "t2",
                  name: "Quetzal",
                  rank: 2,
                  score: 4200,
                  step: 2,
                  delta: 0,
                  answeredCount: 4,
                  memberCount: 3,
                },
              ],
              stepCount: 9,
              background: { seed: "abc", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).toContain('data-testid="pyramid-standings"')
    expect(markup).toContain('data-step="4"')
    expect(markup).toContain('data-rank="1"')
    expect(markup).toContain('data-step="2"')
    expect(markup).toContain('data-rank="2"')
    expect(markup).toContain("Jaguar")
    expect(markup).toContain("Quetzal")
    expect(markup).not.toContain("9000")
    expect(markup).not.toContain("4200")
  })

  it("shows the translated team name and team dot instead of the raw team id", async () => {
    const i18n = createInstance()
    await i18n.init({
      lng: "de",
      resources: { de: { game: deGame, experience_hud: deHud } },
      interpolation: { escapeValue: false },
    })
    const markup = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <PyramidDisplay
          quality="static"
          data={{
            mode: "pyramidClimb",
            phase: "climbing",
            payload: {
              mode: "pyramid",
              data: {
                teamSteps: [
                  {
                    teamId: "red",
                    name: "red",
                    rank: 1,
                    score: 0,
                    step: 4,
                    delta: 1,
                    answeredCount: 1,
                    memberCount: 1,
                  },
                ],
                stepCount: 10,
                background: { seed: "abc", recipeVersion: 1 },
              },
            },
          }}
        />
      </I18nextProvider>,
    )

    expect(markup.match(/>Fuchs</g)).toHaveLength(2) // HUD pill + standings
    expect(markup).toContain(`aria-label="${deHud.display.pyramidStandings}"`)
    expect(markup).not.toContain(">red<")
    expect(markup).toContain('data-testid="pyramid-team-dot-red"')
    expect(markup).not.toContain(deGame.finalResults.pyramidRanking)
    expect(markup).toContain('data-team-id="red"')
  })

  it.each([
    ["intro", 0, true],
    ["intro", 1, false],
    ["question", 1, false],
    ["game_complete", 12, true],
  ] as const)("checks rule visibility in %s (answered %i)", (phase, answered, visible) => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay quality="static" data={{ mode: "pyramidClimb", phase, answered }} />,
    )
    expect(markup.includes("game:finalResults.pyramidRanking")).toBe(visible)
  })

  it("renders empty-teams envelope without crashing", () => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay
        quality="static"
        data={{
          mode: "pyramid",
          phase: "climbing",
          payload: { mode: "pyramid", data: { teamSteps: [], stepCount: 9, background: { seed: "0", recipeVersion: 1 } } },
        }}
      />,
    )

    expect(markup).toContain('data-testid="pyramid-display"')
    expect(markup).toContain('data-testid="pyramid-standings"')
  })

  it("renders envelope without payload without crashing", () => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay data={{ mode: "pyramid", phase: "climbing" }} />,
    )

    expect(markup).toContain('data-testid="pyramid-display"')
  })

  it("never renders question-like content — only team names appear", () => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay
        quality="static"
        data={{
          mode: "pyramid",
          phase: "climbing",
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [
                {
                  teamId: "t1",
                  name: "Jaguar",
                  rank: 1,
                  score: 9000,
                  step: 4,
                  delta: 1,
                  answeredCount: 5,
                  memberCount: 3,
                },
              ],
              stepCount: 9,
              background: { seed: "abc", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain("Jaguar")
    expect(markup).not.toContain("9000")
    expect(markup).not.toContain("score")
  })

  it("renders with correct canvas background token", () => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay
        quality="high"
        data={{
          mode: "pyramid",
          phase: "climbing",
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [
                {
                  teamId: "t1",
                  name: "Jaguar",
                  rank: 1,
                  score: 9000,
                  step: 4,
                  delta: 1,
                  answeredCount: 5,
                  memberCount: 3,
                },
              ],
              stepCount: 9,
              background: { seed: "xyz", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="pyramid-canvas-slot"')
    expect(markup).toContain("var(--pyramid-sky)")
  })

  it("selects low render quality automatically on weak hardware", () => {
    vi.stubGlobal("navigator", {
      hardwareConcurrency: 8,
      connection: { saveData: true },
    })
    try {
      const markup = renderToStaticMarkup(
        <PyramidDisplay data={{ mode: "pyramid", phase: "climbing" }} />,
      )
      expect(markup).toContain('data-quality="low"')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
