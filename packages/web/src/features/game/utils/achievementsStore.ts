const LS_KEY = "rahoot_achievements"
const LAST_ROUND_KEY = "rahoot_achievements_last_round"

/** Read the {id: count} map from localStorage, increment the given ids, write back. */
export function persistAchievements(ids: string[], roundKey?: string): void {
  if (ids.length === 0) return
  try {
    if (roundKey && localStorage.getItem(LAST_ROUND_KEY) === roundKey) return
    const raw = localStorage.getItem(LS_KEY)
    const stored: Record<string, number> = raw ? JSON.parse(raw) : {}
    for (const id of ids) {
      stored[id] = (stored[id] ?? 0) + 1
    }
    localStorage.setItem(LS_KEY, JSON.stringify(stored))
    if (roundKey) localStorage.setItem(LAST_ROUND_KEY, roundKey)
  } catch {
    // localStorage unavailable — silently skip
  }
}
