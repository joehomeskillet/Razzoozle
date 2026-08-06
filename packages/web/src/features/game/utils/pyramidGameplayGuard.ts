import { STATUS } from "@razzoozle/common/types/game/status"
import type { PyramidTeamState } from "@razzoozle/common/types/game/experience"

/**
 * Positive whitelist of PyramidClimb gameplay phases (WP-pyr-p6-b2, mirrors
 * `FLOWER_BATTLE_GAMEPLAY_STATUSES` in `pages/party/$gameId.tsx`). Only these
 * statuses show the compact player HUD even when teamSteps is hydrated.
 * SHOW_ROOM and any unknown status return false.
 */
const PYRAMID_GAMEPLAY_STATUSES: ReadonlySet<string> = new Set([
  STATUS.SHOW_QUESTION,
  STATUS.SELECT_ANSWER,
  STATUS.SHOW_RESULT,
  STATUS.PAUSED,
  STATUS.FINISHED,
])

/**
 * Explicit PyramidClimb gameplay predicate: hydrated teamSteps AND a
 * recognised gameplay phase. Ready for the route-integration WP's
 * Gate-Render (mirrors `isFlowerBattleGameplay`).
 */
export const isPyramidGameplay = (
  statusName: string | null,
  pyramidTeamSteps: PyramidTeamState[] | null,
): boolean =>
  pyramidTeamSteps != null &&
  pyramidTeamSteps.length > 0 &&
  statusName != null &&
  PYRAMID_GAMEPLAY_STATUSES.has(statusName)
