/**
 * PlantTeamCard — kompakte weisse Teamkarte direkt unter einer Pflanze
 * (FB-HUD4 / SDD-Gartenkorrektur). Eine Karte pro aktivem Team, niemals
 * global am Viewport verankert, niemals fix pro Teamfarbe positioniert.
 *
 * Daten kommen ausschliesslich aus dem autoritativen Spielzustand
 * (`FlowerBattleTeamState`): keine Mock-Werte, keine festen Pixelpositionen.
 *
 * Layout: Element fliesst im Grid seines `PlantTeamSlot`. Layout, Skalierung
 * und Bewegung folgen dem Slot; ein `isolation: isolate` am Slot-Ancestor
 * reicht, damit der z-Index der Karte sich an ihrem Container orientiert.
 */

import { Bug, CloudRain, Sun, Umbrella, type LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { TEAMS, type Team } from "@razzoozle/common/constants"
import { getThemeTokenCssVar } from "@razzoozle/common/theme-tokens"
import { teamDot, teamKeyFromName } from "@razzoozle/web/features/game/utils/teams"

import type {
  FlowerBattleActiveEffect,
  FlowerBattleTeamState,
} from "./flower-battle-scene.types"

/** Maximale Wachstumsstufen (Spielziel). Spiegel `teamHud.METER_GROWTH_SEGMENTS`. */
export const PLANT_TEAM_CARD_MAX_GROWTH = 10
/** Maximale Sonnenpunkte (Spielziel). Spiegel `teamHud.METER_SUN_SEGMENTS`. */
export const PLANT_TEAM_CARD_MAX_SUN = 3

/**
 * Kanonische Anzeige-Reihenfolge der Effekt-Icons — stabil, unabhaengig von
 * der Wire-Reihenfolge in `FlowerBattleTeamState.effects`. `fertilizer` ist
 * ein Instant-Effekt ohne persistenten Status und taucht daher nie in
 * `effects` auf (gleiche Abgrenzung wie in FlowerPowerupStatusIcons).
 */
const EFFECT_ICON_ORDER: readonly FlowerBattleActiveEffect[] = [
  "umbrella_shield",
  "acid_rain",
  "locust_swarm",
  "sunbeam",
]

interface EffectIconMeta {
  Icon: LucideIcon
  i18nKey: string
  defaultValue: string
  testId: string
}

/**
 * Icon + zugaenglicher Name je Effekt — je Effekt konstant. Bewusst ohne
 * Farbcodierung: spiegelt die neutrale Statusdarstellung, die
 * FlowerPowerupStatusIcons fuer dieselben Effekte bereits verwendet
 * (Unterscheidung per Icon + Name, nicht per Farbe).
 */
const EFFECT_ICON_META: Record<FlowerBattleActiveEffect, EffectIconMeta> = {
  umbrella_shield: {
    Icon: Umbrella,
    i18nKey: "flowerBattlePresenter.effect.umbrellaShield",
    defaultValue: "Schutz aktiv",
    testId: "plant-team-card-effect-umbrella-shield",
  },
  acid_rain: {
    Icon: CloudRain,
    i18nKey: "flowerBattlePresenter.effect.acidRain",
    defaultValue: "Nächstes Wachstum −1",
    testId: "plant-team-card-effect-acid-rain",
  },
  locust_swarm: {
    Icon: Bug,
    i18nKey: "flowerBattlePresenter.effect.locustSwarm",
    defaultValue: "Kein Wachstum diese Runde",
    testId: "plant-team-card-effect-locust-swarm",
  },
  sunbeam: {
    Icon: Sun,
    i18nKey: "flowerBattlePresenter.effect.sunbeam",
    defaultValue: "Sonnenstrahl aktiv",
    testId: "plant-team-card-effect-sunbeam",
  },
}

/**
 * Normalisiert die Effektliste: unbekannte Werte werden verworfen (defensiv,
 * spiegelt `normalizeEffectKinds` in FlowerBattlePlayerStatus), Duplikate
 * entfernt, feste Anzeige-Reihenfolge statt Wire-Reihenfolge.
 */
const safeActiveEffects = (
  effects: readonly FlowerBattleActiveEffect[] | undefined | null,
): FlowerBattleActiveEffect[] => {
  if (!Array.isArray(effects)) return []
  const present = new Set(effects.filter((effect) => effect in EFFECT_ICON_META))
  return EFFECT_ICON_ORDER.filter((effect) => present.has(effect))
}

export interface PlantTeamCardProps {
  /**
   * Teamname (zugleich stabiler Team-Identifier, kein eigener id-Feld). Der
   * Server sendet hier die Team-ID (`red`, …); sichtbar wird sie uebersetzt.
   */
  teamName: string
  /** Team-Key fuer die Farbe (`red` / `blue` / `green` / `yellow`). */
  teamKey: string
  /** Aktuelle Wachstumsstufe 0..PLANT_TEAM_CARD_MAX_GROWTH. */
  growthStage: number
  /** Aktuelle Sonnenpunkte. */
  sunPoints: number
  sunPointsTarget?: number
  /**
   * Aktuell aktive Buffs/Debuffs auf diesem Team
   * (`FlowerBattleTeamState.effects`). Optional mit Default `[]`, damit
   * bestehende Aufrufer ohne Effekt-Daten unveraendert lauffaehig bleiben.
   */
  effects?: FlowerBattleActiveEffect[]
}

const resolveTeamKey = (teamKey: string): Team => {
  if ((TEAMS as readonly string[]).includes(teamKey)) {
    return teamKey as Team
  }
  return TEAMS[0]
}

const clampToRange = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

const safeGrowth = (value: number | undefined | null): number =>
  clampToRange(Math.floor(value ?? 0), 0, PLANT_TEAM_CARD_MAX_GROWTH)

const growthTargetOf = (value: number | undefined | null): number => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return PLANT_TEAM_CARD_MAX_GROWTH
  }
  return clampToRange(Math.floor(value), 1, PLANT_TEAM_CARD_MAX_GROWTH)
}

/**
 * Stellt sicher, dass der Teamname nicht das Layout zerstoert. Sehr lange
 * Namen werden via `truncate` (CSS-ellipsis) gekuerzt; ein `title`-Attribut
 * laesst den vollen Namen via Tooltip / Screen-Reader erscheinen.
 */
const trimDisplayName = (name: string): string => {
  if (typeof name !== "string") return ""
  return name.trim()
}

/**
 * PlantTeamCard — eine Karte pro aktivem Team. Wird ausschliesslich im
 * `PlantTeamSlot` platziert; keine Viewport-Verankerung, keine festen
 * `left`/`right`-Werte pro Teamfarbe. Reagiert auf das Grid des Slots.
 */
export const PlantTeamCard = ({
  teamName,
  teamKey,
  growthStage,
  sunPoints,
  sunPointsTarget = PLANT_TEAM_CARD_MAX_SUN,
  effects,
}: PlantTeamCardProps) => {
  const { t } = useTranslation("experience_hud")

  const safeKey = resolveTeamKey(teamKey)
  const dotClass = teamDot(safeKey) ?? "bg-team-red"
  const rawName = trimDisplayName(teamName)
  const displayName = (TEAMS as readonly string[]).includes(rawName)
    ? t(`game:teams.${rawName}`, { defaultValue: rawName })
    : rawName
  const safeStage = safeGrowth(growthStage)
  const safeStageTarget = growthTargetOf(PLANT_TEAM_CARD_MAX_GROWTH)
  const safeSunPoints = clampToRange(Math.floor(sunPoints), 0, sunPointsTarget)
  const sunPercent = sunPointsTarget > 0
    ? Math.round((safeSunPoints / sunPointsTarget) * 100)
    : null
  const growthPercent = clampToRange(
    Math.round((safeStage / safeStageTarget) * 100),
    0,
    100,
  )

  // Effekt-Icon-Reihe: feste Anzeige-Reihenfolge, unbekannte Werte verworfen.
  const activeEffects = safeActiveEffects(effects)
  const effectLabels = activeEffects.map((effect) =>
    t(EFFECT_ICON_META[effect].i18nKey, {
      defaultValue: EFFECT_ICON_META[effect].defaultValue,
    }),
  )
  // Ein sr-only-Satz nennt die aktiven Effekte in Worten, zusaetzlich zum
  // zugaenglichen Namen jedes einzelnen Icons weiter unten. Bei 0 aktiven
  // Effekten bleibt der Satz weg (nichts zu berichten) — die Icon-Reihe
  // selbst bleibt trotzdem gemountet (feste Hoehe, siehe unten).
  const effectsSummary =
    effectLabels.length > 0
      ? t("flowerBattlePresenter.plantCard.effectsSummary", {
          effects: effectLabels.join(", "),
          defaultValue: `Aktive Effekte: {{effects}}`,
        })
      : null

  return (
    <div
      data-testid="plant-team-card"
      data-team-key={safeKey}
      data-team-name={rawName}
      role="group"
      aria-label={t(sunPercent === null
        ? "flowerBattlePresenter.plantCard.ariaLabelWithoutSun"
        : "flowerBattlePresenter.plantCard.ariaLabel", {
        name: displayName,
        stage: safeStage,
        target: safeStageTarget,
        percent: sunPercent,
        defaultValue: sunPercent === null
          ? "Team {{name}} — Stufe {{stage}} von {{target}}"
          : "Team {{name}} — Stufe {{stage}} von {{target}}, Sonnenpunkte {{percent}} Prozent",
      })}
      className="plant-team-card relative isolate w-full min-w-0 rounded-theme bg-surface-cream px-3 py-2.5 text-ink"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          data-testid="plant-team-card-dot"
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`}
        />
        <span
          className="min-w-0 flex-1 truncate text-sm font-semibold lg:text-stage-label lg:leading-tight"
          title={displayName}
        >
          {displayName}
        </span>
        <span className="shrink-0 text-sm font-bold tabular-nums lg:text-stage-label lg:leading-tight">
          {`${safeStage}/${safeStageTarget}`}
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={safeStageTarget}
        aria-valuenow={safeStage}
        aria-valuetext={t(sunPercent === null
          ? "flowerBattlePresenter.plantCard.progressAriaWithoutSun"
          : "flowerBattlePresenter.plantCard.progressAria", {
          stage: safeStage,
          target: safeStageTarget,
          percent: sunPercent,
          defaultValue: sunPercent === null
            ? "Wachstum {{stage}} von {{target}}"
            : "Wachstum {{stage}} von {{target}}, Sonnenpunkte {{percent}} Prozent",
        })}
        data-testid="plant-team-card-progress"
        data-progress-percent={growthPercent}
        data-sun-percent={sunPercent}
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full 2xl:h-2.5"
        style={{ backgroundColor: getThemeTokenCssVar("--surface-muted") }}
      >
        <div
          aria-hidden="true"
          className={`h-full rounded-full ${dotClass}`}
          style={{ width: `${growthPercent}%` }}
        />
      </div>

      {/*
       * Aktive Buffs/Debuffs. Der Wrapper bleibt IMMER gemountet (feste
       * Mindesthoehe `min-h-5`), auch ohne aktive Effekte — so springt die
       * Karte nicht, wenn Effekte kommen oder gehen. `flex-wrap` erlaubt bei
       * Bedarf eine zweite Zeile (max. 3 Icons, in der schmalsten Kartenbreite
       * praktisch nie noetig). Reine Statusanzeige (role="status"), keine
       * interaktive Steuerung.
       */}
      <div
        data-testid="plant-team-card-effects"
        role="status"
        aria-live="polite"
        className="mt-1 flex min-h-5 min-w-0 flex-wrap items-center gap-1.5"
      >
        {effectsSummary ? <span className="sr-only">{effectsSummary}</span> : null}
        {activeEffects.map((effect, index) => {
          const meta = EFFECT_ICON_META[effect]
          const Icon = meta.Icon
          return (
            <span
              key={effect}
              role="img"
              aria-label={effectLabels[index]}
              data-testid={meta.testId}
              data-effect-kind={effect}
              className="inline-flex shrink-0 items-center justify-center text-ink-subtle"
            >
              <Icon aria-hidden="true" className="size-3.5 2xl:size-5" />
            </span>
          )
        })}
      </div>

      {sunPercent !== null && (
        <div className="mt-1 flex min-w-0 items-center justify-between gap-1 text-xs lg:text-stage-label lg:leading-tight">
          <span className="min-w-0 truncate text-ink-muted">
            {t("flowerBattlePresenter.sunPoints.label", {
              defaultValue: "Sonnenpunkte",
            })}
          </span>
          <span
            aria-hidden="true"
            className="shrink-0 font-semibold tabular-nums"
          >
            {`${sunPercent} %`}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * Convenience-Selector: leitet die Karten-Props aus dem vollen
 * `FlowerBattleTeamState` ab, ohne dass der Aufrufer Mapping-Code wiederholen
 * muss. Bleibt rein (kein Store-Zugriff, keine Side-Effects) und ist daher
 * trivial in Unit-Tests einsetzbar.
 *
 * `teamKey` is derived from `team.name` (keyword match + stable hash
 * fallback) so the colour always reflects the team's identity, never
 * its array position. The `index` argument is kept for API stability
 * with call sites that already pass a slot index.
 */
export const plantTeamCardPropsFromTeam = (
  team: FlowerBattleTeamState,
  _index: number,
): PlantTeamCardProps => {
  const teamKey = teamKeyFromName(team.name)
  return {
    teamName: team.name,
    teamKey,
    growthStage: team.growthStage,
    sunPoints: team.sunPoints,
    sunPointsTarget: team.sunPointsTarget,
    effects: team.effects,
  }
}
