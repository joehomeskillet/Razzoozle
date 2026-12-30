/**
 * Achievement metadata — single source of truth for client-side display.
 * IDs must match the server's achievement catalog exactly.
 */

import type { MergedAchievement } from "@razzoozle/common/achievements"

export type AchievementTier = "bronze" | "silver" | "gold" | "diamant"

export interface AchievementMeta {
  id: string
  tier: AchievementTier
  /** i18n key within the "game:achievements" namespace */
  i18nKey: string
  icon: string
}

// ─── Catalog ─────────────────────────────────────────────────────────────────

export const ACHIEVEMENT_META: Record<string, AchievementMeta> = {
  // Bronze
  first_correct: {
    id: "first_correct",
    tier: "bronze",
    i18nKey: "game:achievements.first_correct",
    icon: "✅",
  },
  participation: {
    id: "participation",
    tier: "bronze",
    i18nKey: "game:achievements.participation",
    icon: "🎟️",
  },
  lucky_guess: {
    id: "lucky_guess",
    tier: "bronze",
    i18nKey: "game:achievements.lucky_guess",
    icon: "🍀",
  },

  // Silver
  speed_demon: {
    id: "speed_demon",
    tier: "silver",
    i18nKey: "game:achievements.speed_demon",
    icon: "⚡",
  },
  streak_3: {
    id: "streak_3",
    tier: "silver",
    i18nKey: "game:achievements.streak_3",
    icon: "🔥",
  },
  sharpshooter: {
    id: "sharpshooter",
    tier: "silver",
    i18nKey: "game:achievements.sharpshooter",
    icon: "🎯",
  },
  climber: {
    id: "climber",
    tier: "silver",
    i18nKey: "game:achievements.climber",
    icon: "🧗",
  },

  // Gold
  first_responder: {
    id: "first_responder",
    tier: "gold",
    i18nKey: "game:achievements.first_responder",
    icon: "🥇",
  },
  streak_5: {
    id: "streak_5",
    tier: "gold",
    i18nKey: "game:achievements.streak_5",
    icon: "🔥",
  },
  underdog: {
    id: "underdog",
    tier: "gold",
    i18nKey: "game:achievements.underdog",
    icon: "🐢",
  },
  perfect_round: {
    id: "perfect_round",
    tier: "gold",
    i18nKey: "game:achievements.perfect_round",
    icon: "💯",
  },

  // Diamant
  streak_10: {
    id: "streak_10",
    tier: "diamant",
    i18nKey: "game:achievements.streak_10",
    icon: "🔥",
  },
  speedy_gonzales: {
    id: "speedy_gonzales",
    tier: "diamant",
    i18nKey: "game:achievements.speedy_gonzales",
    icon: "💨",
  },
  perfect_game: {
    id: "perfect_game",
    tier: "diamant",
    i18nKey: "game:achievements.perfect_game",
    icon: "👑",
  },
}

// ─── Tier order (ascending) ───────────────────────────────────────────────────

const TIER_ORDER: AchievementTier[] = ["bronze", "silver", "gold", "diamant"]

export const TIER_INDEX: Record<AchievementTier, number> = {
  bronze: 0,
  silver: 1,
  gold: 2,
  diamant: 3,
}

/** Returns the highest tier from a list, or null if empty. */
export function highestTier(
  tiers: AchievementTier[],
): AchievementTier | null {
  if (tiers.length === 0) return null
  return tiers.reduce((best, t) =>
    TIER_INDEX[t] > TIER_INDEX[best] ? t : best,
  )
}

// ─── Flat tier token exports (canonical, spec-aligned) ────────────────────────

/** Flat tier fills shared by the medallions and gallery. */
export const TIER_GRADIENT: Record<AchievementTier, string> = {
  bronze: "bg-tier-bronze",
  silver: "bg-tier-silver",
  gold: "bg-tier-gold",
  diamant: "bg-tier-diamant",
}

/** Tailwind ring color class keyed by tier. */
export const TIER_RING: Record<AchievementTier, string> = {
  bronze: "ring-tier-bronze",
  silver: "ring-tier-silver",
  gold: "ring-tier-gold",
  diamant: "ring-tier-diamant",
}

export const trophyCardClass = (tier?: AchievementTier) =>
  `relative flex flex-col items-center rounded-theme bg-surface text-field-ink ${
    tier ? `ring-2 ${TIER_RING[tier]}` : "border border-hairline"
  }`

/** Keep ink on the light tiers even when a theme uses white answer text. */
export const TIER_TEXT: Record<AchievementTier, string> = {
  bronze: "text-primary-contrast-text",
  silver: "text-field-ink",
  gold: "text-field-ink",
  diamant: "text-field-ink",
}

/** Human-readable tier label (German fallback; UI uses i18n `game:tier.*`). */
export const TIER_LABEL: Record<AchievementTier, string> = {
  bronze: "Bronze",
  silver: "Silber",
  gold: "Gold",
  diamant: "Diamant",
}

// Solid accent color per tier — references the frozen --tier-* theme tokens so
//  a skeleton can re-color reward-row borders + washes.
export const TIER_ACCENT: Record<AchievementTier, string> = {
  bronze: "var(--tier-bronze)",
  silver: "var(--tier-silver)",
  gold: "var(--tier-gold)",
  diamant: "var(--tier-diamant)",
}

export { TIER_ORDER }

// ─── Server-merged achievement meta (with manager overrides) ──────────────────

/** Module-level promise cache so the fetch fires at most once per page load. */
let _mergedMetaPromise: Promise<MergedAchievement[]> | null = null

/**
 * Fetches the merged achievement list from the server (`GET /api/achievements`).
 * Results are cached for the lifetime of the page — call freely.
 * Falls back to an empty list on any error so callers can safely fall back to
 * the static ACHIEVEMENT_META + i18n.
 */
export function loadAchievementMeta(): Promise<MergedAchievement[]> {
  if (_mergedMetaPromise) return _mergedMetaPromise

  _mergedMetaPromise = fetch("/api/achievements", {
    headers: { Accept: "application/json" },
  })
    .then((res) => {
      if (!res.ok) throw new Error(`/api/achievements returned ${res.status}`)
      return res.json() as Promise<{ achievements: MergedAchievement[] }>
    })
    .then((body) => body.achievements ?? [])
    .catch(() => {
      // Reset so the next call can retry (e.g. if network was temporarily down).
      _mergedMetaPromise = null
      return []
    })

  return _mergedMetaPromise
}

/**
 * Returns the display name and description for an achievement id.
 * Prefers the server-provided override (`merged.name` / `merged.description`);
 * falls back to the i18n-resolved values supplied via `i18nFallback`.
 * Only treats a server value as a real override when it is non-empty AND
 * differs from the raw achievement id (distinguishing genuine manager customizations
 * from default DB rows).
 */
export function getAchievementDisplay(
  _id: string,
  merged: MergedAchievement | undefined,
  i18nFallback: { name: string; desc: string },
): { name: string; description: string } {
  const nameOverride = merged?.name && merged.name !== _id ? merged.name : undefined
  const descOverride = merged?.description ? merged.description : undefined
  return {
    name: nameOverride ?? i18nFallback.name,
    description: descOverride ?? i18nFallback.desc,
  }
}
