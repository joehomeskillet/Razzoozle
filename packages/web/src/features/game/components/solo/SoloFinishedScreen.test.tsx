// Unit tests for calculateSoloRecapStats: unscored (poll) answers should not affect
// correct/wrong counts or accuracy calculation. Streak should not break on unscored.
//
// Pure TS — no jsdom, no Testing Library (web package runs vitest in `node` env).
// Tests call the exported calculateSoloRecapStats function directly from the product.

import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { renderToStaticMarkup } from "react-dom/server"
import game from "@razzoozle/web/locales/de/game.json"
import { describe, expect, it } from "vitest"
import type { SoloQuestionResult } from "@razzoozle/web/features/game/stores/solo"
import FinishedScreen, { calculateSoloRecapStats } from "./SoloFinishedScreen"

it("labels the score in German", async () => {
  const i18n = i18next.createInstance()
  await i18n.init({ lng: "de", resources: { de: { game } } })
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <FinishedScreen subject="Quiz" totalPoints={9840} playerName="Alex" leaderboard={[
        { playerName: "Alex", score: 9840, answeredAt: "2026-12-26" },
      ]} />
    </I18nextProvider>,
  )
  const score = html.split('data-testid="solo-finished-score"')[1].split("</div>")[0]
  expect(score).toContain("Pkt.")
  expect(html).toContain("9’840")
  expect(score).not.toContain("pts")
})

it.each([true, false])("disables the replay button while the score is unsent (%s)", (locked) => {
  const html = renderToStaticMarkup(
    <FinishedScreen
      subject="Quiz"
      totalPoints={0}
      leaderboard={[]}
      playerName="Alex"
      onReplay={() => {}}
      replayDisabled={locked}
    />,
  )
  const button = /<button[^>]*data-testid="solo-finished-restart"[^>]*>/.exec(html)?.[0]
  expect(button?.includes("disabled=\"\"")).toBe(locked)
})

it.each([
  ["loading", [], "common:loading"],
  ["failed", [], undefined],
  // Without translations the empty text falls back to a dash.
  [undefined, [], "—"],
  ["failed", [{ playerName: "Mia", score: 10, answeredAt: "2026-12-25" }], "Mia"],
] as const)("shows the leaderboard only for what is known (%s)", (leaderboardStatus, leaderboard, text) => {
  const html = renderToStaticMarkup(
    <FinishedScreen
      subject="Quiz"
      totalPoints={35}
      leaderboard={[...leaderboard]}
      playerName="Alex"
      leaderboardStatus={leaderboardStatus}
    />,
  )
  const list = html.split('data-testid="solo-finished-leaderboard"')[1]
  if (text) expect(list).toContain(text)
  else expect(list).toBeUndefined()
  for (const other of ["common:loading", "—"]) {
    if (other !== text) expect(html).not.toContain(other)
  }
  expect(html).toContain('data-testid="solo-finished-score"')
})

it("leads home from the result", () => {
  const html = renderToStaticMarkup(
    <FinishedScreen subject="Quiz" totalPoints={0} leaderboard={[]} playerName="Alex" />,
  )
  expect(/<a href="\/"[^>]*>([^<]*)</.exec(html)?.[1]).toBe("common:home")
})

it.each([true, false])("uses the server's own-row marker when present (in the list: %s)", (inList) => {
  const html = renderToStaticMarkup(
    <FinishedScreen subject="Quiz" totalPoints={35} playerName="Alex" leaderboard={[
      { playerName: "Alex", score: 35, answeredAt: "2026-12-26", isOwnResult: inList },
      { playerName: "Alex", score: 35, answeredAt: "2026-12-25", isOwnResult: false },
    ]} />,
  )
  const rows = html.split("<li").slice(1)
  expect(rows).toHaveLength(2)
  expect(rows[0].includes('aria-current="true"')).toBe(inList)
  expect(rows[1]).not.toContain('aria-current="true"')
})

it("offers no replay without a handler", () => {
  const html = renderToStaticMarkup(
    <FinishedScreen subject="Quiz" totalPoints={0} leaderboard={[]} playerName="Alex" />,
  )
  expect(html).toContain('data-testid="solo-finished-score"')
  expect(html).not.toContain('data-testid="solo-finished-restart"')
})

it("counts unanswered questions apart from wrong ones", () => {
  const answers: SoloQuestionResult[] = [
    { questionIndex: 0, correct: true, points: 1000, achievements: [] },
    { questionIndex: 1, correct: false, points: 667, achievements: [] },
    { questionIndex: 2, correct: false, points: 0, achievements: [], missed: true },
    { questionIndex: 3, correct: false, points: 0, achievements: [], missed: true, poll: true },
    { questionIndex: 4, correct: false, points: 0, achievements: [] },
    { questionIndex: 5, correct: false, points: 20, achievements: [], poll: true },
  ]
  expect(calculateSoloRecapStats(answers)).toEqual({
    correct: 1, partial: 1, wrong: 1, missed: 1, accuracyPct: 25, peakStreak: 1,
  })
  const card = (shown: SoloQuestionResult[]) => renderToStaticMarkup(
    <FinishedScreen subject="Quiz" totalPoints={0} leaderboard={[]} playerName="Alex" answers={shown} />,
  )
  expect(card(answers)).toContain("game:recap.myCard.missed")
  expect(card(answers.slice(0, 2))).not.toContain("game:recap.myCard.missed")
  expect(card(answers)).toContain("game:partlyCorrect")
  expect(card(answers.slice(0, 1))).not.toContain("game:partlyCorrect")
})

describe("calculateSoloRecapStats – unscored (poll) handling", () => {
  it("requires poll flag on SoloQuestionResult to compile", () => {
    // This test verifies the poll field is present in SoloQuestionResult type.
    // If the field is missing, this will fail at compile time.
    const answer: SoloQuestionResult = {
      questionIndex: 0,
      correct: true,
      points: 10,
      achievements: [],
      poll: true,
    }
    expect(answer.poll).toBe(true)
  })

  it("excludes poll answers from correct/wrong count and accuracy", () => {
    const answers: SoloQuestionResult[] = [
      { questionIndex: 0, correct: true, points: 10, achievements: [] },
      { questionIndex: 1, correct: false, points: 0, achievements: [] },
      {
        questionIndex: 2,
        correct: false,
        points: 0,
        achievements: [],
        poll: true, // Unscored
      },
    ]

    const stats = calculateSoloRecapStats(answers)

    // With 2 scored (1 correct, 1 wrong):
    // correct should be 1 (not 2)
    // wrong should be 1 (not 2)
    // accuracy should be 50% (1/2, not 1/3)
    expect(stats.correct).toBe(1)
    expect(stats.wrong).toBe(1)
    expect(stats.accuracyPct).toBe(50)
  })

  it("does not break streak on unscored answers", () => {
    const answers: SoloQuestionResult[] = [
      { questionIndex: 0, correct: true, points: 10, achievements: [] },
      { questionIndex: 1, correct: true, points: 10, achievements: [] },
      {
        questionIndex: 2,
        correct: false,
        points: 0,
        achievements: [],
        poll: true, // Unscored poll — should skip
      },
      { questionIndex: 3, correct: true, points: 10, achievements: [] },
    ]

    const stats = calculateSoloRecapStats(answers)

    // Peak streak should be 3 (0,1 correct + skip 2 + 3 correct = streak continues)
    // not 1 (if poll broke the streak)
    expect(stats.peakStreak).toBe(3)
  })

  it("handles all-unscored case gracefully (0% accuracy, 0 correct/wrong)", () => {
    const answers: SoloQuestionResult[] = [
      {
        questionIndex: 0,
        correct: true,
        points: 0,
        achievements: [],
        poll: true,
      },
      {
        questionIndex: 1,
        correct: false,
        points: 0,
        achievements: [],
        poll: true,
      },
    ]

    const stats = calculateSoloRecapStats(answers)

    expect(stats.correct).toBe(0)
    expect(stats.wrong).toBe(0)
    expect(stats.accuracyPct).toBe(0)
    expect(stats.peakStreak).toBe(0)
  })

  it("handles mixed scored/unscored with multiple streaks", () => {
    const answers: SoloQuestionResult[] = [
      { questionIndex: 0, correct: true, points: 10, achievements: [] },
      {
        questionIndex: 1,
        correct: false,
        points: 0,
        achievements: [],
        poll: true, // Skip
      },
      { questionIndex: 2, correct: true, points: 10, achievements: [] },
      { questionIndex: 3, correct: true, points: 10, achievements: [] },
      { questionIndex: 4, correct: false, points: 0, achievements: [] },
      {
        questionIndex: 5,
        correct: true,
        points: 10,
        achievements: [],
        poll: true, // Skip
      },
      { questionIndex: 6, correct: true, points: 10, achievements: [] },
    ]

    const stats = calculateSoloRecapStats(answers)

    // Scored: [correct, correct, correct, wrong, correct]
    // correct=4, wrong=1, accuracy=80%
    // Streaks: 1 (q0) → skip q1 → 2 (q2,3) → reset (q4) → 0 → skip q5 → 1 (q6)
    // peak=3 (q0,q2,q3 are consecutive when skipping polls)
    expect(stats.correct).toBe(4)
    expect(stats.wrong).toBe(1)
    expect(stats.accuracyPct).toBe(80)
    expect(stats.peakStreak).toBe(3)
  })
})
