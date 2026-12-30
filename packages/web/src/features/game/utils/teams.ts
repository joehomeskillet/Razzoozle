import { TEAMS } from "@razzoozle/common/constants"
import type { Team } from "@razzoozle/common/constants"

// Single source for the 4 fixed team colour class strings, killing the
// Wait / Room / TeamLeaderboard duplication. Every colour is backed by the
// frozen team tokens (`--team-{color}`, `--team-{color}-ring`,
// `--team-{color}-text`, see docs/design/skeleton-system.md §6) so a skeleton
// theme can recolour teams everywhere at once. Token defaults equal the old
// hardcoded values, so this is a visual no-op with the default theme.
//
// Class strings are written as full literals per team (not built via runtime
// interpolation) so Tailwind v4's source scanner can extract them.

const isTeam = (t: string): t is Team => (TEAMS as readonly string[]).includes(t)

// Picker swatch (Wait.tsx): solid fill + ring + dark label text.
const SWATCH: Record<Team, { bg: string; ring: string; label: string }> = {
  red: {
    bg: "bg-team-red",
    ring: "ring-[var(--team-red-ring)]",
    label: "text-[var(--team-red-text)]",
  },
  blue: {
    bg: "bg-team-blue",
    ring: "ring-[var(--team-blue-ring)]",
    label: "text-[var(--team-blue-text)]",
  },
  green: {
    bg: "bg-team-green",
    ring: "ring-[var(--team-green-ring)]",
    label: "text-[var(--team-green-text)]",
  },
  yellow: {
    bg: "bg-team-yellow",
    ring: "ring-[var(--team-yellow-ring)]",
    label: "text-[var(--team-yellow-text)]",
  },
}

// Solid dot fill (Room.tsx manager roster).
const DOT: Record<Team, string> = {
  red: "bg-team-red",
  blue: "bg-team-blue",
  green: "bg-team-green",
  yellow: "bg-team-yellow",
}

// Leaderboard tint (TeamLeaderboard.tsx): pale panel bg + dark text + solid
// bar. The pale bg is derived from the base token via color-mix (was the old
// `*-100` tints) so it stays themeable without a separate token.
const COLOR: Record<
  Team,
  { bg: string; text: string; bar: string; badgeText: string }
> = {
  red: {
    bg: "bg-team-red-soft",
    text: "text-[var(--team-red-text)]",
    bar: "bg-team-red",
    badgeText: "text-team-red-contrast",
  },
  blue: {
    bg: "bg-team-blue-soft",
    text: "text-[var(--team-blue-text)]",
    bar: "bg-team-blue",
    badgeText: "text-team-blue-contrast",
  },
  green: {
    bg: "bg-team-green-soft",
    text: "text-[var(--team-green-text)]",
    bar: "bg-team-green",
    badgeText: "text-team-green-contrast",
  },
  yellow: {
    bg: "bg-team-yellow-soft",
    text: "text-[var(--team-yellow-text)]",
    bar: "bg-team-yellow",
    badgeText: "text-team-yellow-contrast",
  },
}

// Neutral fallback for an unknown / missing team id (mirrors the old gray map).
const COLOR_FALLBACK = {
  bg: "bg-surface-3",
  text: "text-ink-muted",
  bar: "bg-ink-subtle",
  badgeText: "text-surface",
}

export const teamSwatch = (team: Team) => SWATCH[team]

export const teamDot = (team: string): string | undefined =>
  isTeam(team) ? DOT[team] : undefined

export const teamColor = (team: string) =>
  isTeam(team) ? COLOR[team] : COLOR_FALLBACK

export type { Team }
