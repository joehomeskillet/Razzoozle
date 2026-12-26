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

import {
  ExperienceHud,
  type ExperienceHudProps,
} from "../shared/hud/ExperienceHud"
import { AnswerCounter } from "../shared/hud/AnswerCounter"
import {
  CountdownDisplay,
  type CountdownDisplayProps,
} from "../shared/hud/CountdownDisplay"
import { StatusBanner } from "../shared/hud/StatusBanner"
import type {
  FlowerBattleSeasonHudState,
  FlowerBattleSeasonKind,
  FlowerBattleWeatherKind,
  FlowerBattleTeamState,
  PowerUpData,
} from "./flower-battle-scene.types"

const POWERUP_LABEL_KEYS: Record<string, string> = {
  fertilizer: "flowerBattlePresenter.powerUp.fertilizer",
  sunbeam: "flowerBattlePresenter.powerUp.sunbeam",
  umbrella_shield: "flowerBattlePresenter.powerUp.umbrellaShield",
  acid_rain: "flowerBattlePresenter.powerUp.acidRain",
}

const SEASON_ICON: Record<FlowerBattleSeasonKind, typeof Flower2> = {
  spring: Flower2,
  summer: Sun,
  autumn: Leaf,
  winter: Snowflake,
  finale: Sparkles,
}

const WEATHER_ICON: Record<FlowerBattleWeatherKind, typeof SunMedium> = {
  sunbeam: SunMedium,
  acid_rain: CloudDrizzle,
  umbrella_shield: Umbrella,
  fertilizer: Sprout,
  rain: CloudRain,
  thunderstorm: CloudLightning,
  snow: CloudSnow,
}

const SEASON_NAME_KEY: Record<
  FlowerBattleSeasonKind,
  { i18nKey: string; defaultValue: string }
> = {
  spring: {
    i18nKey: "flowerBattlePresenter.season.name.spring",
    defaultValue: "Frühling",
  },
  summer: {
    i18nKey: "flowerBattlePresenter.season.name.summer",
    defaultValue: "Sommer",
  },
  autumn: {
    i18nKey: "flowerBattlePresenter.season.name.autumn",
    defaultValue: "Herbst",
  },
  winter: {
    i18nKey: "flowerBattlePresenter.season.name.winter",
    defaultValue: "Winter",
  },
  finale: {
    i18nKey: "flowerBattlePresenter.season.name.finale",
    defaultValue: "Frühlingserwachen",
  },
}

const WEATHER_NAME_KEY: Record<
  FlowerBattleWeatherKind,
  { i18nKey: string; defaultValue: string }
> = {
  sunbeam: {
    i18nKey: "flowerBattlePresenter.season.weather.sunbeam",
    defaultValue: "Sonnenstrahl",
  },
  acid_rain: {
    i18nKey: "flowerBattlePresenter.season.weather.acidRain",
    defaultValue: "Saurer Regen",
  },
  umbrella_shield: {
    i18nKey: "flowerBattlePresenter.season.weather.umbrellaShield",
    defaultValue: "Regenschirm",
  },
  fertilizer: {
    i18nKey: "flowerBattlePresenter.season.weather.fertilizer",
    defaultValue: "Dünger",
  },
  rain: {
    i18nKey: "flowerBattlePresenter.season.weather.rain",
    defaultValue: "Regen",
  },
  thunderstorm: {
    i18nKey: "flowerBattlePresenter.season.weather.thunderstorm",
    defaultValue: "Gewitter",
  },
  snow: {
    i18nKey: "flowerBattlePresenter.season.weather.snow",
    defaultValue: "Schnee",
  },
}

/**
 * Owner-decision D3 visibility rule: render the season/weather row only when
 * season.mode !== "off" AND (mode === "chaotic" OR activeWeather is set).
 * Pure predicate, no side effects.
 */
const shouldRenderSeasonRow = (season: FlowerBattleSeasonHudState): boolean => {
  if (season.mode === "off") return false
  if (season.mode === "chaotic") return true
  return Boolean(season.activeWeather)
}

type FlowerBattleCountdownProps = CountdownDisplayProps

export interface FlowerBattlePresenterHudProps extends Omit<
  ExperienceHudProps,
  | "question"
  | "questions"
  | "answer"
  | "answers"
  | "player"
  | "players"
  | "playerData"
> {
  /**
   * @deprecated kept for backwards-compatible call sites; team cards are
   * rendered UNDER each plant in the scene (PlantTeamCard) and no longer
   * drawn globally by this HUD (FB-HUD4 / Gartenmodus-Korrektur).
   */
  teams?: FlowerBattleTeamState[]
  /** @deprecated — same reason as `teams`. Sun points live in PlantTeamCard. */
  sunPoints?: Record<string, number>
  powerUp?: PowerUpData
  powerUpChoiceMessage?: string
  /**
   * `overlay` — absolute safe-zone cards over full-bleed canvas (immersive).
   * `flow` — stacked flex column (legacy / tests that assert flow layout).
   */
  variant?: "overlay" | "flow"
  countdown?: FlowerBattleCountdownProps
  /** Season/Weather forecast line (WP-SEASON-1C, owner-decision D3 visibility). */
  season?: FlowerBattleSeasonHudState
}

/**
 * WP-SEASON-1C — compact Season/Weather pill (presenter HUD side). Owner-
 * decision D3 visibility: render iff season.mode !== "off" AND
 * (mode === "chaotic" OR activeWeather is set). Sr-only aria sentence +
 * visible icon+text pair, middle-dot separator only when activeWeather is set.
 */
const FlowerBattleSeasonRow = ({
  season,
}: {
  season: FlowerBattleSeasonHudState
}) => {
  const { t } = useTranslation("experience_hud")
  const seasonMeta = SEASON_NAME_KEY[season.current]
  const SeasonIcon = SEASON_ICON[season.current]
  const seasonName = t(seasonMeta.i18nKey, {
    defaultValue: seasonMeta.defaultValue,
  })
  const activeWeather = season.activeWeather
  const ariaSentence = activeWeather
    ? t("flowerBattlePresenter.season.ariaLabel", {
        defaultValue: "Season {{season}}, aktuelles Wetter: {{weather}}.",
        season: seasonName,
        weather: t(WEATHER_NAME_KEY[activeWeather.kind].i18nKey, {
          defaultValue: WEATHER_NAME_KEY[activeWeather.kind].defaultValue,
        }),
      })
    : t("flowerBattlePresenter.season.ariaLabelNoWeather", {
        defaultValue: "Season {{season}}, kein aktives Wetter.",
        season: seasonName,
      })
  return (
    <span
      data-testid="flower-battle-season-row"
      data-season-mode={season.mode}
      data-season-kind={season.current}
      data-weather-kind={activeWeather?.kind}
      role="status"
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-field-ink lg:px-3 lg:text-stage-label"
    >
      <span className="sr-only">{ariaSentence}</span>
      <SeasonIcon aria-hidden="true" className="size-3.5 lg:size-5" />
      <span aria-hidden="true">{seasonName}</span>
      {activeWeather ? (
        <>
          <span aria-hidden="true">·</span>
          {(() => {
            const WeatherIcon = WEATHER_ICON[activeWeather.kind]
            const weatherMeta = WEATHER_NAME_KEY[activeWeather.kind]
            return (
              <>
                <WeatherIcon aria-hidden="true" className="size-3.5 lg:size-5" />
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
}

/**
 * FlowerBattlePresenterHud — additive presenter HUD for Flower Battle (WP-937).
 * Composes ExperienceHud + kit primitives; never renders question/answer text.
 *
 * FB-HUD4 (Gartenmodus-Korrektur): team cards are NOT part of this HUD
 * anymore. The presenter HUD only owns the central timer (CountdownDisplay)
 * and the bottom-right answer counter (AnswerCounter), plus an optional
 * status banner. Per-team compact cards live UNDER each plant in the scene
 * (PlantTeamCard). The wrapper is fully transparent — the visual scene
 * (PixiJS canvas) shines through everywhere except the explicit safe-zone
 * chips. `flower-battle-team-meters` and `flower-battle-team-hud-*` testids
 * no longer exist; tests must update to use the scene-level team cards.
 */
export const FlowerBattlePresenterHud = ({
  teams,
  powerUp,
  powerUpChoiceMessage,
  className = "",
  statusBanner,
  variant = "overlay",
  answerCounter,
  countdown,
  season,
  ...experienceHudProps
}: FlowerBattlePresenterHudProps) => {
  const { t } = useTranslation("experience_hud")
  // Teams are rendered as compact cards UNDER each plant (PlantTeamCard) in
  // the garden scene, not as a global bottom HUD anymore (FB-HUD4). The
  // presenter HUD only owns the central timer + answer counter plus the
  // status banner. Keeping the `teams` prop on the interface so callers
  // (and flow-variant tests) keep working, but never mapping it to a global
  // card row.
  void teams

  const powerUpBanner =
    powerUpChoiceMessage && powerUpChoiceMessage.length > 0
      ? {
          type: "info" as const,
          message: powerUpChoiceMessage,
        }
      : powerUp
        ? {
            type: "info" as const,
            message: t("flowerBattlePresenter.powerUpChoice", {
              defaultValue: "Team {{teamName}} wählt {{powerUp}}",
              teamName: powerUp.teamName ?? "",
              powerUp: t(POWERUP_LABEL_KEYS[powerUp.type] ?? powerUp.type, {
                defaultValue: powerUp.type,
              }),
            }),
          }
        : undefined

  const mergedStatusBanner = powerUpBanner ?? statusBanner
  const showBottomHud = Boolean(countdown || answerCounter)

  if (variant === "overlay") {
    return (
      <div
        data-testid="flower-battle-presenter-hud"
        data-hud-variant="overlay"
        className={`garden-top-hud relative h-full w-full bg-transparent ${className}`.trim()}
      >
        {season && shouldRenderSeasonRow(season) ? (
          <div
            data-testid="flower-battle-season-row-slot"
            className="pointer-events-none absolute top-[var(--experience-safe-top,4.75rem)] left-[var(--experience-safe-left,0.75rem)] z-20"
          >
            <FlowerBattleSeasonRow season={season} />
          </div>
        ) : null}
        {mergedStatusBanner ? (
          <div
            data-testid="flower-battle-event-banner"
            className="pointer-events-auto absolute top-[var(--experience-safe-top,4.75rem)] left-1/2 z-[25] w-[min(36rem,90%)] -translate-x-1/2"
          >
            <StatusBanner {...mergedStatusBanner} />
          </div>
        ) : null}

        {showBottomHud ? (
          <div
            data-testid="flower-battle-bottom-hud"
            className="garden-bottom-hud pointer-events-none absolute right-[var(--experience-safe-right,0.75rem)] bottom-[var(--experience-safe-bottom-pad,0.75rem)] left-[var(--experience-safe-left,0.75rem)] z-20 flex items-end justify-between gap-2 sm:gap-3"
          >
            <div
              data-testid="flower-battle-timer-slot"
              className="pointer-events-auto flex flex-1 items-end justify-center"
            >
              {countdown ? <CountdownDisplay {...countdown} /> : null}
            </div>

            <div
              data-testid="flower-battle-answer-counter-slot"
              className="pointer-events-auto flex items-end justify-end"
            >
              {answerCounter ? <AnswerCounter {...answerCounter} /> : null}
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  // Legacy flow layout (tests / non-immersive embeds). No team-meters grid —
  // team cards live under each plant in the scene, never as a global row.
  return (
    <div
      data-testid="flower-battle-presenter-hud"
      data-hud-variant="flow"
      className={`flex w-full flex-col gap-3 bg-transparent ${className}`.trim()}
    >
      {season && shouldRenderSeasonRow(season) ? (
        <div className="shrink-0">
          <FlowerBattleSeasonRow season={season} />
        </div>
      ) : null}
      <ExperienceHud
        {...experienceHudProps}
        answerCounter={answerCounter}
        countdown={countdown}
        statusBanner={mergedStatusBanner}
        className="shrink-0"
      />
    </div>
  )
}
