import { BONUS_MAX, type AchievementId } from "@razzoozle/common/achievements"
import AchievementBadge from "@razzoozle/web/features/game/achievements/AchievementBadge"
import { fieldLabel } from "../../console/formStyles"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import NumberInput from "@razzoozle/web/components/NumberInput"
import { type AchievementTier } from "@razzoozle/web/features/game/utils/achievements"
import {
  ROW_COLUMNS,
  type RowState,
} from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/types"
import { useState } from "react"
import { useTranslation } from "react-i18next"

// ---------------------------------------------------------------------------
// Achievement editor: one line per trophy from 1024 px, stacked below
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
  const { t, i18n } = useTranslation()
  const hasThreshold =
    thresholdUnit !== undefined &&
    thresholdMin !== undefined &&
    thresholdMax !== undefined

  // The server counts in milliseconds, the manager reads and types seconds.
  const isMs = thresholdUnit === "ms"
  const scale = isMs ? 1000 : 1
  const ThresholdInput = isMs ? Input : NumberInput
  const showThreshold = (value: number): string =>
    isMs
      ? new Intl.NumberFormat(i18n.language, {
          useGrouping: false,
          maximumFractionDigits: 3,
        }).format(value / scale)
      : String(value)

  // What is being typed, plus the value from before, so that the field can be
  // cleared and retyped without the text snapping to a limit.
  const [draft, setDraft] = useState<{ text: string; before: number } | null>(null)

  const nameId = `ach-name-${id}`
  const descId = `ach-desc-${id}`
  const threshId = `ach-thresh-${id}`
  const bonusId = `ach-bonus-${id}`
  const shownName = state.name || defaultName

  // Translate unit if it's an i18n key, otherwise render as-is
  const getUnitDisplay = (unit?: string): string => {
    if (!unit) return ""
    if (unit === "places") return t("manager:achievementsConfig.unitPlaces")
    if (unit === "points") return t("manager:achievementsConfig.unitPoints")
    if (unit === "ms") return "s"
    return unit // "%", "×" render as-is
  }

  // A switched-off trophy stays editable and legible, only quieter.
  const dimmed = state.enabled ? "" : "bg-surface-2 text-ink-subtle"
  const inputClass = `w-full placeholder:text-ink-subtle ${dimmed}`
  // The column header replaces the visible labels on the single line.
  const labelClass = `${fieldLabel} lg:sr-only`

  return (
    <div
      role="group"
      aria-label={shownName}
      className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-4 rounded-theme p-4 outline-1 -outline-offset-1 outline-line ${ROW_COLUMNS} lg:rounded-none lg:border-b lg:border-line lg:px-2 lg:py-2 lg:outline-0 ${
        state.enabled ? "bg-surface" : "bg-surface-2"
      }`}
    >
      <div className="col-start-1 row-start-1">
        <AchievementBadge id={id} tier={tier} size="sm" threshold={state.threshold} locked={!state.enabled} />
      </div>
      <div className="col-start-2 row-start-1 min-w-0 lg:hidden">
        <p className="text-base font-semibold wrap-anywhere hyphens-auto text-ink">
          {shownName}
        </p>
        <p className="text-xs leading-snug text-ink-subtle">
          {state.description || defaultDesc}
        </p>
      </div>

      <div className="col-span-3 min-w-0 space-y-1 lg:col-span-1 lg:col-start-2 lg:row-start-1">
        <label htmlFor={nameId} className={labelClass}>
          {t("manager:achievementsConfig.name")}
        </label>
        <Input
          id={nameId}
          className={inputClass}
          placeholder={defaultName}
          value={state.name}
          onChange={(e) => onChange(id, { name: e.target.value })}
        />
      </div>
      <div className="col-span-3 min-w-0 space-y-1 lg:col-span-1 lg:col-start-3 lg:row-start-1">
        <label htmlFor={descId} className={labelClass}>
          {t("manager:achievementsConfig.description")}
        </label>
        <Input
          id={descId}
          className={inputClass}
          placeholder={defaultDesc || "—"}
          value={state.description}
          onChange={(e) => onChange(id, { description: e.target.value })}
        />
      </div>

      {/* Threshold + explanation of what the value controls */}
      {hasThreshold && state.threshold !== null && (
        <div className="col-span-3 min-w-0 space-y-1 lg:col-span-1 lg:col-start-4 lg:row-start-1 lg:space-y-0">
          <label htmlFor={threshId} className={labelClass}>
            {t("manager:trophies.from")}
          </label>
          <div className="flex items-center gap-2">
            <ThresholdInput
              id={threshId}
              {...(isMs
                ? { inputMode: "decimal" as const }
                : { min: thresholdMin, max: thresholdMax })}
              className={`${inputClass} min-w-0 max-w-28 tabular-nums`}
              aria-describedby={thresholdHint ? `${threshId}-hint` : undefined}
              title={thresholdHint}
              value={draft?.text ?? showThreshold(state.threshold)}
              onChange={(e) => {
                const text = e.target.value
                const before = draft?.before ?? state.threshold!
                setDraft({ text, before })
                // Committed at once so that saving is possible while typing;
                // the server takes whole numbers only.
                const raw = Number(text.replace(",", "."))
                onChange(id, {
                  threshold:
                    text.trim() === "" || Number.isNaN(raw)
                      ? before
                      : Math.min(
                          Math.max(Math.round(raw * scale), thresholdMin!),
                          thresholdMax!,
                        ),
                })
              }}
              // Shows the committed (rounded, clamped) value again.
              onBlur={() => setDraft(null)}
            />
            <span className="shrink-0 text-xs font-medium text-ink-subtle">
              {getUnitDisplay(thresholdUnit)}
            </span>
          </div>
          {thresholdHint && (
            <p id={`${threshId}-hint`} className="text-xs text-ink-subtle lg:sr-only">
              {thresholdHint}
            </p>
          )}
        </div>
      )}

      {/* Bonus points awarded when the badge unlocks — shown for every badge */}
      <div className="col-span-3 min-w-0 space-y-1 lg:col-span-1 lg:col-start-5 lg:row-start-1">
        <label htmlFor={bonusId} className={labelClass}>
          {t("manager:achievementsConfig.bonus")}
        </label>
        <NumberInput
          id={bonusId}
          min={0}
          max={BONUS_MAX}
          className={`${inputClass} max-w-28 tabular-nums`}
          value={state.bonus}
          onChange={(e) => {
            const raw = Number(e.target.value)
            if (!Number.isNaN(raw)) {
              onChange(id, {
                bonus: Math.min(Math.max(Math.round(raw), 0), BONUS_MAX),
              })
            }
          }}
        />
      </div>

      <Button
        variant="ghost"
        size="icon"
        type="button"
        role="switch"
        aria-checked={state.enabled}
        aria-label={t("manager:achievementsConfig.enabled")}
        onClick={() => onChange(id, { enabled: !state.enabled })}
        className="col-start-3 row-start-1 w-12 justify-self-end lg:col-start-6"
      >
        <span
          aria-hidden="true"
          className={`relative inline-flex h-7 w-12 items-center rounded-sm transition-colors ${
            state.enabled ? "bg-brand-primary" : "bg-surface-5"
          }`}
        >
          <span
            className={`inline-block size-5 rounded-xs bg-surface transition-transform ${
              state.enabled ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </span>
      </Button>
    </div>
  )
}

export default BadgeRow
