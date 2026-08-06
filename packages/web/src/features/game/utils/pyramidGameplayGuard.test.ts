// Unit tests for the PyramidClimb Gate-Render predicate (WP-pyr-p6-b2).
import { describe, expect, it } from "vitest"
import { STATUS } from "@razzoozle/common/types/game/status"
import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"
import { isPyramidGameplay } from "./pyramidGameplayGuard"

function makeTeamSteps(): PyramidTeamState[] {
  return [
    {
      teamId: "team-red",
      name: "Rot",
      rank: 1,
      score: 300,
      step: 3,
      delta: 0,
      answeredCount: 1,
      memberCount: 2,
    },
  ]
}

describe("isPyramidGameplay (WP-pyr-p6-b2)", () => {
  it("accepts a recognised gameplay status with hydrated teamSteps", () => {
    expect(isPyramidGameplay(STATUS.SHOW_QUESTION, makeTeamSteps())).toBe(true)
    expect(isPyramidGameplay(STATUS.SELECT_ANSWER, makeTeamSteps())).toBe(true)
    expect(isPyramidGameplay(STATUS.SHOW_RESULT, makeTeamSteps())).toBe(true)
    expect(isPyramidGameplay(STATUS.PAUSED, makeTeamSteps())).toBe(true)
    expect(isPyramidGameplay(STATUS.FINISHED, makeTeamSteps())).toBe(true)
  })

  it("rejects SHOW_ROOM and unknown statuses even when hydrated", () => {
    expect(isPyramidGameplay(STATUS.SHOW_ROOM, makeTeamSteps())).toBe(false)
    expect(isPyramidGameplay("unknown_status", makeTeamSteps())).toBe(false)
  })

  it("rejects a recognised status without hydrated teamSteps", () => {
    expect(isPyramidGameplay(STATUS.SHOW_QUESTION, null)).toBe(false)
    expect(isPyramidGameplay(STATUS.SHOW_QUESTION, [])).toBe(false)
  })

  it("rejects a null statusName", () => {
    expect(isPyramidGameplay(null, makeTeamSteps())).toBe(false)
  })
})
