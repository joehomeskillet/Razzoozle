import { BONUS_MAX, type AchievementId } from "@razzoozle/common/achievements"
import AchievementMedal from "@razzoozle/web/features/game/components/AchievementMedal"
import { fieldLabel } from "../../console/formStyles"
import Button from "@razzoozle/web/components/Button"
import Input, { fieldClasses } from "@razzoozle/web/components/Input"
import NumberInput from "@razzoozle/web/components/NumberInput"
import { type AchievementTier } from "@razzoozle/web/features/game/utils/achievements"
import { type RowState } from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/types"
import { useState } from "react"
import { useTranslation } from "react-i18next"

// ---------------------------------------------------------------------------
// Achievement badge editor card
// ---------------------------------------------------------------------------

interface BadgeRowProps {
  id: AchievementId
  tier: AchievementTier
  state: RowState
  defaultName: string
  defaultDesc: string
  thresholdUnit?: string
  thresholdMin?: number
  thresholdMax?: number
  thresholdHint?: string
  onChange: (id: AchievementId, patch: Partial<RowState>) => void
}

const BadgeRow = ({
  id,
  tier,
  state,
  defaultName,
  defaultDesc,
  thresholdUnit,
  thresholdMin,
  thresholdMax,
  thresholdHint,
  onChange,
}: BadgeRowProps) => {
  const { t } = useTranslation()
  const hasThreshold =
    thresholdUnit !== undefined &&
    thresholdMin !== undefined &&
    thresholdMax !== undefined

  // Draft string for the threshold input so the user can clear it while editing
  // (an empty string) without it snapping to min. Coerced + clamped on blur.
  const [thresholdDraft, setThresholdDraft] = useState<string | null>(null)

  const nameId = `ach-name-${id}`
  const descId = `ach-desc-${id}`
  const threshId = `ach-thresh-${id}`
  const bonusId = `ach-bonus-${id}`

  // Translate unit if it's an i18n key, otherwise render as-is
  const getUnitDisplay = (unit?: string): string => {
    if (!unit) return ""
    if (unit === "places") return t("manager:achievementsConfig.unitPlaces")
    if (unit === "points") return t("manager:achievementsConfig.unitPoints")
    return unit // "%", "×", "ms" etc. render as-is
  }

  return (
    <div
      className={`rounded-theme p-4 outline-1 -outline-offset-1 outline-line transition-colors duration-150 ${
        state.enabled ? "bg-surface" : "bg-surface-2"
      }`}
    >
      {/* Header: medal + name/description + enable toggle */}
      <div className="flex items-center gap-2">
        <AchievementMedal id={id} tier={tier} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold wrap-anywhere hyphens-auto text-ink">
            {defaultName}
          </p>
          <p className="text-xs leading-snug text-[var(--ink-subtle)]">{defaultDesc}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          role="switch"
          aria-checked={state.enabled}
          aria-label={t("manager:achievementsConfig.enabled")}
          onClick={() => onChange(id, { enabled: !state.enabled })}
          className="w-12 shrink-0"
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
              state.enabled ? "bg-brand-primary" : "bg-surface-5"
            }`}
          >
            <span
              className={`inline-block size-5 rounded-full bg-surface shadow transition-transform ${
                state.enabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </span>
        </Button>
      </div>

      {/* Compact name + description override inputs */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <label htmlFor={nameId} className={fieldLabel}>
            {t("manager:achievementsConfig.name")}
          </label>
          <Input
            id={nameId}
            className="w-full"
            placeholder={defaultName}
            value={state.name}
            onChange={(e) => onChange(id, { name: e.target.value })}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor={descId} className={fieldLabel}>
            {t("manager:achievementsConfig.description")}
          </label>
          <textarea
            id={descId}
            rows={2}
            className={`${fieldClasses} block w-full resize-y px-3 placeholder:font-normal`}
            placeholder={defaultDesc || "—"}
            value={state.description}
            onChange={(e) => onChange(id, { description: e.target.value })}
          />
        </div>
      </div>

      {/* Threshold + explanation of what the value controls */}
      {hasThreshold && state.threshold !== null && (
        <div className="mt-4">
          <div className="flex items-center gap-2">
            <NumberInput
              id={threshId}
              min={thresholdMin}
              max={thresholdMax}
              className="max-w-28 tabular-nums"
              aria-label={
                thresholdHint ?? t("manager:achievementsConfig.threshold")
              }
              value={thresholdDraft ?? String(state.threshold)}
              onChange={(e) => {
                // Keep whatever the user types (including an empty string) in the
                // draft; only commit/clamp on blur so clearing the field works.
                setThresholdDraft(e.target.value)
              }}
              onBlur={() => {
                if (thresholdDraft === null) {
                  return
                }
                const raw = Number(thresholdDraft)
                if (thresholdDraft.trim() !== "" && !Number.isNaN(raw)) {
                  onChange(id, {
                    threshold: Math.min(
                      Math.max(raw, thresholdMin!),
                      thresholdMax!,
                    ),
                  })
                }
                // Reset the draft so the committed (clamped) value shows.
                setThresholdDraft(null)
              }}
            />
            <span className="text-xs font-medium text-[var(--ink-subtle)]">
              {getUnitDisplay(thresholdUnit)}
            </span>
          </div>
          {thresholdHint && (
            <p className="mt-1 text-xs text-[var(--ink-subtle)]">{thresholdHint}</p>
          )}
        </div>
      )}

      {/* Bonus points awarded when the badge unlocks — shown for every badge */}
      <div className="mt-4">
        <div className="flex items-center gap-2">
          <NumberInput
            id={bonusId}
            min={0}
            max={BONUS_MAX}
            className="max-w-28 tabular-nums"
            aria-label={t("manager:achievementsConfig.bonus")}
            value={state.bonus}
            onChange={(e) => {
              const raw = Number(e.target.value)
              if (!Number.isNaN(raw)) {
                onChange(id, {
                  bonus: Math.min(Math.max(raw, 0), BONUS_MAX),
                })
              }
            }}
          />
          <span className="text-xs font-medium text-[var(--ink-subtle)]">
            {t("manager:achievementsConfig.bonus")}
          </span>
        </div>
        <p className="mt-1 text-xs text-[var(--ink-subtle)]">
          {t("manager:achievementsConfig.bonusHint")}
        </p>
      </div>
    </div>
  )
}

export default BadgeRow
