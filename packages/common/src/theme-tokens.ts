import { radius } from "../../../design.tokens.json"

// The server and existing snapshots store 16 for the standard radius.
export const themeRadius = (stored: number) => stored === 16 ? radius.theme.$value : `${stored}px`

interface ThemeTokenDef {
  cssVar: string // CSS custom property name, e.g. "--state-correct"
  path: string // dot-path into Theme, e.g. "stateColors.correct"
  label: string // human label for the editor / doc
  group: string // editor grouping + doc section
  description: string
}

// Only the COLOR tokens that are set 1:1 from a hex value go here. The bespoke
// originals (radius px, scrim /100, style attr, answer array, title) keep their
// hand-written handling in applyTheme.
export const THEME_TOKENS: ThemeTokenDef[] = [
  {
    cssVar: "--team-red",
    path: "teamColors.red",
    label: "Team Red",
    group: "Teams",
    description: "Red team base color (ring/text derived darker).",
  },
  {
    cssVar: "--team-blue",
    path: "teamColors.blue",
    label: "Team Blue",
    group: "Teams",
    description: "Blue team base color.",
  },
  {
    cssVar: "--team-green",
    path: "teamColors.green",
    label: "Team Green",
    group: "Teams",
    description: "Green team base color.",
  },
  {
    cssVar: "--team-yellow",
    path: "teamColors.yellow",
    label: "Team Yellow",
    group: "Teams",
    description: "Yellow team base color.",
  },
  {
    cssVar: "--tier-bronze",
    path: "tierColors.bronze",
    label: "Bronze",
    group: "Tiers",
    description:
      "Bronze tier: 3rd podium, bronze achievements, leaderboard banner.",
  },
  {
    cssVar: "--tier-silver",
    path: "tierColors.silver",
    label: "Silver",
    group: "Tiers",
    description: "Silver tier: 2nd podium, silver achievements.",
  },
  {
    cssVar: "--tier-gold",
    path: "tierColors.gold",
    label: "Gold",
    group: "Tiers",
    description: "Gold tier: 1st podium, gold achievements.",
  },
  {
    cssVar: "--tier-diamant",
    path: "tierColors.diamant",
    label: "Diamant",
    group: "Tiers",
    description: "Diamond tier: top achievements.",
  },
  {
    cssVar: "--state-correct",
    path: "stateColors.correct",
    label: "Correct",
    group: "State",
    description: "Correct-answer highlight.",
  },
  {
    cssVar: "--state-wrong",
    path: "stateColors.wrong",
    label: "Wrong",
    group: "State",
    description: "Wrong-answer highlight.",
  },
  {
    cssVar: "--rank-up",
    path: "rankColors.up",
    label: "Rank up",
    group: "Rank",
    description: "Leaderboard climber chip.",
  },
  {
    cssVar: "--rank-down",
    path: "rankColors.down",
    label: "Rank down",
    group: "Rank",
    description: "Leaderboard faller chip.",
  },
  {
    cssVar: "--timer-urgent",
    path: "timerUrgent",
    label: "Timer urgent",
    group: "Misc",
    description: "Time bar color in the final seconds.",
  },
  {
    cssVar: "--streak-color",
    path: "streakColor",
    label: "Streak badge",
    group: "Misc",
    description: "Answer-streak flame badge.",
  },
  {
    cssVar: "--surface-muted",
    path: "surfaceMuted",
    label: "Muted surface",
    group: "Misc",
    description: "Neutral panel background (e.g. question-teaser grid).",
  },
  {
    cssVar: "--footer-bg",
    path: "footerColors.bg",
    label: "Footer bg",
    group: "Misc",
    description: "Player score footer background.",
  },
  {
    cssVar: "--footer-text",
    path: "footerColors.text",
    label: "Footer text",
    group: "Misc",
    description: "Player score footer text.",
  },
]

/**
 * Type-safe union of all Razzoozle CSS design tokens.
 */
export type CssTokenName =
  | "--color-primary"
  | "--color-secondary"
  | "--color-text"
  | "--color-accent"
  | "--ink"
  | "--ink-muted"
  | "--ink-medium"
  | "--ink-subtle"
  | "--ink-faint"
  | "--surface-2"
  | "--surface-3"
  | "--surface-4"
  | "--surface-5"
  | "--line"
  | "--ring-selected"
  | "--answer-1"
  | "--answer-2"
  | "--answer-3"
  | "--answer-4"
  | "--answer-text"
  | "--surface"
  | "--border-hairline"
  | "--color-field-cream"
  | "--color-field-ink"
  | "--flower-battle-sky"
  | "--flower-battle-sky-night"
  | "--flower-battle-sun"
  | "--flower-battle-moon"
  | "--flower-battle-cloud"
  | "--flower-battle-hill-back"
  | "--flower-battle-hill-mid"
  | "--flower-battle-bush"
  | "--flower-battle-fence"
  | "--flower-battle-grass"
  | "--flower-battle-soil"
  | "--flower-battle-foreground"
  | "--flower-battle-cream"
  | "--flower-battle-ink"
  | "--flower-battle-petal-red"
  | "--flower-battle-petal-blue"
  | "--flower-battle-petal-green"
  | "--flower-battle-petal-yellow"
  | "--pyramid-sky"
  | "--pyramid-sky-horizon"
  | "--pyramid-sun"
  | "--pyramid-stone"
  | "--pyramid-stone-shade"
  | "--pyramid-stone-deep"
  | "--pyramid-jungle-far"
  | "--pyramid-jungle-mid"
  | "--pyramid-jungle-near"
  | "--pyramid-gold"
  | "--pyramid-jade"
  | "--pyramid-torch"
  | "--pyramid-glyph"
  | "--pyramid-ink"
  | "--pyramid-background-base"
  | "--flower-battle-primary"
  | "--deep-sea-water-top"
  | "--deep-sea-water-mid"
  | "--deep-sea-water-deep"
  | "--deep-sea-rock"
  | "--deep-sea-rock-far"
  | "--deep-sea-bio-glow"
  | "--deep-sea-accent-cyan"
  | "--deep-sea-accent-violet"
  | "--deep-sea-fish-body"
  | "--deep-sea-fish-belly"
  | "--deep-sea-predator"
  | "--deep-sea-bubble"
  | "--deep-sea-light-ray"
  | "--deep-sea-ink"
  | "--accent-contrast-text"
  | "--color-podium-light"
  | "--color-podium-dark"
  | "--team-red"
  | "--team-blue"
  | "--team-green"
  | "--team-yellow"
  | "--team-red-contrast"
  | "--team-blue-contrast"
  | "--team-green-contrast"
  | "--team-yellow-contrast"
  | "--team-red-ring"
  | "--team-red-text"
  | "--team-blue-ring"
  | "--team-blue-text"
  | "--team-green-ring"
  | "--team-green-text"
  | "--team-yellow-ring"
  | "--team-yellow-text"
  | "--tier-bronze"
  | "--tier-silver"
  | "--tier-gold"
  | "--tier-diamant"
  | "--state-correct"
  | "--state-wrong"
  | "--state-correct-soft"
  | "--state-wrong-soft"
  | "--danger-bg"
  | "--rank-up"
  | "--rank-down"
  | "--rank-up-soft"
  | "--rank-down-soft"
  | "--timer-urgent"
  | "--timer-track"
  | "--streak-color"
  | "--surface-muted"
  | "--footer-bg"
  | "--footer-text"
  | "--accent-tint"
  | "--accent-contrast"
  | "--status-online-bg"
  | "--status-online-text"
  | "--status-offline-bg"
  | "--status-offline-text"
  | "--status-pending-bg"
  | "--status-pending-text"
  | `--game-space-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`

/**
 * Returns a CSS `var(...)` expression for a design token name in a type-safe way.
 */
export function getThemeTokenCssVar(token: CssTokenName): string {
  return `var(${token})`
}
