import type { GameSummary } from "@razzoozle/common/types/game"
import type { MetricsHealthSnapshot } from "@razzoozle/common/types/game/socket"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import {
  EmptyState,
  ListRow,
  SectionCard,
  rowDividersClass,
} from "@razzoozle/web/features/manager/components/console"
import Badge from "@razzoozle/web/components/manager/Badge"
import { Activity, Gamepad2 } from "lucide-react"
import { useTranslation } from "react-i18next"

import { fmtMs, openEndpoint } from "./helpers"
import type { DisplayRow } from "./useDevTelemetry"

interface ObservabilityCardProps {
  isConnected: boolean
  games: GameSummary[]
  snapshot: MetricsHealthSnapshot | null
  displays: DisplayRow[]
  now: number
  withToken: (url: string) => string
}

export const ObservabilityCard = ({
  isConnected,
  games,
  snapshot,
  displays,
  now,
  withToken,
}: ObservabilityCardProps) => {
  const { t } = useTranslation("manager")
  const config = useConfig()

  const rejectedReasons = snapshot ? Object.entries(snapshot.rejected) : []

  // Backend dashboard links are surfaced only when the matching URL is a
  // non-empty string — never a dead link to an unconfigured backend.
  const grafanaUrl = config.observability?.grafanaUrl
  const lokiUrl = config.observability?.lokiUrl
  const prometheusUrl = config.observability?.prometheusUrl

  return (
    <SectionCard
      icon={<Activity className="size-5" />}
      title={t("dev.observability.title")}
      description={t("dev.observability.description")}
      actions={
        <Badge
          className={
            isConnected
              ? "gap-1.5 py-1 bg-status-online-bg text-status-online-text"
              : "gap-1.5 py-1 bg-surface-3 text-ink-subtle"
          }
        >
          <span
            aria-hidden
            className={
              isConnected
                ? "size-2 bg-state-correct"
                : "size-2 bg-ink-faint"
            }
          />
          {t("dev.observability.serverHealth")}
        </Badge>
      }
    >
      <div className="space-y-4">
        <div className={rowDividersClass}>
          <ListRow
            title={t("dev.observability.serverHealth")}
            onClick={openEndpoint("/api/v1/health")}
            bodyLabel={t("dev.observability.serverHealth")}
          />
        </div>

        <div className={rowDividersClass}>
          {games.length === 0 ? (
            <EmptyState
              icon={Gamepad2}
              headline={t("dev.observability.noGames")}
            />
          ) : (
            games.map((game) => (
              <ListRow
                key={game.gameId}
                title={game.subject}
                meta={t("dev.observability.players", { count: game.playerCount })}
              />
            ))
          )}
        </div>

        <div className={rowDividersClass}>
          {snapshot === null ? (
            <EmptyState
              icon={Activity}
              headline={t("dev.observability.metricsOffTitle")}
              hint={t("dev.observability.metricsOffHint")}
            />
          ) : (
            <>
              <ListRow
                title={t("dev.observability.reconnects")}
                meta={
                  <span className="tabular-nums">
                    {snapshot.reconnectCount}
                  </span>
                }
              />
              <ListRow
                title={t("dev.observability.rejected")}
                meta={
                  rejectedReasons.length === 0 ? (
                    <span className="tabular-nums">0</span>
                  ) : (
                    <span className="tabular-nums">
                      {rejectedReasons
                        .map(([reason, count]) => `${reason}: ${count}`)
                        .join(" · ")}
                    </span>
                  )
                }
              />
              <ListRow
                title={t("dev.observability.answerLatency")}
                meta={
                  <span className="tabular-nums">
                    {`p50 ${fmtMs(snapshot.answerAck.p50)} · p95 ${fmtMs(snapshot.answerAck.p95)}`}
                  </span>
                }
              />
            </>
          )}
        </div>

        <div className={rowDividersClass}>
          {displays.length === 0 ? (
            <EmptyState
              icon={Activity}
              headline={t("dev.observability.noDisplays")}
            />
          ) : (
            displays.map((display) => (
              <ListRow
                key={display.socketId}
                title={display.name}
                meta={
                  <span className="tabular-nums">
                    {t("display.status.lastSeen", {
                      seconds: Math.max(0, now - display.lastPingAt),
                    })}
                  </span>
                }
              />
            ))
          )}
        </div>

        <div className={rowDividersClass}>
          <ListRow
            title={t("dev.observability.eventCatalog")}
            meta={t("dev.observability.sampledRedacted")}
            onClick={openEndpoint(withToken("/api/v1/observability/events"))}
            bodyLabel={t("dev.observability.eventCatalog")}
          />
        </div>

        {(typeof grafanaUrl === "string" && grafanaUrl.length > 0) ||
        (typeof lokiUrl === "string" && lokiUrl.length > 0) ||
        (typeof prometheusUrl === "string" && prometheusUrl.length > 0) ? (
          <div className={rowDividersClass}>
            {typeof grafanaUrl === "string" && grafanaUrl.length > 0 && (
              <ListRow
                title={t("dev.observability.grafana")}
                onClick={openEndpoint(grafanaUrl)}
                bodyLabel={t("dev.observability.grafana")}
              />
            )}
            {typeof lokiUrl === "string" && lokiUrl.length > 0 && (
              <ListRow
                title={t("dev.observability.loki")}
                onClick={openEndpoint(lokiUrl)}
                bodyLabel={t("dev.observability.loki")}
              />
            )}
            {typeof prometheusUrl === "string" &&
              prometheusUrl.length > 0 && (
                <ListRow
                  title={t("dev.observability.prometheus")}
                  onClick={openEndpoint(prometheusUrl)}
                  bodyLabel={t("dev.observability.prometheus")}
                />
              )}
          </div>
        ) : null}
      </div>
    </SectionCard>
  )
}
