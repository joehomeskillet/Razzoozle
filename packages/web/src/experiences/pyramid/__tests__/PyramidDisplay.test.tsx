// Unit tests for PyramidDisplay component.
// pyr-p2-c minimal sanity suite — SSR markup shape only (structure, no
// mounted/Pixi behavior; the real attach lives in pyr-p3-e). Mirrors the
// static-markup-only slice of DeepSeaDisplay.test.tsx without dragging in
// its DOM-shim harness — pyr-p3-e adds the mounted tests when the real
// attach lands.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { PyramidDisplay } from "../PyramidDisplay"

describe("PyramidDisplay — Content-Free Display (static fallback)", () => {
  it("renders standings + canvas-slot both visible with empty data on the static path", () => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay
        quality="static"
        data={{ mode: "pyramid", phase: "climbing" }}
      />,
    )

    expect(markup).toContain('data-testid="pyramid-standings"')
    expect(markup).toContain('data-testid="pyramid-canvas-slot"')
    expect(markup).not.toContain('data-testid="pyramid-pixi-canvas"')
  })

  it("renders teamStandings li with data-step and data-rank, team names only (no score)", () => {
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

  it("renders empty standings without crashing when teamSteps is empty", () => {
    const markup = renderToStaticMarkup(
      <PyramidDisplay
        quality="static"
        data={{
          mode: "pyramid",
          phase: "climbing",
          payload: {
            mode: "pyramid",
            data: {
              teamSteps: [],
              stepCount: 9,
              background: { seed: "abc", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="pyramid-standings"')
    expect(markup).toContain('data-testid="pyramid-canvas-slot"')
    expect(markup).not.toContain("Jaguar")
    expect(markup).not.toContain("Quetzal")
  })
})
