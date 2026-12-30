import type { Player } from "@razzoozle/common/types/game"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"

const PLACES = 5
/** Shared places can make the best five longer. More rows than this lose the big type. */
const MOST_ROWS = 8

/**
 * The part of a ranking that the big screen shows between two questions, and how many
 * people it leaves out. Without a view (a server before 10.0) that is everyone.
 */
export function leaderboardRows(
  players: Player[], view: "top5" | "all" | undefined,
): { rows: Player[]; hidden: number } {
  if (view !== "top5") return { rows: players, hidden: 0 }
  const placed = competitionRanks(players).filter((rank) => rank <= PLACES).length
  const rows = players.slice(0, placed > MOST_ROWS ? PLACES : placed)
  return { rows, hidden: players.length - rows.length }
}
