/**
 * PlayerFinalResults Tests — WP-FIN-PLAYER (2026-08-09)
 * Render via renderToStaticMarkup + echte de-i18n (Repo-Muster, kein @testing-library).
 */

import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import type { FinalResultsProjection } from "../../../../../../../rust/protocol/bindings/FinalResultsProjection"
import gameDe from "../../../../locales/de/game.json"
import gameEn from "../../../../locales/en/game.json"
import PlayerFinalResults, { ownFinalResult } from "./PlayerFinalResults"

vi.mock("motion/react", () => ({
  motion: {
    section: ({ children, ...props }: any) => <section {...props}>{children}</section>,
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
    h3: ({ children, ...props }: any) => <h3 {...props}>{children}</h3>,
    h4: ({ children, ...props }: any) => <h4 {...props}>{children}</h4>,
  },
}))

vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  useReveal: () => ({
    container: () => ({}),
    item: () => ({}),
    pop: () => ({}),
    spring: {},
  }),
}))

const renderPlayer = async (
  projection: FinalResultsProjection,
  endScreen?: "full" | "top3" | "private",
  playerName?: string,
  locale: "de" | "en" = "de",
) => {
  const i18n = createInstance()
  await i18n.init({
    lng: locale,
    fallbackLng: false,
    ns: ["game"],
    resources: { de: { game: gameDe }, en: { game: gameEn } },
  })
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <PlayerFinalResults projection={projection} endScreen={endScreen} ownRow={ownFinalResult(projection, playerName)} />
    </I18nextProvider>,
  )
}

describe("PlayerFinalResults", () => {
  it("names the winning teams separately from the individual standings", async () => {
    const projection = {
      displayResults: [{ username: "Alice", points: 900, rank: 1 }],
      winnerTeamIds: ["blue", "red"],
    }
    const html = await renderPlayer(projection)
    expect(html).toContain("Sieger: Blau, Rot (2 Teams)")
    expect(html).toContain("Alice")
    expect(await renderPlayer(projection, "private")).not.toContain("Sieger:")
  })
  it("rendert nichts bei leeren displayResults", async () => {
    const html = await renderPlayer({ displayResults: [] })
    expect(html).toBe("")
  })

  it("zeigt persönliche Platzierung wenn playerRank gesetzt", async () => {
    const html = await renderPlayer({
      playerRank: 2,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 450, rank: 2 },
      ],
    })
    expect(html).toContain("Deine Platzierung")
  })

  it("shows Place 21 in English", async () => {
    const html = await renderPlayer({
      playerRank: 21,
      displayResults: [{ username: "Bob", points: 450, rank: 21 }],
    }, "private", "Bob", "en")

    expect(html).toContain("Place 21")
  })

  it("shows only unambiguous personal points on a private screen", async () => {
    const projection = { playerRank: 2, displayResults: [
      { username: "Lena", points: 450, rank: 2 }, { username: "Ben", points: 450, rank: 2 },
    ] }
    const html = await renderPlayer(projection, "private", "Lena")
    expect(html).toContain("450 Punkte")
    expect(html).not.toContain("Ben")
    expect(await renderPlayer(projection, "private", "Ada")).not.toContain("450 Punkte")
    projection.displayResults.pop()
    expect(await renderPlayer(projection, "private")).not.toContain("450 Punkte")
    expect(await renderPlayer(projection)).not.toContain("aria-current")
    projection.displayResults.push({ username: "Lena", rank: 2, points: 450 })
    expect(await renderPlayer(projection, "private", "Lena")).not.toContain("450 Punkte")
  })

  it("zeigt alle sechs Plätze im vollständigen Endbild", async () => {
    const html = await renderPlayer({
      playerRank: 3,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 450, rank: 2 },
        { username: "Charlie", points: 400, rank: 3 },
        { username: "David", points: 350, rank: 4 },
        { username: "Eve", points: 300, rank: 5 },
        { username: "Frank", points: 250, rank: 6 },
      ],
    })
    expect(html).toContain("Endergebnisse")
    expect(html).toContain(">6.<")
    expect(html).not.toContain(">#")
    for (const name of ["Alice", "Bob", "Charlie", "David", "Eve", "Frank"]) {
      expect(html).toContain(name)
    }
  })

  it("hebt nur die eigene Zeile hervor, lesbar auch bei hellem Primär-Theme", async () => {
    const html = await renderPlayer({
      playerRank: 2,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 450, rank: 2 },
      ],
    }, "full", "Bob")
    const own = html.split('aria-current="true"')
    expect(own).toHaveLength(2)
    expect(own[0]).toContain("Alice")
    expect(own[1]).toContain("Bob")
    // White text needs the default violet; the primary color is themeable.
    expect(html).not.toContain("text-white")
    expect(html).not.toContain("bg-primary")
  })

  it("hebt bei Gleichstand nur den eigenen Namen hervor", async () => {
    const html = await renderPlayer({
      playerRank: 1,
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 500, rank: 1 },
        { username: "Charlie", points: 400, rank: 3 },
      ],
    }, "full", "Bob")
    const own = html.split('aria-current="true"')
    expect(own).toHaveLength(2)
    expect(own[0]).toContain("Alice")
    expect(own[1]).toContain("Bob")
  })

  it("begrenzt die Liste nach endScreen und verbirgt sie bei private", async () => {
    const projection: FinalResultsProjection = {
      playerRank: 4,
      displayResults: ["Alice", "Bob", "Charlie", "David"].map(
        (username, index) => ({
          username,
          points: 500 - index,
          rank: index + 1,
        }),
      ),
    }

    const top3 = await renderPlayer(projection, "top3")
    expect(top3).toContain("Charlie")
    expect(top3).not.toContain("David")

    const own = await renderPlayer(projection, "private")
    expect(own).toContain("Deine Platzierung")
    expect(own).not.toContain("Alice")
    expect(own).not.toContain("Endergebnisse")
  })

  it("pluralisiert Punkte über echte i18n", async () => {
    const html = await renderPlayer({
      displayResults: [
        { username: "Alice", points: 500, rank: 1 },
        { username: "Bob", points: 1, rank: 2 },
      ],
    })
    expect(html).toContain("500 Punkte")
    expect(html).toContain("1 Punkt")
  })

  it("nutzt Token-Utilities und kein Hex im Markup", async () => {
    const html = await renderPlayer({
      playerRank: 1,
      displayResults: [{ username: "Alice", points: 500, rank: 1 }],
    })
    expect(html).toContain("text-field-ink")
    expect(html).not.toMatch(/#[0-9a-fA-F]{6}\b/)
  })

  it("hält Touch-Ziel-Mindesthöhe der benannten Skala ein (min-h-11 = 44px)", async () => {
    const html = await renderPlayer({
      displayResults: [{ username: "Alice", points: 500, rank: 1 }],
    })
    expect(html).toContain("min-h-11")
  })
})
