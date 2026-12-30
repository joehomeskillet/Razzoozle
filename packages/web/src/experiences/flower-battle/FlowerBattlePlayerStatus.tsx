import {
  CloudDrizzle,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Flower2,
  Leaf,
  Snowflake,
  Sparkles,
  Sprout,
  Sun,
  SunMedium,
  Umbrella,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { TEAMS } from "@razzoozle/common/constants"
import type {
  FlowerBattleEffect,
  FlowerBattlePlayerStatus as FlowerBattlePlayerStatusData,
} from "@razzoozle/common/types/game/socket"
import { teamColor, teamDot } from "@razzoozle/web/features/game/utils/teams"

import type {
  FlowerBattleSeasonHudState,
  FlowerBattleSeasonKind,
  FlowerBattleWeatherKind,
} from "./flower-battle-scene.types"
import {
  clampGrowthStage,
  GROWTH_STAGE_MAX,
  GROWTH_STAGE_MIN,
} from "./growthStage"
import type { TeamColorKey } from "./flower-plant.constants"
import { useEffectAfterglow } from "./useEffectAfterglow"

// WP-946-C2 — compact accessible mobile Flower player status.
// Preferred prop: wire `status` from @razzoozle/common/types/game/socket.
// Legacy flat props remain as a deprecated compatibility arm so Answers
// (and sibling consumers) still typecheck until C3 wires the store.

/**
 * Wire kind strings for persistent power-up status lines (snake_case).
 * Kept exported for FlowerPowerupStatusIcons / FlowerPowerupEffects which
 * still consume the string-literal form until a later wave.
 */
export type FlowerBattleActiveEffect =
  "umbrella_shield" | "acid_rain" | "sunbeam" | "locust_swarm"

const DEFAULT_SUN_POINTS_TARGET = 3

const KNOWN_EFFECT_KINDS = new Set<string>([
  "umbrella_shield",
  "acid_rain",
  "sunbeam",
  "locust_swarm",
])

/** @deprecated WP-946-C2 — flat props for pre-C3 call sites (Answers). */
export interface FlowerBattlePlayerStatusLegacyProps {
  /**
   * Experience mode wire value. Renders null unless `"flowerBattle"`.
   * @deprecated Use `status` once C3 wires the player store.
   */
  mode: string
  /** @deprecated */
  team: string
  /** @deprecated */
  teamName: string
  /** @deprecated */
  growthStage: number
  /** @deprecated */
  maxGrowthStage: number
  /** @deprecated */
  sunPoints: number
  /** @deprecated string kinds only — not full FlowerBattleEffect objects. */
  activeEffects: FlowerBattleActiveEffect[]
}

/** Preferred props — authoritative socket payload (WP-946-C2). */
export interface FlowerBattlePlayerStatusTypedProps {
  status: FlowerBattlePlayerStatusData
  /** Season/Weather forecast (WP-SEASON-1C, owner-decision D3 visibility). */
  season?: FlowerBattleSeasonHudState
}

/**
 * Discriminated by presence of `status`. Preferred arm first; legacy arm is
 * a temporary compile-compatibility bridge until C3 removes it.
 */
export type FlowerBattlePlayerStatusProps =
  FlowerBattlePlayerStatusTypedProps | FlowerBattlePlayerStatusLegacyProps

const isTeamColorKey = (
  value: string | null | undefined,
): value is TeamColorKey =>
  typeof value === "string" && (TEAMS as readonly string[]).includes(value)

const isLegacyProps = (
  props: FlowerBattlePlayerStatusProps,
): props is FlowerBattlePlayerStatusLegacyProps => !("status" in props)

/** Human labels for known team colour keys — never display raw teamId. */
const TEAM_LABEL_DEFAULTS: Record<TeamColorKey, string> = {
  red: "Fuchs",
  blue: "Adler",
  green: "Wolf",
  yellow: "Biber",
}

const clampSunPoints = (value: number, target: number): number => {
  if (!Number.isFinite(value)) return 0
  return Math.min(target, Math.max(0, Math.floor(value)))
}

// Issue 982 / wp-b813aed8d3fc: maxGrowthStage is a display bound too — clamp
// it strictly into the plant's 0..10 stage range (never "Blüte 4/99").
const clampMaxGrowth = (value: number): number => {
  if (!Number.isFinite(value)) return GROWTH_STAGE_MIN
  return Math.min(
    GROWTH_STAGE_MAX,
    Math.max(GROWTH_STAGE_MIN, Math.floor(value)),
  )
}

/** Clamp growth into [0, stage-max] then against this status's maxGrowthStage. */
const clampGrowthAgainstMax = (
  growthStage: number,
  maxGrowthStage: number,
): { growthStage: number; maxGrowthStage: number } => {
  const max = clampMaxGrowth(maxGrowthStage)
  return {
    maxGrowthStage: max,
    growthStage: Math.min(clampGrowthStage(growthStage), max),
  }
}

/**
 * Normalize active effects to known kind strings only.
 * Accepts legacy string kinds and wire objects with `.kind`.
 * Does not invent missing object fields (remainingQuestions, etc.).
 */
const normalizeEffectKinds = (
  effects: ReadonlyArray<FlowerBattleActiveEffect | FlowerBattleEffect>,
): FlowerBattleActiveEffect[] => {
  const kinds: FlowerBattleActiveEffect[] = []
  for (const effect of effects) {
    const kind = typeof effect === "string" ? effect : effect.kind
    if (!KNOWN_EFFECT_KINDS.has(kind)) continue
    if (!kinds.includes(kind as FlowerBattleActiveEffect)) {
      kinds.push(kind as FlowerBattleActiveEffect)
    }
  }
  return kinds
}

const EFFECT_META: Record<
  FlowerBattleActiveEffect,
  { testId: string; i18nKey: string; defaultValue: string }
> = {
  umbrella_shield: {
    testId: "flower-battle-effect-umbrella-shield",
    i18nKey: "flowerBattlePlayerStatus.effect.umbrellaShield",
    defaultValue: "☂ Schutz aktiv",
  },
  acid_rain: {
    testId: "flower-battle-effect-acid-rain",
    i18nKey: "flowerBattlePlayerStatus.effect.acidRain",
    defaultValue: "☁ Nächstes Wachstum −1",
  },
  locust_swarm: {
    testId: "flower-battle-effect-locust-swarm",
    i18nKey: "flowerBattlePlayerStatus.effect.locustSwarm",
    defaultValue: "⚠ Kein Wachstum diese Runde",
  },
  sunbeam: {
    testId: "flower-battle-effect-sunbeam",
    i18nKey: "flowerBattlePlayerStatus.effect.sunbeam",
    defaultValue: "☀ Nächstes Wachstum +1",
  },
}

type ResolvedView = {
  teamId: string | null
  teamName: string | null
  growthStage: number
  maxGrowthStage: number
  sunPoints: number
  sunPointsTarget: number
  effectKinds: FlowerBattleActiveEffect[]
}

const resolveFromStatus = (
  status: FlowerBattlePlayerStatusData,
): ResolvedView => {
  const teamId = status.teamId
  const sunPointsTarget = status.sunPointsTarget ?? DEFAULT_SUN_POINTS_TARGET
  const growth = clampGrowthAgainstMax(
    status.growthStage,
    status.maxGrowthStage,
  )
  return {
    // Null team stays null — never invent a guessed team colour/name.
    // teamName is resolved in render via i18n so raw teamId never shows.
    teamId,
    teamName: null,
    growthStage: growth.growthStage,
    maxGrowthStage: growth.maxGrowthStage,
    sunPoints: clampSunPoints(status.sunPoints, sunPointsTarget),
    sunPointsTarget,
    effectKinds: normalizeEffectKinds(status.activeEffects),
  }
}

const resolveFromLegacy = (
  props: FlowerBattlePlayerStatusLegacyProps,
): ResolvedView => {
  const growth = clampGrowthAgainstMax(props.growthStage, props.maxGrowthStage)
  // Prefer explicit human teamName; never fall back to raw team colour id.
  const humanName =
    typeof props.teamName === "string" && props.teamName.trim().length > 0
      ? props.teamName.trim()
      : null
  return {
    teamId: props.team || null,
    teamName: humanName,
    growthStage: growth.growthStage,
    maxGrowthStage: growth.maxGrowthStage,
    sunPoints: clampSunPoints(props.sunPoints, DEFAULT_SUN_POINTS_TARGET),
    sunPointsTarget: DEFAULT_SUN_POINTS_TARGET,
    effectKinds: normalizeEffectKinds(props.activeEffects),
  }
}

/**
 * Shared non-interactive pill chip — icon + short text, never a button look.
 * tabular-nums so growth/sun counts don't shift width digit-to-digit (design-excellence Typography).
 */
const CHIP_CLASS =
  "inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-ink tabular-nums"

const SEASON_ICON_PFS: Record<FlowerBattleSeasonKind, typeof Flower2> = {
  spring: Flower2,
  summer: Sun,
  autumn: Leaf,
  winter: Snowflake,
  finale: Sparkles,
}

const WEATHER_ICON_PFS: Record<FlowerBattleWeatherKind, typeof SunMedium> = {
  sunbeam: SunMedium,
  acid_rain: CloudDrizzle,
  umbrella_shield: Umbrella,
  fertilizer: Sprout,
  rain: CloudRain,
  thunderstorm: CloudLightning,
  snow: CloudSnow,
}

const SEASON_NAME_KEY_PFS: Record<
  FlowerBattleSeasonKind,
  { i18nKey: string; defaultValue: string }
> = {
  spring: {
    i18nKey: "flowerBattlePlayerStatus.season.name.spring",
    defaultValue: "Frühling",
  },
  summer: {
    i18nKey: "flowerBattlePlayerStatus.season.name.summer",
    defaultValue: "Sommer",
  },
  autumn: {
    i18nKey: "flowerBattlePlayerStatus.season.name.autumn",
    defaultValue: "Herbst",
  },
  winter: {
    i18nKey: "flowerBattlePlayerStatus.season.name.winter",
    defaultValue: "Winter",
  },
  finale: {
    i18nKey: "flowerBattlePlayerStatus.season.name.finale",
    defaultValue: "Frühlingserwachen",
  },
}

const WEATHER_NAME_KEY_PFS: Record<
  FlowerBattleWeatherKind,
  { i18nKey: string; defaultValue: string }
> = {
  sunbeam: {
    i18nKey: "flowerBattlePlayerStatus.season.weather.sunbeam",
    defaultValue: "Sonnenstrahl",
  },
  acid_rain: {
    i18nKey: "flowerBattlePlayerStatus.season.weather.acidRain",
    defaultValue: "Saurer Regen",
  },
  umbrella_shield: {
    i18nKey: "flowerBattlePlayerStatus.season.weather.umbrellaShield",
    defaultValue: "Regenschirm",
  },
  fertilizer: {
    i18nKey: "flowerBattlePlayerStatus.season.weather.fertilizer",
    defaultValue: "Dünger",
  },
  rain: {
    i18nKey: "flowerBattlePlayerStatus.season.weather.rain",
    defaultValue: "Regen",
  },
  thunderstorm: {
    i18nKey: "flowerBattlePlayerStatus.season.weather.thunderstorm",
    defaultValue: "Gewitter",
  },
  snow: {
    i18nKey: "flowerBattlePlayerStatus.season.weather.snow",
    defaultValue: "Schnee",
  },
}

/**
 * Owner-decision D3 visibility rule: render season/weather pill on the typed
 * arm only iff season.mode !== "off" AND (mode === "chaotic" OR
 * activeWeather is set).
 */
const shouldRenderSeasonPillOnTypedArm = (
  season: FlowerBattleSeasonHudState | undefined,
): season is FlowerBattleSeasonHudState => {
  if (!season) return false
  if (season.mode === "off") return false
  if (season.mode === "chaotic") return true
  return Boolean(season.activeWeather)
}

/**
 * FlowerBattlePlayerStatus — compact in-client HUD strip for the mobile
 * player (WP-flb-hud-integrate): team dot + name, then small non-interactive
 * pills for growth and sun points. role="status" + aria-live="polite". A
 * single sr-only sentence carries the full accessible summary; the visible
 * pills stay lightweight (icon + number) and hide themselves once their
 * value is zero so the strip never shows empty state.
 *
 * Issue 1384: Effect Afterglow — when an active effect disappears from the
 * server payload, the client shows it for 4 seconds with reduced opacity and
 * pulse animation (no pulse if prefers-reduced-motion is set).
 */
export function FlowerBattlePlayerStatus(props: FlowerBattlePlayerStatusProps) {
  const { t } = useTranslation("game", { useSuspense: false })

  if (isLegacyProps(props) && props.mode !== "flowerBattle") {
    return null
  }

  const view = isLegacyProps(props)
    ? resolveFromLegacy(props)
    : resolveFromStatus(props.status)

  // Issue 1384: Use afterglow hook to track disappearing effects
  const { displayedEffects, isAfterglowing } = useEffectAfterglow(
    view.effectKinds,
  )

  // WP-SEASON-1C: season pill only on the typed/status arm (legacy arm is
  // frozen/deprecated). Owner-decision D3 visibility: mode !== "off" AND
  // (mode === "chaotic" OR activeWeather is set).
  const seasonForPill = !isLegacyProps(props) && shouldRenderSeasonPillOnTypedArm(props.season)
    ? props.season
    : null

  // Issue 982 / wp-b813aed8d3fc: teamColor()/teamDot() are only defined for
  // known colour keys. An unknown team id stays semantically neutral (ink
  // text, no dot) — never the raw gray teamColor fallback classes.
  const teamKey = isTeamColorKey(view.teamId) ? view.teamId : null
  const dotClass = teamKey ? teamDot(teamKey) : undefined
  const colors = teamKey ? teamColor(teamKey) : { text: "text-ink" }

  // Human team label only: legacy explicit name, or i18n for known colour keys.
  // Never surface raw wire teamId ("green") as the visible team name (WP-946-C3).
  const displayTeamName = (() => {
    if (view.teamName) return view.teamName
    if (!teamKey) return null
    return t(`teams.${teamKey}`, {
      defaultValue: TEAM_LABEL_DEFAULTS[teamKey],
    })
  })()

  // Announce zero values too, but only when the corresponding meter is in use.
  const srSummary = displayTeamName
    ? t("flowerBattlePlayerStatus.srSummary", {
        defaultValue:
          "Team {{teamName}}. Blütenfortschritt {{growthStage}} von {{maxGrowthStage}}.",
        teamName: displayTeamName,
        growthStage: view.growthStage,
        maxGrowthStage: view.maxGrowthStage,
      })
    : t("flowerBattlePlayerStatus.srSummaryNeutral", {
        defaultValue:
          "Blütenfortschritt {{growthStage}} von {{maxGrowthStage}}.",
        growthStage: view.growthStage,
        maxGrowthStage: view.maxGrowthStage,
      })
  const srSunSummary = view.sunPointsTarget > 0
    ? t("flowerBattlePlayerStatus.srSunSummary", {
        defaultValue: "Sonnen {{sunPoints}} von {{maxSunPoints}}.",
        sunPoints: view.sunPoints,
        maxSunPoints: view.sunPointsTarget,
      })
    : null

  const growthLabel = t("flowerBattlePlayerStatus.growthLabel", {
    defaultValue: "Blüte",
  })

  // Nothing grown / no sun yet → hide the pill instead of showing "0/x"
  // clutter. The sr-only sentence above still announces the zero state.
  const showGrowthPill = view.growthStage > 0
  const showSunPill = view.sunPoints > 0
  const effectPills = displayedEffects.map((kind) => {
    const meta = EFFECT_META[kind]
    const inAfterglow = isAfterglowing(kind)
    const name = t(meta.i18nKey, { defaultValue: meta.defaultValue })
    const label = inAfterglow ? `${name}${t("flowerBattlePlayerStatus.ended")}` : name
    return { kind, meta, inAfterglow, label }
  })

  return (
    <div
      data-testid="flower-battle-player-status"
      className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1"
    >
      <span className="sr-only" role="status" aria-live="polite">
        {[srSummary, srSunSummary, ...effectPills.map(({ label }) => label)].filter(Boolean).join(" ")}
      </span>

      {displayTeamName && (
        <span className="flex min-w-0 shrink items-center gap-1.5">
          {dotClass && (
            <span
              aria-hidden="true"
              data-testid="flower-battle-player-status-dot"
              className={`size-2.5 shrink-0 rounded-full ${dotClass}`}
            />
          )}
          <span
            className={`min-w-0 max-w-[8rem] truncate text-sm font-semibold ${colors.text}`}
            title={displayTeamName}
          >
            {displayTeamName}
          </span>
        </span>
      )}

      {showGrowthPill && (
        <span
          data-testid="flower-battle-player-status-growth-pill"
          className={CHIP_CLASS}
        >
          <Sprout aria-hidden="true" className="size-3.5 text-ink-subtle" />
          {growthLabel} {view.growthStage}/{view.maxGrowthStage}
        </span>
      )}

      {showSunPill && (
        <span
          data-testid="flower-battle-player-status-sun-pill"
          className={CHIP_CLASS}
        >
          <Sun aria-hidden="true" className="size-3.5 text-accent" />
          {view.sunPoints}/{view.sunPointsTarget}
        </span>
      )}

      {effectPills.map(({ kind, meta, inAfterglow, label }) => {
        const afterglowClass = inAfterglow ? "opacity-50" : ""
        return (
          <span
            key={kind}
            data-testid={meta.testId}
            data-effect-kind={kind}
            data-afterglow={inAfterglow ? "true" : undefined}
            className={`inline-flex shrink-0 items-center rounded-full bg-surface px-2 py-0.5 text-xs text-ink-subtle motion-safe:transition-opacity motion-safe:duration-150 ${afterglowClass}`}
          >
            {label}
          </span>
        )
      })}

      {seasonForPill ? (
        (() => {
          const season = seasonForPill
          const seasonMeta = SEASON_NAME_KEY_PFS[season.current]
          const SeasonIcon = SEASON_ICON_PFS[season.current]
          const seasonName = t(seasonMeta.i18nKey, {
            defaultValue: seasonMeta.defaultValue,
          })
          const activeWeather = season.activeWeather
          const ariaSentence = activeWeather
            ? t("flowerBattlePlayerStatus.season.ariaLabel", {
                defaultValue: "Season {{season}}, aktuelles Wetter: {{weather}}.",
                season: seasonName,
                weather: t(WEATHER_NAME_KEY_PFS[activeWeather.kind].i18nKey, {
                  defaultValue: WEATHER_NAME_KEY_PFS[activeWeather.kind].defaultValue,
                }),
              })
            : t("flowerBattlePlayerStatus.season.ariaLabelNoWeather", {
                defaultValue: "Season {{season}}, kein aktives Wetter.",
                season: seasonName,
              })
          return (
            <span
              data-testid="flower-battle-player-status-season-pill"
              data-season-mode={season.mode}
              data-season-kind={season.current}
              data-weather-kind={activeWeather?.kind}
              role="status"
              className={CHIP_CLASS}
            >
              <span className="sr-only">{ariaSentence}</span>
              <SeasonIcon aria-hidden="true" className="size-3.5" />
              <span aria-hidden="true">{seasonName}</span>
              {activeWeather ? (
                <>
                  <span aria-hidden="true">·</span>
                  {(() => {
                    const WeatherIcon = WEATHER_ICON_PFS[activeWeather.kind]
                    const weatherMeta = WEATHER_NAME_KEY_PFS[activeWeather.kind]
                    return (
                      <>
                        <WeatherIcon aria-hidden="true" className="size-3.5" />
                        <span aria-hidden="true">
                          {t(weatherMeta.i18nKey, {
                            defaultValue: weatherMeta.defaultValue,
                          })}
                        </span>
                      </>
                    )
                  })()}
                </>
              ) : null}
            </span>
          )
        })()
      ) : null}
    </div>
  )
}

export default FlowerBattlePlayerStatus
