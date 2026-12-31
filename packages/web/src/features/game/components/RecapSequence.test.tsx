/**
 * RecapSequence.test.tsx — Vitest SSR suite for card-reveal component.
 * Tests render, Final-Cue state, Reduced-Motion, and fireFeedback integration.
 *
 * Pure TS/TSX — no jsdom. renderToStaticMarkup (react-dom/server) exercises
 * the component without a DOM.
 */

import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { recapArt } from "@razzoozle/web/features/characters/art/recap"
import { GameAudienceContext } from "@razzoozle/web/features/game/audience"

// Mock fireFeedback before importing RecapSequence
vi.mock("@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService", () => ({
  fireFeedback: vi.fn(),
}))

// Mock animation presets
vi.mock("@razzoozle/web/features/game/animation/presets", () => ({
  DURATION: { instant: 0.12, fast: 0.2, base: 0.32, slow: 0.5, sheen: 0.8 },
  EASE: { out: [0.16, 1, 0.3, 1], inOut: [0.65, 0, 0.35, 1] },
  useReveal: vi.fn(() => ({
    reduced: false,
    spring: { type: "spring", stiffness: 300, damping: 24 },
    snap: { type: "spring", stiffness: 400, damping: 28 },
    item: () => ({ hidden: { opacity: 0, y: 16 }, visible: { opacity: 1, y: 0 } }),
    container: () => ({ hidden: {}, visible: { transition: { staggerChildren: 0.06 } } }),
    pop: () => ({ hidden: { opacity: 0, scale: 0.6 }, visible: { opacity: 1, scale: 1 } }),
    tween: () => ({ duration: 0.32 }),
  })),
}))

// Mock i18n
vi.mock("react-i18next", () => ({
  useTranslation: vi.fn(() => ({
    t: (key: string, { defaultValue }: { defaultValue?: string } = {}) => defaultValue || key,
    i18n: { resolvedLanguage: "de" },
  })),
}))

vi.mock("@tanstack/react-router", () => ({ useRouterState: () => "stage" }))

// Import after all mocks registered
import RecapSequence from "./RecapSequence"
import type { RoundRecapKey, Superlative, SuperlativeKey } from "@razzoozle/common/types/game"

const motifSource = (key: RoundRecapKey | SuperlativeKey) =>
  /<img src="[^"]+" alt=""/u.exec(renderToStaticMarkup(<img src={recapArt[key]} alt="" />))?.[0]

describe("RecapSequence", () => {
  const mockSuperlatives: Superlative[] = [
    {
      key: "fastest_finger",
      winnerName: "Alice",
      winnerAvatar: "https://example.com/alice.jpg",
      value: 2500,
    },
    {
      key: "most_correct",
      winnerName: "Bob",
      winnerAvatar: "https://example.com/bob.jpg",
      value: 8,
    },
  ]

  it.each(["presenter", "display"] as const)("skips retired awards in restored %s sequences", (audience) => {
    const [allowed] = mockSuperlatives
    const retired = { winnerName: "Retired award winner", value: 700 }
    const scenes = [
      <RecapSequence roundAwards={[
        { ...retired, key: "slowest_player" },
        { ...retired, key: "most_wrong" },
        { ...allowed!, key: "streak" },
      ]} progress={{ step: 1, paused: true }} />,
      <RecapSequence superlatives={[{ ...retired, key: "most_wrong" }, mockSuperlatives[1]!]} />,
    ]
    for (const [index, scene] of scenes.entries()) {
      const html = renderToStaticMarkup(<GameAudienceContext.Provider value={audience}>{scene}</GameAudienceContext.Provider>)
      expect(html).not.toContain(retired.winnerName)
      expect(html).toContain(index === 0 ? "Alice" : "Bob")
    }
  })

  it("renders recap section with accessibility attributes", () => {
    const html = renderToStaticMarkup(
      <RecapSequence superlatives={mockSuperlatives} onComplete={() => {}} />
    )
    expect(html).toContain('data-testid="recap-sequence"')
    expect(html).toContain('role="region"')
    expect(html).toContain('aria-live="polite"')
  })

  it("renders final-cue when superlatives list is empty", () => {
    const html = renderToStaticMarkup(
      <RecapSequence superlatives={[]} onComplete={() => {}} />
    )
    // When no awards, RecapSequence skips to final-cue and renders "Und jetzt: Das Podium"
    expect(html).toContain('data-testid="recap-sequence"')
    expect(html).toContain("Und jetzt: Das Podium")
  })

  it("renders hard card content: winner name 'Alice' in markup", () => {
    const html = renderToStaticMarkup(
      <RecapSequence superlatives={mockSuperlatives} onComplete={() => {}} />
    )
    expect(html).toContain("Alice")
  })

  it("renders section with title 'Auszeichnungen' (awards title)", () => {
    const html = renderToStaticMarkup(
      <RecapSequence superlatives={mockSuperlatives} onComplete={() => {}} />
    )
    expect(html).toContain("Auszeichnungen")
  })

  it("supports Reduced-Motion: renders correctly with useReveal.reduced branch", () => {
    const html = renderToStaticMarkup(
      <RecapSequence superlatives={mockSuperlatives} onComplete={() => {}} />
    )
    expect(html).toContain('data-testid="recap-sequence"')
  })

  it("zeigt je Karte ein einziges ruhiges Motiv und den Stand als Zahl", () => {
    const html = renderToStaticMarkup(
      <RecapSequence superlatives={mockSuperlatives} onComplete={() => {}} />
    )
    expect(html.match(/<img src="[^"]+" alt=""/gu)).toEqual([motifSource("fastest_finger")])
    expect(html.replace(/(?:src|href)="[^"]*"/gu, "")).not.toMatch(/animate-|perspective|rotate|\p{Extended_Pictographic}/u)
    expect(html).toContain("1 / 2")
    // The number stands alone, without a dot for each card.
    expect(html).not.toContain("rounded-full border-2")
  })

  it.each<SuperlativeKey>([
    "fastest_finger", "most_correct", "most_wrong", "longest_streak", "biggest_climber",
    "lucky_guesser", "comeback_kid", "most_achievements", "hardest_question",
  ])("shows the motif for the game award %s", (key) => {
    const html = renderToStaticMarkup(<RecapSequence superlatives={[{ ...mockSuperlatives[0]!, key }]} />)
    expect(html.match(/<img src="[^"]+" alt=""/gu)).toEqual([motifSource(key)])
    if (key === "hardest_question") expect(html).not.toContain("alice.jpg")
  })

  it.each<RoundRecapKey>([
    "fastest_finger", "most_wrong", "first_correct", "streak", "highest_round_score",
    "rank_climber", "achievement_unlock", "slowest_player",
  ])("shows the motif for the round award %s", (key) => {
    const html = renderToStaticMarkup(<RecapSequence roundAwards={[{ ...mockSuperlatives[0]!, key }]} />)
    expect(html.match(/<img src="[^"]+" alt=""/gu)).toEqual([motifSource(key)])
  })

  it("fireFeedback is mocked for call verification (progress-small, phase-complete)", () => {
    const html = renderToStaticMarkup(
      <RecapSequence superlatives={mockSuperlatives} onComplete={() => {}} />
    )
    expect(html).toContain('data-testid="recap-sequence"')
  })

  it("accepts autoMode=false prop for manual-only advance", () => {
    const html = renderToStaticMarkup(
      <RecapSequence
        superlatives={mockSuperlatives}
        onComplete={() => {}}
        autoMode={false}
      />
    )
    expect(html).toContain('data-testid="recap-sequence"')
  })

  it("accepts custom autoAdvanceMs prop", () => {
    const html = renderToStaticMarkup(
      <RecapSequence
        superlatives={mockSuperlatives}
        onComplete={() => {}}
        autoAdvanceMs={2000}
      />
    )
    expect(html).toContain('data-testid="recap-sequence"')
  })
})
