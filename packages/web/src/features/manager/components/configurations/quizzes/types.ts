export const SORT_KEYS = ["name-asc", "updated-desc", "count-desc", "count-asc"] as const
export type SortKey = (typeof SORT_KEYS)[number]
