import {
  ACHIEVEMENTS_REGISTRY,
  TIER_BONUS_DEFAULT,
  type AchievementId,
  type MergedAchievement,
} from "@razzoozle/common/achievements"
import { EVENTS } from "@razzoozle/common/constants"
import { useBlocker } from "@tanstack/react-router"
import { TIER_ORDER } from "@razzoozle/web/features/game/utils/achievements"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import BadgeRow from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/BadgeRow"
import TierHeader from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements/TierHeader"
import {
  EMPTY_ROW,
  ROW_COLUMNS,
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
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { trophyName } from "@razzoozle/web/features/game/utils/trophyName"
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
 * confirmation, then resets activation, thresholds, and descriptions.
 */
const ConfigAchievements = () => {
  const { socket } = useSocket()
  const { t, i18n } = useTranslation()
  const config = useConfig()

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

  const [local, setLocal] = useState<LocalState>(buildInitial)
  const [saved, setSaved] = useState(false)
  const [confirmingReset, setConfirmingReset] = useState(false)
  // A save or a reset is waiting for the server.
  const [pending, setPending] = useState(false)
  const resetTriggerRef = useRef<HTMLElement | null>(null)

  // Re-sync when server emits fresh config (emitConfig round-trip after save)
  useEffect(() => {
    setLocal(buildInitial())
  }, [buildInitial])

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    if (message !== "errors:manager.saveFailed") return

    setSaved(false)
    toast.error(t(message), { id: ACHIEVEMENTS_SAVE_TOAST_ID })
  })

  // Calculate isDirty: true if local state differs from server (buildInitial)
  const isDirty = useMemo(
    () => !saved && JSON.stringify(local) !== JSON.stringify(buildInitial()),
    [saved, local, buildInitial]
  )
  const leaveBlocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      isDirty && current.pathname !== next.pathname && useManagerStore.getState().token !== null,
    enableBeforeUnload: isDirty,
    withResolver: true,
  })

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
    const served = buildInitial()
    for (const entry of ACHIEVEMENTS_REGISTRY) {
      const row = state[entry.id as AchievementId]
      const original = served[entry.id as AchievementId]
      configPatch[entry.id] = {
        enabled: row.enabled,
        // Empty custom text restores the standard text. Omitted text is left alone.
        name: row.name || (original.name ? "" : undefined),
        description: row.description || (original.description ? "" : undefined),
        threshold: row.threshold !== null ? row.threshold : undefined,
        bonus: row.bonus,
      }
    }
    return configPatch
  }

  // onConfirmed runs only after the server's `true`; every failure is reported.
  const sendConfig = async (
    patch: ReturnType<typeof buildConfigPatch>,
    onConfirmed: () => void,
  ) => {
    if (pending) return
    if (!socket.connected) {
      toast.error(t("errors:connection.offline"), { id: ACHIEVEMENTS_SAVE_TOAST_ID })
      return
    }

    setPending(true)
    const transport = socket.timeout(10_000)
    const emit = transport.emitWithAck.bind(transport) as (
      event: typeof EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG,
      payload: { config: typeof patch },
    ) => Promise<unknown>
    const confirmed = await emit(EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG, { config: patch })
      .catch(() => false)
    setPending(false)
    if (confirmed === true) onConfirmed()
    else toast.error(t("errors:manager.saveFailed"), { id: ACHIEVEMENTS_SAVE_TOAST_ID })
  }

  const handleSave = () =>
    sendConfig(buildConfigPatch(local), () => {
      setSaved(true)
      toast.success(t("manager:achievementsConfig.saved"), { id: ACHIEVEMENTS_SAVE_TOAST_ID })
    })

  const handleReset = () => {
    const defaults = Object.fromEntries(ACHIEVEMENTS_REGISTRY.map((entry) => {
      const threshold = "threshold" in entry ? entry.threshold.default : undefined
      return [entry.id, { enabled: true, threshold, description: "" }]
    }))
    return sendConfig(defaults, () => {
      setSaved(false)
      toast.success(t("manager:achievementsConfig.resetDone"), { id: ACHIEVEMENTS_SAVE_TOAST_ID })
    })
  }

  const saveLabel = saved
    ? t("manager:achievementsConfig.saved")
    : t("manager:achievementsConfig.save")

  return (
    <>
      <div className="mb-4">
        <PageHeader
          title={t("manager:tabs.achievements")}
          note={t("manager:trophies.hint")}
        />
      </div>

      {/* No SectionCard wrapper here — this page has a single content block, so
          following the neighbor-tab convention (Play/Results/Media/Users/…), the
          PageHeader above is the sole title; per-tier TierHeader rows below serve
          as the sub-section headers. */}
      {/* Locked while saving: the answer from the server replaces every field. */}
      <fieldset
        disabled={pending}
        className="flex min-w-0 flex-1 flex-col gap-6 lg:gap-4"
      >
        {/* Column names for the one-line layout; each field keeps its label. */}
        <div
          aria-hidden="true"
          className={`hidden items-end gap-x-3 border-b border-line px-2 pb-1 text-xs font-semibold text-ink-subtle lg:grid ${ROW_COLUMNS}`}
        >
          {/* As wide as the medal below, so both grids share their tracks. */}
          <span className="w-7" />
          <span>{t("manager:achievementsConfig.name")}</span>
          <span>{t("manager:achievementsConfig.description")}</span>
          <span>{t("manager:trophies.from")}</span>
          <span>{t("manager:achievementsConfig.bonus")}</span>
          <span className="justify-self-end">
            {t("manager:achievementsConfig.enabled")}
          </span>
        </div>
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

              {/* Badge editors for this tier */}
              <div className="flex flex-col gap-3 lg:gap-0">
                {tierEntries.map((entry) => {
                  const thresholdDef =
                    "threshold" in entry ? entry.threshold : undefined
                  // The standard name follows the threshold being edited.
                  const defaultName = trophyName(
                    entry.id,
                    {
                      name: null,
                      threshold: local[entry.id as AchievementId]?.threshold,
                    } as MergedAchievement,
                    t,
                    i18n.language,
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
                  return (
                    <BadgeRow
                      key={entry.id}
                      id={entry.id as AchievementId}
                      tier={tier}
                      state={local[entry.id as AchievementId] ?? EMPTY_ROW}
                      defaultName={defaultName}
                      defaultDesc={defaultDesc}
                      thresholdUnit={thresholdDef?.unit}
                      thresholdMin={thresholdDef?.min}
                      thresholdMax={thresholdDef?.max}
                      thresholdHint={thresholdHint}
                      onChange={handleChange}
                    />
                  )
                })}
              </div>
            </div>
          )
        })}
      </fieldset>

      <ActionFooterCompact
        instanceId="achievements"
        actions={[
          {
            key: "achievements-reset",
            iconName: "Reset",
            intent: "secondary",
            testId: "achievements-reset-btn",
            label: t("manager:trophies.reset"),
            disabled: pending,
            disabledReason: t("manager:reasons.busy"),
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
            disabled: pending || !isDirty,
            disabledReason: !isDirty
              ? t("manager:achievementsConfig.saved", {
                  defaultValue: "Saved",
                })
              : t("manager:reasons.busy"),
          },
        ]}
      />

      <AlertDialog
        open={leaveBlocker.status === "blocked"}
        onOpenChange={(open) => { if (!open) leaveBlocker.reset?.() }}
        title={t("manager:editor.leaveTitle")}
        description={t("manager:editor.leaveDescription")}
        confirmLabel={t("manager:editor.discard")}
        onConfirm={() => leaveBlocker.proceed?.()}
      />
      <AlertDialog
        open={confirmingReset}
        onOpenChange={(open) => {
          if (open) return
          setConfirmingReset(false)
          restoreResetFocus(resetTriggerRef.current)
        }}
        title={t("manager:trophies.resetTitle")}
        // Unsaved edits are lost on reset, so say so while there are some.
        description={t(
          isDirty
            ? "manager:achievementsConfig.resetDescription"
            : "manager:trophies.resetText",
        )}
        confirmLabel={t("manager:trophies.reset")}
        onConfirm={() => {
          setConfirmingReset(false)
          handleReset()
        }}
      />
    </>
  )
}

export default ConfigAchievements
