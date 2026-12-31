/**
 * TrophyGallery — shows all achievements grouped by tier.
 * Unlocked trophies show their tier colour and count. Open trophies use the
 * grey artwork. Disabled achievements
 * (manager config) are hidden entirely.
 * The standalone page uses the collected/open list when it supplies a back link.
 * Reads the {id: count} map persisted by Result.tsx in localStorage.
 * Prefers server-provided name/description overrides when available.
 */

import type { MergedAchievement } from "@razzoozle/common/achievements"
import Button, { buttonClass } from "@razzoozle/web/components/Button"
import AchievementBadge from "@razzoozle/web/features/game/achievements/AchievementBadge"
import { FitText } from "@razzoozle/web/features/game/phone/FitText"
import { PhoneFigure } from "@razzoozle/web/features/game/phone/PhoneFigure"
import {
  ACHIEVEMENT_META,
  TIER_GRADIENT,
  TIER_INDEX,
  TIER_TEXT,
  TIER_ORDER,
  getAchievementDisplay,
  loadAchievementMeta,
  trophyCardClass,
  type AchievementMeta,
  type AchievementTier,
} from "@razzoozle/web/features/game/utils/achievements"
import clsx from "clsx"
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { trophyName } from "@razzoozle/web/features/game/utils/trophyName"
import { useTranslation } from "react-i18next"

// ─── localStorage helpers ─────────────────────────────────────────────────────

const LS_KEY = "rahoot_achievements"

export function readStoredAchievements(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LS_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

const COUNT_PILL =
  "rounded-sm border-2 border-hairline bg-surface px-1.75 py-0.25 text-xs font-semibold tabular-nums text-field-ink/70"

const TROPHY_ACCENT = {
  "--field-bg": "var(--color-accent)",
  "--field-fg": "var(--accent-contrast-text)",
} as CSSProperties

// ─── Tier section ─────────────────────────────────────────────────────────────

interface TierSectionProps {
  tier: AchievementTier
  metas: AchievementMeta[]
  counts: Record<string, number>
  mergedList: MergedAchievement[]
}

const TierSection = ({ tier, metas, counts, mergedList }: TierSectionProps) => {
  const { t, i18n } = useTranslation()

  // Keep only enabled badges (treat absent merged entry as enabled)
  const visibleMetas = metas.filter((meta) => {
    const merged = mergedList.find((m) => m.id === meta.id)
    return merged === undefined || merged.enabled
  })

  if (visibleMetas.length === 0) return null

  const enabledCount = visibleMetas.length
  const unlockedCount = visibleMetas.filter((m) => (counts[m.id] ?? 0) > 0).length

  return (
    <section aria-label={t(`game:tier.${tier}`)} className="space-y-3">
      {/* Tier header pill */}
      <div className="flex items-center gap-2">
        <h3
          className={clsx(
            "inline-block rounded-sm px-3 py-0.5 text-xs font-semibold",
            TIER_GRADIENT[tier],
            TIER_TEXT[tier],
          )}
        >
          {t(`game:tier.${tier}`)}
        </h3>
        <span className={COUNT_PILL}>
          {unlockedCount} / {enabledCount}
        </span>
      </div>

      {/* Badge grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {visibleMetas.map((meta) => {
          const count = counts[meta.id] ?? 0
          const unlocked = count > 0
          const merged = mergedList.find((m) => m.id === meta.id)
          const display = getAchievementDisplay(meta.id, merged, {
            name: trophyName(meta.id, merged, t, i18n.language),
            desc: t(`game:achievements.${meta.id}.desc`, { defaultValue: "" }),
          })

          return (
            <div
              key={meta.id}
              className={clsx(trophyCardClass(unlocked ? tier : undefined), "gap-2 px-2 py-4 text-xs")}
              role="group"
              aria-label={`${display.name}${unlocked ? `, ${count}×` : `, ${t("game:locked")}`}`}
            >
              <AchievementBadge
                id={meta.id}
                tier={tier}
                threshold={merged?.threshold}
                size="lg"
                label={display.name}
                locked={!unlocked}
              />

              {/* Description — says how to earn it, so it is never cut off */}
              <p className="text-center leading-snug text-field-ink/70 wrap-anywhere">
                {display.description}
              </p>

              {/* Count badge — shown when unlocked (always show ×count) */}
              {unlocked && (
                <span
                  className="text-field-ink absolute top-2 right-2 rounded-sm bg-surface px-1.5 py-0.5 text-xs font-bold tabular-nums"
                  aria-hidden
                >
                  ×{count}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

// ─── Gallery ─────────────────────────────────────────────────────────────────

const TrophyGallery = ({ back }: { back?: ReactNode }) => {
  const { t, i18n } = useTranslation()
  // Read before the first paint. An effect would flash the empty sentence.
  const [counts] = useState(readStoredAchievements)
  const [mergedList, setMergedList] = useState<MergedAchievement[]>([])
  const [open, setOpen] = useState(false)
  const focusHeading = useRef(false)

  useEffect(() => {
    if (!focusHeading.current) return
    document.getElementById("trophies-heading")?.focus()
    focusHeading.current = false
  }, [open])

  useEffect(() => {
    loadAchievementMeta().then((list) => {
      if (list.length > 0) setMergedList(list)
    })
  }, [])

  // An older server may still list retired trophies, so only known ids count.
  const enabledIds = new Set(
    Object.keys(ACHIEVEMENT_META).filter(
      (id) => mergedList.find((m) => m.id === id)?.enabled ?? true,
    ),
  )

  const totalUnlocked = Object.entries(counts).reduce(
    (sum, [id, c]) => sum + (c > 0 && enabledIds.has(id) ? 1 : 0),
    0,
  )

  if (back) {
    const remaining = enabledIds.size - totalUnlocked
    const showingOpen = open && remaining > 0
    const hasCollection = totalUnlocked > 0
    const number = new Intl.NumberFormat(i18n.language.startsWith("de") ? "de-CH" : i18n.language)
    const format = (value: number) => number.format(value).replaceAll("'", "’")
    const rows = Object.values(ACHIEVEMENT_META)
      .filter(({ id }) => {
        const earned = (counts[id] ?? 0) > 0
        return enabledIds.has(id) && (showingOpen ? !earned : earned)
      })
      .sort((a, b) => TIER_INDEX[b.tier] - TIER_INDEX[a.tier])
    const changeList = (showOpen: boolean) => {
      focusHeading.current = true
      setOpen(showOpen)
    }
    let title: string
    let emphasis: string | undefined
    if (showingOpen) {
      title = t("game:phone.trophies.remaining", { count: remaining, value: format(remaining) })
    } else if (!hasCollection) {
      title = t("game:phone.trophies.empty")
    } else if (remaining > 0) {
      title = t("game:phone.trophies.collected")
      emphasis = format(totalUnlocked)
    } else {
      title = t("game:phone.trophies.all")
      emphasis = t("game:phone.trophies.allEmphasis")
    }

    return (
      <section
        aria-labelledby="trophies-heading"
        className="phone-board relative"
        style={{
          "--phone-edge": emphasis ? "40%" : "auto",
          "--field-bg": "var(--surface)",
          "--field-fg": "var(--ink)",
        } as CSSProperties}
        data-phone-board
      >
        <div className="phone-board-fields">
          <header className={clsx("phone-board-above", !emphasis && "pb-3")} style={showingOpen ? undefined : TROPHY_ACCENT}>
            <h1
              id="trophies-heading"
              data-skip-target
              tabIndex={-1}
              className={clsx("phone-word wrap-anywhere", emphasis && "flex flex-1 flex-col justify-between gap-2")}
            >
              {title}
              {emphasis && <> <FitText text={emphasis} max={180} className="font-extrabold leading-none" /></>}
            </h1>
            {!showingOpen && !hasCollection && (
              <p className="phone-text">{t("game:phone.trophies.emptyHint")}</p>
            )}
          </header>

          <div
            key={String(showingOpen)}
            role={rows.length ? "region" : undefined}
            aria-labelledby={rows.length ? "trophies-heading" : undefined}
            tabIndex={rows.length ? 0 : undefined}
            className="phone-board-below touch-pan-y touch-pinch-zoom"
          >
            {rows.length > 0 && (
              <ul role="list" className="phone-bleed">
                {rows.map(({ id }) => {
                  const merged = mergedList.find((item) => item.id === id)
                  return (
                    <li
                      key={id}
                      data-testid="trophy-row"
                      // Its line lies 1px over the row above, so that no text moves for the 2px.
                      className="relative flex items-center gap-x-2 border-t-2 border-ink pl-5 not-first:-mt-px last:border-b-2"
                    >
                      <span className="phone-row min-w-0 flex-1 py-3 wrap-anywhere">
                        {trophyName(id, merged, t, i18n.language)}
                        {showingOpen && <span className="sr-only">, {t("game:locked")}</span>}
                      </span>
                      {!showingOpen && (
                        <b className="phone-text max-w-28 text-right wrap-anywhere tabular-nums">
                          {t("game:phone.trophies.earned", { count: counts[id], value: format(counts[id]) })}
                        </b>
                      )}
                      <AchievementBadge id={id} size="row" threshold={merged?.threshold} locked={showingOpen} />
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <footer className="phone-board-bar" data-phone-bar>
            {showingOpen ? (
              <Button type="button" variant="ghost" className="min-w-11 px-0 text-ink underline underline-offset-4" onClick={() => changeList(false)}>
                {t("common:back")}
              </Button>
            ) : back}
            {showingOpen || remaining === 0 ? (
              <a href="/" className={buttonClass("primary", "lg", "phone-button px-3 leading-tight")}>{t("game:finalResults.newGame")}</a>
            ) : (
              <Button type="button" size="lg" className="phone-button px-3 leading-tight" data-testid="trophies-open" onClick={() => changeList(true)}>
                {t("game:phone.trophies.showOpen")}
              </Button>
            )}
          </footer>
        </div>
        {emphasis && <PhoneFigure name="trophies" />}
        {!showingOpen && !hasCollection && <PhoneFigure name="empty" />}
      </section>
    )
  }

  // Group metas by tier
  const byTier: Record<AchievementTier, AchievementMeta[]> = {
    bronze: [],
    silver: [],
    gold: [],
    diamant: [],
  }
  for (const meta of Object.values(ACHIEVEMENT_META)) {
    byTier[meta.tier].push(meta)
  }

  return (
    <section
      aria-label={t("join:achievements.gallery.title", "Trophäen")}
      className="mx-auto w-full max-w-3xl space-y-8 py-6"
    >
      <header className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-2xl font-bold text-field-ink">
          {t("join:achievements.gallery.title", "Trophäen")}
        </h2>
        <span className={COUNT_PILL}>
          {totalUnlocked} / {enabledIds.size}
        </span>
      </header>

      {totalUnlocked === 0 && (
        <p className="text-sm text-field-ink/70">
          {t(
            "game:achievements.gallery.empty",
            "Noch keine Trophäen — spiel eine Runde, um deine erste zu verdienen.",
          )}
        </p>
      )}

      {/* Tiers from lowest to highest; disabled badges are hidden inside TierSection */}
      {TIER_ORDER.map((tier) => (
        <TierSection
          key={tier}
          tier={tier}
          metas={byTier[tier]}
          counts={counts}
          mergedList={mergedList}
        />
      ))}
    </section>
  )
}

export default TrophyGallery
