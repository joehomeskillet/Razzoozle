import { type AchievementId } from "@razzoozle/common/achievements"

// ---------------------------------------------------------------------------
// Local state types
// ---------------------------------------------------------------------------

interface RowState {
  enabled: boolean
  name: string
  description: string
  threshold: number | null
  // Bonus points awarded when this badge unlocks. Always present (every badge
  // can carry a bonus, unlike the optional threshold).
  bonus: number
}

type LocalState = Record<AchievementId, RowState>

// Fallback used when a registry id has no entry in local state yet (e.g. a
// freshly added achievement that the persisted config hasn't caught up to).
const EMPTY_ROW: RowState = {
  enabled: true,
  name: "",
  description: "",
  threshold: null,
  bonus: 0,
}

// Shared by the column header in ConfigAchievements and every line.
const ROW_COLUMNS =
  "lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.6fr)_9.5rem_7rem_4.5rem]"

export type { LocalState, RowState }
export { EMPTY_ROW, ROW_COLUMNS }
