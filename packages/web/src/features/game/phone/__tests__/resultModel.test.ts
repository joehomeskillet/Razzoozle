import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { describe, expect, it } from "vitest"

import {
  resultModel,
  solutionIndices,
  wrongParts,
  type Extra,
} from "../resultModel"

type ShowResult = CommonStatusDataMap["SHOW_RESULT"]

const shown = (over: Partial<ShowResult> = {}): ShowResult => ({
  correct: true,
  message: "game:correct",
  points: 977,
  myPoints: 4635,
  rank: 5,
  aheadOfMe: "Elif",
  playerCount: 24,
  ...over,
})

const ctx = {
  previousRank: null as number | null,
  trophy: null as string | null,
  late: false,
  ranOut: false,
  hideRank: false,
}

const flower: Extra = { kind: "flower", step: 8, max: 10 }

describe("resultModel", () => {
  it("excludes trophy bonus from the verdict and hides round points for a wrong answer", () => {
    const wrongAnswer = { correct: false, message: "game:wrong", bonusPoints: 50 }
    expect(resultModel(shown({ ...wrongAnswer, points: 50 }), {
      ...ctx, trophy: "first_answer",
    })).toEqual({ verdict: "wrong", rank: { to: 5 }, extra: { kind: "trophy", id: "first_answer" } })
    expect(resultModel(shown({ ...wrongAnswer, points: 70, partial: true }), ctx))
      .toMatchObject({ verdict: "partial", points: 70 })
    expect(resultModel(shown({ ...wrongAnswer, points: 70 }), ctx))
      .toMatchObject({ verdict: "partial", points: 70 })
  })

  it("one_extra_in_order", () => {
    const base = { ...ctx, trophy: "streak_3", world: flower }
    expect(resultModel(shown(), base).extra).toEqual({
      kind: "trophy",
      id: "streak_3",
    })
    expect(resultModel(shown(), { ...base, trophy: null }).extra).toEqual(
      flower,
    )
    expect(resultModel(shown(), { ...ctx, world: flower }).extra).toEqual(
      flower,
    )
    expect(resultModel(shown(), ctx).extra).toEqual({
      kind: "ahead",
      name: "Elif",
    })
    expect(resultModel(shown({ aheadOfMe: null }), ctx)).toEqual({
      verdict: "right",
      points: 977,
      rank: { to: 5 },
      extra: { kind: "points", points: 4635 },
    })
    // A miss still keeps the running total, and never a round score of zero.
    expect(
      resultModel(
        shown({
          correct: false,
          message: "game:wrong",
          points: 0,
          myPoints: 2140,
          rank: 6,
          aheadOfMe: null,
        }),
        ctx,
      ),
    ).toEqual({
      verdict: "wrong",
      rank: { to: 6 },
      extra: { kind: "points", points: 2140 },
    })
  })

  it("ahead_only_with_a_place", () => {
    const none = { correct: false, message: "game:wrong", points: 0, myPoints: 0 }
    expect(resultModel(shown(none), ctx)).toEqual({ verdict: "wrong" })
    // A round without places keeps the own points.
    expect(resultModel(shown(), { ...ctx, hideRank: true })).toEqual({
      verdict: "right",
      points: 977,
      extra: { kind: "points", points: 4635 },
    })
  })

  it("rank_up_only", () => {
    const up = resultModel(shown({ rank: 2, aheadOfMe: null }), {
      ...ctx,
      previousRank: 4,
    })
    expect(up.rank).toEqual({ from: 4, to: 2 })
    const down = resultModel(shown({ rank: 4, aheadOfMe: null }), {
      ...ctx,
      previousRank: 2,
    })
    expect(down.rank).toEqual({ to: 4 })
    expect(
      resultModel(shown({ rank: 4, aheadOfMe: null }), {
        ...ctx,
        previousRank: 4,
      }).rank,
    ).toEqual({ to: 4 })
    expect(resultModel(shown({ rank: 4, aheadOfMe: null }), ctx).rank).toEqual({
      to: 4,
    })

    expect(
      resultModel(shown({ myPoints: 0, aheadOfMe: null }), {
        ...ctx,
        previousRank: 4,
      }).rank,
    ).toBeUndefined()
    expect(
      resultModel(shown({ playerCount: 1, aheadOfMe: null }), {
        ...ctx,
        previousRank: 4,
      }).rank,
    ).toBeUndefined()
    expect(
      resultModel(shown({ playerCount: undefined, aheadOfMe: null }), {
        ...ctx,
        previousRank: 4,
      }).rank,
    ).toBeUndefined()
    expect(
      resultModel(shown({ aheadOfMe: null }), {
        ...ctx,
        previousRank: 4,
        hideRank: true,
      }).rank,
    ).toBeUndefined()

    expect(
      resultModel(
        shown({
          correct: false,
          message: "game:wrong",
          points: 420,
          partial: undefined,
        }),
        ctx,
      ).verdict,
    ).toBe("partial")
    expect(
      resultModel(
        shown({
          correct: false,
          message: "game:wrong",
          points: 0,
          partial: true,
        }),
        ctx,
      ),
    ).toMatchObject({ verdict: "partial" })
    expect(
      resultModel(
        shown({
          correct: false,
          poll: true,
          points: 0,
          message: "game:poll",
        }),
        ctx,
      ).verdict,
    ).toBe("unscored")
    expect(
      resultModel(
        shown({
          correct: false,
          points: 0,
          message: "game:reveal.noAnswer",
          aheadOfMe: null,
        }),
        ctx,
      ),
    ).toMatchObject({ verdict: "missed" })
    expect(
      resultModel(
        shown({
          correct: false,
          points: 0,
          message: "game:reveal.noAnswer",
        }),
        { ...ctx, late: true, ranOut: true },
      ).lead,
    ).toBe("late")
    expect(
      resultModel(
        shown({
          correct: false,
          points: 0,
          message: "game:reveal.noAnswer",
        }),
        { ...ctx, ranOut: true },
      ).lead,
    ).toBe("ranOut")
    expect(
      resultModel(
        shown({
          correct: false,
          points: 0,
          message: "game:reveal.noAnswer",
        }),
        ctx,
      ).lead,
    ).toBeUndefined()
    expect(
      resultModel(
        shown({
          correct: false,
          points: 0,
          message: "game:wrong",
        }),
        { ...ctx, late: true },
      ).lead,
    ).toBeUndefined()
    expect(resultModel(shown({ points: 0 }), ctx).points).toBeUndefined()
  })

  it("solution_indices_never_guess", () => {
    const answers = ["Aarau", "Bern", "Chur", "Basel"]
    expect(solutionIndices(answers, "Bern", [1, 3])).toEqual([1, 3])
    expect(solutionIndices(["Bern", "Chur", "Bern"], "Bern", [0])).toEqual([0])
    expect(solutionIndices(answers, "Bern")).toEqual([1])
    expect(solutionIndices(["Bern", "Chur", "Bern"], "Bern")).toBeNull()
    expect(
      solutionIndices(["Reuss", "Tessin", "Aare"], "Reuss, Tessin"),
    ).toBeNull()
    expect(
      solutionIndices(["Reuss", "Tessin", "Reuss, Tessin"], "Reuss, Tessin"),
    ).toBeNull()
    expect(
      solutionIndices(["Reuss", "Tessin", "Reuss, Tessin"], "Reuss, Tessin", [
        0, 1,
      ]),
    ).toEqual([0, 1])
    expect(solutionIndices(answers, "Zürich")).toBeNull()
    expect(solutionIndices(undefined, "Bern")).toBeNull()
    expect(solutionIndices([], "Bern")).toBeNull()
    expect(solutionIndices(answers, undefined)).toBeNull()
    expect(solutionIndices(["Bern"], "Bern ")).toBeNull()
    expect(solutionIndices(["bern"], "Bern")).toBeNull()
  })

  it.each([
    { answers: undefined, indices: [1, 3] },
    { answers: [], indices: [1, 3] },
    { answers: ["Aarau", "Bern"], indices: [1, 3] },
    { answers: ["Aarau", "Bern"], indices: [-1] },
    { answers: ["Aarau", "Bern"], indices: [0.5] },
  ])(
    "solution_indices_require_existing_options ($answers, $indices)",
    ({ answers, indices }) => {
      expect(solutionIndices(answers, "Bern", indices)).toBeNull()
    },
  )

  it("wrong_parts_compare_positions", () => {
    expect(
      wrongParts([{ own: 1, options: ["Bern", "Chur"], right: "Bern" }]),
    ).toEqual([0])
    expect(
      wrongParts([
        { own: 0, options: ["Bern", "Chur"], right: "Bern" },
        { own: 0, options: ["Frauenfeld", "Delsberg"], right: "Delsberg" },
      ]),
    ).toEqual([1])
    expect(
      wrongParts([
        { own: 3, options: ["Bern", "Chur", "Aarau", "Bern"], right: "Bern" },
        { own: 1, options: ["Frauenfeld", "Delsberg"], right: "Delsberg" },
      ]),
    ).toBeNull()
    expect(
      wrongParts([
        { own: 0, options: ["Bern", "Chur"], right: "Bern" },
        { own: null, options: ["Frauenfeld", "Delsberg"], right: "Delsberg" },
      ]),
    ).toBeNull()
    expect(
      wrongParts([{ own: 0, options: ["Bern", "Chur"], right: "Bern" }]),
    ).toEqual([])
  })
})
