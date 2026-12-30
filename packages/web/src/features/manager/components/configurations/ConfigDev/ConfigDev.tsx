import { EVENTS } from "@razzoozle/common/constants"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { SectionCard } from "@razzoozle/web/features/manager/components/console"
import AnimatedCssEditor from "@razzoozle/web/features/manager/components/configurations/AnimatedCssEditor"
import ConfigSkeleton, {
  resetTriggerFromClick,
  restoreResetFocus,
} from "@razzoozle/web/features/manager/components/configurations/ConfigSkeleton"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import { latestTheme, receiveTheme } from "@razzoozle/web/features/theme/receiveTheme"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { Info, Sparkles } from "lucide-react"
import { type ReactNode, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import toast from "react-hot-toast"

import { useAckQueue } from "../useAckQueue"
import { ApiExplorerCard } from "./ApiExplorerCard"
import { LogsCard } from "./LogsCard"
import { ObservabilityCard } from "./ObservabilityCard"
import { useDevTelemetry } from "./useDevTelemetry"

// Dev tab — read-only developer console for the manager, organised into
// functional IA groups. Cards only reuse shipped contracts and shared console
// primitives (no new events, deps, or CSS files).
//
// Auth: tab is gated admin + devMode in configurations/index.tsx (BUILTIN_TABS
// roleGate/gated + isTabAllowed). Route-level redirect in config.$tab.tsx.
//
// Redaction: passwords, API tokens and answer solutions are never logged.

/** Lightweight section header (no Accordion in repo — YAGNI). */
const GroupHeader = ({ children }: { children: ReactNode }) => (
  <p className="px-1 text-xs font-semibold tracking-wide text-ink-medium uppercase">
    {children}
  </p>
)

const ConfigDev = () => {
  const { t } = useTranslation("manager")
  const {
    socket,
    isConnected,
    withToken,
    games,
    displays,
    snapshot,
    apiInfo,
    now,
  } = useDevTelemetry()

  const theme = useThemeStore((state) => state.theme)
  const { busy, enqueue } = useAckQueue(EVENTS.MANAGER.THEME_ERROR)
  const [animatedCss, setAnimatedCss] = useState(
    theme.backgrounds.animatedCss ?? "",
  )
  const [confirmingReset, setConfirmingReset] = useState(false)
  const resetTriggerRef = useRef<HTMLElement | null>(null)

  const saveAnimatedCss = (css: string, successKey: string) => {
    enqueue(
      [{
        send: async ({ signal }) => {
          const current = await latestTheme()
          if (signal.aborted) return
          socket.emit(EVENTS.MANAGER.SET_THEME, {
            ...current,
            backgrounds: { ...current.backgrounds, animatedCss: css },
          })
        },
        replies: {
          [EVENTS.MANAGER.SET_THEME_SUCCESS]: (saved) => {
            void receiveTheme(saved)
            setAnimatedCss((draft) => draft === animatedCss ? saved.backgrounds.animatedCss ?? "" : draft)
            return true
          },
        },
        onLate: (error) => {
          if (error && error !== "errors:connection.interrupted") toast.error(t(error))
        },
      }],
      ({ error }) => {
        if (error) toast.error(t(error))
        else toast.success(t(successKey))
      },
    )
  }

  const isDirty = useMemo(
    () => animatedCss !== (theme.backgrounds.animatedCss ?? ""),
    [animatedCss, theme.backgrounds.animatedCss],
  )

  return (
    <>
      <div className="mb-4">
        <PageHeader
          title={t("tabs.dev")}
          action={
            <span
              className="inline-flex items-center gap-1.5 rounded-lg bg-status-pending-bg px-2.5 py-1.5 text-xs font-semibold text-status-pending-text"
              role="status"
            >
              <Info className="size-3.5 shrink-0" aria-hidden />
              {t("dev.mode")}
            </span>
          }
        />
      </div>

      <div className="space-y-6">
        {/* ── Debug & Diagnose ─────────────────────────────────────────
            ObservabilityCard: live games, displays, health, metrics.
            Metrics (perf) live inside this card — no separate perf card. */}
        <div className="space-y-3">
          <GroupHeader>{t("dev.section.debug")}</GroupHeader>
          <ObservabilityCard
            isConnected={isConnected}
            games={games}
            snapshot={snapshot}
            displays={displays}
            now={now}
            withToken={withToken}
          />
        </div>

        {/* ── Data Export ──────────────────────────────────────────────
            LogsCard downloads redacted server/client log rings. */}
        <div className="space-y-3">
          <GroupHeader>{t("dev.section.export")}</GroupHeader>
          <LogsCard withToken={withToken} />
        </div>

        {/* ── API & Docs ───────────────────────────────────────────────
            Self-documenting HTTP surface + token placeholder EmptyState. */}
        <div className="space-y-3">
          <GroupHeader>{t("dev.section.api")}</GroupHeader>
          <ApiExplorerCard apiInfo={apiInfo} withToken={withToken} />
        </div>

        {/* ── Theme Development ────────────────────────────────────────
            ConfigSkeleton (CSS/JS overrides + transfer/reset) and
            AnimatedCssEditor. Destructive ops live inside ConfigSkeleton
            and are marked with the danger-zone border there. */}
        <div className="space-y-3">
          <GroupHeader>{t("dev.section.theme")}</GroupHeader>
          {/* ConfigSkeleton is prop-les and brings its own SectionCards. */}
          <ConfigSkeleton />
          <SectionCard
            icon={<Sparkles className="size-5" />}
            title={t("dev.animatedCss.title")}
            description={t("dev.animatedCss.description")}
          >
            <AnimatedCssEditor
              value={animatedCss}
              onChange={setAnimatedCss}
            />
          </SectionCard>
        </div>
      </div>

      <ActionFooterCompact
        instanceId="dev"
        actions={[
          {
            key: "dev-reset",
            iconName: "Reset",
            intent: "secondary",
            testId: "dev-reset-btn",
            label: t("manager:achievementsConfig.reset"),
            disabled: busy,
            disabledReason: t("manager:reasons.busy"),
            onClick: (event?: { currentTarget: EventTarget | null }) => {
              resetTriggerRef.current = resetTriggerFromClick(event)
              setConfirmingReset(true)
            },
          },
          {
            key: "dev-save",
            iconName: "Save",
            intent: "primary",
            testId: "dev-save-btn",
            label: t("manager:achievementsConfig.save"),
            onClick: () => saveAnimatedCss(animatedCss, "manager:theme.toast.saved"),
            disabled: busy || !isDirty,
            disabledReason: !isDirty
              ? t("manager:achievementsConfig.saved", {
                  defaultValue: "Saved",
                })
              : t("manager:reasons.busy"),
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
        title={t("dev.animatedCss.resetTitle")}
        description={t("dev.animatedCss.resetDescription")}
        confirmLabel={t("dev.animatedCss.resetConfirm")}
        confirmDisabled={busy}
        onConfirm={() => {
          setConfirmingReset(false)
          saveAnimatedCss("", "manager:achievementsConfig.resetDone")
        }}
      />
    </>
  )
}

export default ConfigDev
