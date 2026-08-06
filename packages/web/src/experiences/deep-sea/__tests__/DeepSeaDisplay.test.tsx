// Unit tests for DeepSeaDisplay component.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { DeepSeaDisplay } from "../DeepSeaDisplay"

describe("DeepSeaDisplay — Content-Free Display", () => {
  it("renders players sorted by rank with data-progress", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay
        data={{
          mode: "deepSea",
          phase: "racing",
          payload: {
            mode: "deepSea",
            data: {
              players: [
                {
                  playerId: "p1",
                  name: "Nemo",
                  rank: 1,
                  score: 100,
                  streak: 2,
                  answered: true,
                  progress: 0.75,
                },
                {
                  playerId: "p2",
                  name: "Dory",
                  rank: 2,
                  score: 80,
                  streak: 0,
                  answered: false,
                  progress: 0.5,
                },
              ],
              background: { seed: "abc", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).toContain('data-testid="deep-sea-display"')
    expect(markup).toContain('data-testid="deep-sea-standings"')
    expect(markup).toContain('data-rank="1"')
    expect(markup).toContain('data-progress="0.75"')
    expect(markup).toContain('data-rank="2"')
    expect(markup).toContain('data-progress="0.5"')
    expect(markup).toContain("Nemo")
    expect(markup).toContain("Dory")
  })

  it("renders empty-players envelope without crashing", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay
        data={{
          mode: "deepSea",
          phase: "racing",
          payload: { mode: "deepSea", data: {} },
        }}
      />,
    )

    expect(markup).toContain('data-testid="deep-sea-display"')
    expect(markup).toContain('data-testid="deep-sea-standings"')
  })

  it("renders envelope without payload without crashing", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay data={{ mode: "deepSea", phase: "racing" }} />,
    )

    expect(markup).toContain('data-testid="deep-sea-display"')
  })

  it("never renders question-like content — only player names appear", () => {
    const markup = renderToStaticMarkup(
      <DeepSeaDisplay
        data={{
          mode: "deepSea",
          phase: "racing",
          payload: {
            mode: "deepSea",
            data: {
              players: [
                {
                  playerId: "p1",
                  name: "Nemo",
                  rank: 1,
                  score: 100,
                  streak: 2,
                  answered: true,
                  progress: 0.75,
                },
              ],
              background: { seed: "abc", recipeVersion: 1 },
            },
          },
        }}
      />,
    )

    expect(markup).not.toContain('data-testid="question-text"')
    expect(markup).not.toContain("?")
  })
})
