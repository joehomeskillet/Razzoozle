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
import { PhaseIndicator } from "../shared/hud/PhaseIndicator"
import { StatusBanner } from "../shared/hud/StatusBanner"
import type {
  FlowerBattleSeasonHudState,
  FlowerBattleSeasonKind,
  FlowerBattleWeatherKind,
  FlowerBattleWeatherStatus,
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

/** Season and weather are named only while weather has an effect: the picture does not follow the season yet. */
const weatherOf = (season: FlowerBattleSeasonHudState | undefined) =>
  season && season.mode !== "off" ? season.activeWeather : undefined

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
  /** Season and weather, shown only while weather has an effect. */
  season?: FlowerBattleSeasonHudState
}

/** Compact season/weather pill: sr-only sentence plus two visible icon+text pairs. */
const FlowerBattleSeasonRow = ({
  season,
  weather,
}: {
  season: FlowerBattleSeasonHudState
  weather: FlowerBattleWeatherStatus
}) => {
  const { t } = useTranslation("experience_hud")
  const seasonMeta = SEASON_NAME_KEY[season.current]
  const SeasonIcon = SEASON_ICON[season.current]
  const seasonName = t(seasonMeta.i18nKey, {
    defaultValue: seasonMeta.defaultValue,
  })
  const WeatherIcon = WEATHER_ICON[weather.kind]
  const weatherName = t(WEATHER_NAME_KEY[weather.kind].i18nKey, {
    defaultValue: WEATHER_NAME_KEY[weather.kind].defaultValue,
  })
  return (
    <span
      data-testid="flower-battle-season-row"
      data-season-mode={season.mode}
      data-season-kind={season.current}
      data-weather-kind={weather.kind}
      role="status"
      className="inline-flex shrink-0 items-center gap-[0.3em] rounded-full bg-surface px-[0.6em] py-[0.15em] text-stage-label leading-tight font-semibold text-field-ink"
    >
      <span className="sr-only">
        {t("flowerBattlePresenter.season.ariaLabel", {
          defaultValue: "Season {{season}}, aktuelles Wetter: {{weather}}.",
          season: seasonName,
          weather: weatherName,
        })}
      </span>
      <SeasonIcon aria-hidden="true" className="size-[0.9em]" />
      <span aria-hidden="true">{seasonName}</span>
      <span aria-hidden="true">·</span>
      <WeatherIcon aria-hidden="true" className="size-[0.9em]" />
      <span aria-hidden="true">{weatherName}</span>
    </span>
  )
}

/**
 * FlowerBattlePresenterHud — additive presenter HUD for Flower Battle (WP-937).
 * Composes ExperienceHud + kit primitives; never renders question/answer text.
 *
 * FB-HUD4 (Gartenmodus-Korrektur): team cards are NOT part of this HUD
 * anymore. Per-team compact cards live UNDER each plant in the scene
 * (PlantTeamCard) and are the only standings. The presenter HUD is one row in
 * the sky, clear of plants and cards: question and weather, timer, answer
 * counter; plus an optional status banner. The wrapper is fully transparent —
 * the visual scene (PixiJS canvas) shines through everywhere except the
 * explicit safe-zone chips. `flower-battle-team-meters` and `flower-battle-team-hud-*` testids
 * no longer exist; tests must update to use the scene-level team cards.
 */
export const FlowerBattlePresenterHud = ({
  teams,
  powerUp,
  powerUpChoiceMessage,
  className = "",
  statusBanner,
  variant = "overlay",
  phaseIndicator,
  answerCounter,
  countdown,
  season,
  ...experienceHudProps
}: FlowerBattlePresenterHudProps) => {
  const { t } = useTranslation("experience_hud")
  // Teams are rendered as compact cards UNDER each plant (PlantTeamCard) in
  // the garden scene. Keeping the `teams` prop on the interface so callers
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
  const weather = weatherOf(season)
  const seasonRow = season && weather ? <FlowerBattleSeasonRow season={season} weather={weather} /> : null
  const showTopRow = Boolean(phaseIndicator || seasonRow || countdown || answerCounter)

  if (variant === "overlay") {
    return (
      <div
        data-testid="flower-battle-presenter-hud"
        data-hud-variant="overlay"
        className={`garden-top-hud relative h-full w-full bg-transparent ${className}`.trim()}
      >
        {showTopRow ? (
          <div
            data-testid="flower-battle-top-row"
            className="pointer-events-none absolute top-[var(--experience-safe-top,4.75rem)] right-[var(--experience-safe-right,0.75rem)] left-[var(--experience-safe-left,0.75rem)] z-20 grid grid-cols-2 items-start gap-2 sm:gap-3"
          >
            <div
              data-testid="flower-battle-timer-slot"
              className="pointer-events-auto col-span-2 empty:hidden"
            >
              {countdown ? <CountdownDisplay {...countdown} label={phaseIndicator ? <PhaseIndicator {...phaseIndicator} bare /> : countdown.label} /> : null}
            </div>
            <div className="pointer-events-auto flex flex-col items-start gap-2">
              {phaseIndicator && !countdown ? <PhaseIndicator {...phaseIndicator} /> : null}
              {seasonRow}
            </div>
            <div
              data-testid="flower-battle-answer-counter-slot"
              className="pointer-events-auto flex justify-end"
            >
              {answerCounter ? <AnswerCounter {...answerCounter} /> : null}
            </div>
          </div>
        ) : null}

        {mergedStatusBanner ? (
          <div
            data-testid="flower-battle-event-banner"
            className="pointer-events-auto absolute top-[calc(var(--experience-safe-top,4.75rem)+14vh)] left-1/2 z-[25] w-[min(36rem,90%)] -translate-x-1/2"
          >
            <StatusBanner {...mergedStatusBanner} />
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
      {seasonRow ? <div className="shrink-0">{seasonRow}</div> : null}
      <ExperienceHud
        {...experienceHudProps}
        phaseIndicator={phaseIndicator}
        answerCounter={answerCounter}
        countdown={countdown}
        statusBanner={mergedStatusBanner}
        className="shrink-0"
      />
    </div>
  )
}
