import {
  ACHIEVEMENTS_REGISTRY,
  TIER_BONUS_DEFAULT,
  type AchievementId,
} from "@razzoozle/common/achievements"
import { EVENTS } from "@razzoozle/common/constants"
import { TIER_ORDER } from "@razzoozle/web/features/game/utils/achievements"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import BadgeRow from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/BadgeRow"
import TierHeader from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/TierHeader"
import {
  EMPTY_ROW,
  type LocalState,
  type RowState,
} from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/types"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import {
  resetTriggerFromClick,
  restoreResetFocus,
} from "@razzoozle/web/features/manager/components/configurations/ConfigSkeleton"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import { AnimatePresence, useReducedMotion } from "motion/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const ACHIEVEMENTS_SAVE_TOAST_ID = "achievements-config-save"

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * ConfigAchievements — manager tab to enable/disable badges and edit their
 * names, descriptions, and numeric thresholds. Initial values come from
 * useConfig().achievements (server-merged). Emits SET_ACHIEVEMENTS_CONFIG
 * with the full current state on save. "Auf Standard zurücksetzen" asks for
 * confirmation, then resets all rows to registry defaults and emits that.
 */
const ConfigAchievements = () => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  const config = useConfig()
  const reduced = useReducedMotion() ?? false

  // Build initial local state from server config or ACHIEVEMENTS_REGISTRY defaults
  const buildInitial = useCallback((): LocalState => {
    const result = {} as LocalState
    for (const entry of ACHIEVEMENTS_REGISTRY) {
      const served = config.achievements?.find((a) => a.id === entry.id)
      const thresholdDef = "threshold" in entry ? entry.threshold : undefined
      result[entry.id as AchievementId] = {
        enabled: served?.enabled ?? true,
        name: served?.name ?? "",
        description: served?.description ?? "",
        threshold:
          thresholdDef !== undefined
            ? (served?.threshold ?? thresholdDef.default)
            : null,
        bonus: served?.bonus ?? TIER_BONUS_DEFAULT[entry.tier],
      }
    }
    return result
  }, [config.achievements])

  /** Registry defaults — used by "Auf Standard zurücksetzen" */
  const buildDefaults = (): LocalState => {
    const result = {} as LocalState
    for (const entry of ACHIEVEMENTS_REGISTRY) {
      const thresholdDef = "threshold" in entry ? entry.threshold : undefined
      result[entry.id as AchievementId] = {
        enabled: true,
        name: "",
        description: "",
        threshold: thresholdDef !== undefined ? thresholdDef.default : null,
        bonus: TIER_BONUS_DEFAULT[entry.tier],
      }
    }
    return result
  }

  const [local, setLocal] = useState<LocalState>(buildInitial)
  const [saved, setSaved] = useState(false)
  const [confirmingReset, setConfirmingReset] = useState(false)
  const resetTriggerRef = useRef<HTMLElement | null>(null)
  const resetDraft = useRef<{ defaults: LocalState; draft: LocalState } | null>(null)

  // Re-sync when server emits fresh config (emitConfig round-trip after save)
  useEffect(() => {
    resetDraft.current = null
    setLocal(buildInitial())
  }, [buildInitial])

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    if (message !== "errors:manager.saveFailed") return

    const reset = resetDraft.current
    resetDraft.current = null
    if (reset) {
      setLocal((current) => current === reset.defaults ? reset.draft : current)
    }
    setSaved(false)
    toast.error(t(message), { id: ACHIEVEMENTS_SAVE_TOAST_ID })
  })

  // Calculate isDirty: true if local state differs from server (buildInitial)
  const isDirty = useMemo(
    () => JSON.stringify(local) !== JSON.stringify(buildInitial()),
    [local, buildInitial]
  )

  const handleChange = (id: AchievementId, patch: Partial<RowState>) => {
    setLocal((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }))
    setSaved(false)
  }

  const buildConfigPatch = (state: LocalState) => {
    const configPatch: Record<
      string,
      {
        enabled?: boolean
        name?: string
        description?: string
        threshold?: number
        bonus?: number
      }
    > = {}
    for (const entry of ACHIEVEMENTS_REGISTRY) {
      const row = state[entry.id as AchievementId]
      configPatch[entry.id] = {
        enabled: row.enabled,
        name: row.name || undefined,
        description: row.description || undefined,
        threshold: row.threshold !== null ? row.threshold : undefined,
        bonus: row.bonus,
      }
    }
    return configPatch
  }

  const handleSave = () => {
    socket.emit(EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG, {
      config: buildConfigPatch(local),
    })
    setSaved(true)
    toast.success(t("manager:achievementsConfig.saved"), { id: ACHIEVEMENTS_SAVE_TOAST_ID })
  }

  const handleReset = () => {
    const defaults = buildDefaults()
    resetDraft.current = { defaults, draft: resetDraft.current?.draft ?? local }
    setLocal(defaults)
    setSaved(false)
    const config = buildConfigPatch(defaults)
    // Empty text must be sent. `buildConfigPatch` drops "" (partial saves keep
    // stored copy via SQL COALESCE); a reset has to clear names and descriptions.
    for (const entry of ACHIEVEMENTS_REGISTRY) {
      const row = config[entry.id]
      if (!row) continue
      row.name = ""
      row.description = ""
    }
    socket.emit(EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG, { config })
    toast.success(
      t("manager:achievementsConfig.resetDone"),
      { id: ACHIEVEMENTS_SAVE_TOAST_ID },
    )
  }

  const saveLabel = saved
    ? t("manager:achievementsConfig.saved")
    : t("manager:achievementsConfig.save")

  return (
    <>
      <div className="mb-4 flex shrink-0 flex-col gap-3">
        <PageHeader
          title={t("manager:achievementsConfig.title")}
          subtitle={t("manager:achievementsConfig.hint")}
        />
      </div>

      {/* Extra bottom padding so last badge card isn't hidden behind ActionFooter.
          No SectionCard wrapper here — this page has a single content block, so
          following the neighbor-tab convention (Play/Results/Media/Users/…), the
          PageHeader above is the sole title; per-tier TierHeader rows below serve
          as the sub-section headers. */}
      <div className="flex flex-1 flex-col gap-6 pb-20">
        {TIER_ORDER.map((tier) => {
          const tierEntries = ACHIEVEMENTS_REGISTRY.filter(
            (e) => e.tier === tier,
          )
          const enabledCount = tierEntries.filter(
            (e) => local[e.id as AchievementId]?.enabled,
          ).length

          return (
            <div key={tier} className="flex flex-col gap-3">
              {/* Tier section header */}
              <TierHeader
                tier={tier}
                enabledCount={enabledCount}
                totalCount={tierEntries.length}
              />

              {/* Badge editor cards for this tier */}
              <div className="flex flex-col gap-3">
                <AnimatePresence initial={false}>
                  {tierEntries.map((entry) => {
                    const thresholdDef =
                      "threshold" in entry ? entry.threshold : undefined
                    const defaultName = t(
                      `game:achievements.${entry.id}.name`,
                      { defaultValue: entry.id },
                    )
                    const defaultDesc = t(
                      `game:achievements.${entry.id}.desc`,
                      { defaultValue: "" },
                    )
                    const thresholdHint = thresholdDef
                      ? t(
                          `manager:achievementsConfig.thresholdHint.${thresholdDef.key}`,
                        )
                      : undefined
                    const thresholdUnit =
                      thresholdDef?.unit === "places" ||
                      thresholdDef?.unit === "points"
                        ? t(`game:achievements.${thresholdDef.unit}`)
                        : thresholdDef?.unit
                    return (
                      <BadgeRow
                        key={entry.id}
                        id={entry.id as AchievementId}
                        tier={tier}
                        state={local[entry.id as AchievementId] ?? EMPTY_ROW}
                        defaultName={defaultName}
                        defaultDesc={defaultDesc}
                        thresholdUnit={thresholdUnit}
                        thresholdMin={thresholdDef?.min}
                        thresholdMax={thresholdDef?.max}
                        thresholdHint={thresholdHint}
                        onChange={handleChange}
                        reduced={reduced}
                      />
                    )
                  })}
                </AnimatePresence>
              </div>
            </div>
          )
        })}
      </div>

      <ActionFooterCompact
        instanceId="achievements"
        actions={[
          {
            key: "achievements-reset",
            iconName: "Reset",
            intent: "secondary",
            testId: "achievements-reset-btn",
            label: t("manager:achievementsConfig.reset"),
            onClick: (event?: { currentTarget: EventTarget | null }) => {
              resetTriggerRef.current = resetTriggerFromClick(event)
              setConfirmingReset(true)
            },
          },
          {
            key: "achievements-save",
            iconName: "Save",
            intent: "primary",
            testId: "achievements-save-btn",
            label: saveLabel,
            onClick: handleSave,
            disabled: !isDirty,
            disabledReason: !isDirty
              ? t("manager:achievementsConfig.saved", {
                  defaultValue: "Saved",
                })
              : undefined,
          },
        ]}
      />

      <AlertDialog
        open={confirmingReset}
        onOpenChange={(open) => {
          if (open) return
          setConfirmingReset(false)
          restoreResetFocus(resetTriggerRef.current)
        }}
        title={t("manager:achievementsConfig.resetTitle")}
        description={t("manager:achievementsConfig.resetDescription")}
        confirmLabel={t("manager:achievementsConfig.reset")}
        onConfirm={() => {
          setConfirmingReset(false)
          handleReset()
        }}
      />
    </>
  )
}

export default ConfigAchievements
