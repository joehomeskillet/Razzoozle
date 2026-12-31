import { EVENTS } from "@razzoozle/common/constants"
import type { ServerToClientEvents } from "@razzoozle/common/types/game/socket"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

export type StartWarningPayload = Parameters<
  ServerToClientEvents[typeof EVENTS.MANAGER.START_WARNING]
>[0]

export interface ExperienceStartWarningViewProps {
  warning: StartWarningPayload | null
  onConfirm: () => void
  onDismiss: () => void
  onCloseAutoFocus?: (event: Event) => void
}

export const ExperienceStartWarningView = ({
  warning,
  onConfirm,
  onDismiss,
  onCloseAutoFocus,
}: ExperienceStartWarningViewProps) => {
  const { t } = useTranslation()

  return (
    <AlertDialog
      open={warning !== null}
      onOpenChange={(open) => {
        if (!open) {
          onDismiss()
        }
      }}
      title={t("manager:startWarning.title")}
      description={t(
        `manager:startWarning.${warning?.reason ?? "teamSetupIncomplete"}`,
      )}
      confirmLabel={t("manager:startWarning.confirmAnyway")}
      confirmVariant="primary"
      onConfirm={onConfirm}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  )
}

interface ExperienceStartWarningProps {
  /** Game id of the host's own game — forwarded on the confirmed re-start. */
  gameId?: string | null
  onCloseAutoFocus?: (event: Event) => void
}

/** Asks the host to confirm incomplete teams and shows other start notices. */
const ExperienceStartWarning = ({ gameId, onCloseAutoFocus }: ExperienceStartWarningProps) => {
  const { sendCommand } = useHostCommand()
  const { t } = useTranslation()
  const [warning, setWarning] = useState<StartWarningPayload | null>(null)

  useEvent(EVENTS.MANAGER.START_WARNING, (payload) => {
    if (payload.reason === "unscoredFiltered") {
      // E-12rev: exact wording — "{{count}} Fragen können in diesem Modus
      // nicht verwendet werden und werden übersprungen", singular for one.
      toast(
        t("manager:selectQuizz.experienceMode.skippedQuestions", {
          count: payload.skipped ?? 0,
        }),
      )
      return
    }
    if (payload.reason === "seasonInsufficientQuestions") {
      toast(t("manager:startWarning.seasonInsufficientQuestions"))
      return
    }
    setWarning(payload)
  })

  const handleConfirm = async () => {
    const sent = await sendCommand(EVENTS.MANAGER.START_GAME, {
      gameId: gameId ?? undefined,
      confirmed: true,
    })
    if (sent) setWarning(null)
  }

  return (
    <ExperienceStartWarningView
      warning={warning}
      onConfirm={() => void handleConfirm()}
      onDismiss={() => setWarning(null)}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  )
}

export default ExperienceStartWarning
