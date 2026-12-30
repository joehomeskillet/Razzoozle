import * as AlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzoozle/common/constants"
import type { Status } from "@razzoozle/common/types/game/status"
import { STATUS } from "@razzoozle/common/types/game/status"
import Button from "@razzoozle/web/components/Button"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { buildJoinUrl } from "@razzoozle/web/features/game/utils/joinUrl"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import { Pause, Play, QrCode, X } from "lucide-react"
import QRCode from "@razzoozle/web/components/QRCode"
import type { MouseEvent } from "react"
import { useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

type Props = {
  inviteCode: string
  statusName: Status | undefined
}

const RejoinQrDialog = ({ inviteCode, statusName }: Props) => {
  const { sendCommand } = useHostCommand()
  const { gameId, experienceTransition } = useManagerStore()
  const mode = experienceTransition?.mode
  const { t } = useTranslation()
  const [qrOpen, setQrOpen] = useState(false)
  const [pausePending, setPausePending] = useState(false)
  const pausePendingRef = useRef(false)
  const lastChange = useRef(-Infinity)
  const qrContentRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useOnClickOutside({ ref: qrContentRef, handler: () => setQrOpen(false) })

  const isPaused = statusName === STATUS.PAUSED
  const canPause =
    statusName === STATUS.SHOW_QUESTION ||
    statusName === STATUS.SHOW_LEADERBOARD ||
    (statusName === STATUS.SHOW_RESPONSES && !!mode && mode !== "classic")
  const canChangePause = isPaused || canPause
  useLayoutEffect(() => {
    if (qrOpen && !canChangePause && document.activeElement === document.body) {
      closeRef.current?.focus({ preventScroll: true })
    }
  }, [qrOpen, canChangePause])
  const changePause = async (event: MouseEvent<HTMLButtonElement>) => {
    // The answer can swap the label within one double click or double Enter.
    // detail alone misses keys, and touch browsers may always report 1.
    if (!qrOpen || pausePendingRef.current || event.detail > 1 || event.timeStamp - lastChange.current < 600) return

    lastChange.current = event.timeStamp
    pausePendingRef.current = true
    setPausePending(true)
    try {
      await sendCommand(
        isPaused ? EVENTS.MANAGER.RESUME_GAME : EVENTS.MANAGER.PAUSE_GAME,
        { gameId: gameId ?? undefined },
      )
    } finally {
      pausePendingRef.current = false
      setPausePending(false)
    }
  }

  return (
    <AlertDialog.Root open={qrOpen} onOpenChange={setQrOpen}>
      <AlertDialog.Trigger asChild>
        <Button
          variant="stage"
          size="icon"
          title={t("game:rejoin")}
          aria-label={t("game:rejoin")}
        >
          <QrCode aria-hidden />
        </Button>
      </AlertDialog.Trigger>

      <AlertDialog.Portal>
        <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />
        <AlertDialog.Content
          ref={qrContentRef}
          aria-describedby={undefined}
          className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 flex max-h-dvh w-[min(92vw,28rem)] flex-col items-center gap-4 overflow-y-auto rounded-theme border border-hairline bg-surface p-6 text-field-ink shadow-flat"
        >
          <div className="flex w-full items-start justify-between gap-2">
            <AlertDialog.Title className="text-lg font-semibold text-balance lg:text-stage-label">
              {t("game:rejoin")}
            </AlertDialog.Title>
            {/* Cancel (not a bare button) so Radix moves focus here on open. */}
            <AlertDialog.Cancel asChild>
              <Button
                ref={closeRef}
                type="button"
                variant="ghost"
                size="icon"
                className="-my-2 -mr-2 shrink-0"
                onClick={() => setQrOpen(false)}
                aria-label={t("common:close")}
              >
                <X aria-hidden />
              </Button>
            </AlertDialog.Cancel>
          </div>
          <QRCode
            className="size-56 md:size-64"
            size={300}
            value={buildJoinUrl(inviteCode)}
          />
          <div className="text-4xl font-extrabold tabular-nums">
            {inviteCode.length === 6 ? (
              <>
                {inviteCode.slice(0, 3)}
                <span className="ml-[0.22em]">{inviteCode.slice(3)}</span>
              </>
            ) : (
              inviteCode
            )}
          </div>
          {canChangePause && (
            <div className="flex w-full justify-center">
              {isPaused ? (
                // Locked once closed: Enter still reaches it during the fade-out.
                <Button
                  disabled={!qrOpen}
                  aria-disabled={pausePending}
                  onClick={changePause}
                  onKeyDown={(event) => event.repeat && event.preventDefault()}
                >
                  <Play aria-hidden />
                  {t("game:pause.resumeGame")}
                </Button>
              ) : (
                <Button
                  variant="stage"
                  disabled={!qrOpen}
                  aria-disabled={pausePending}
                  onClick={changePause}
                  onKeyDown={(event) => event.repeat && event.preventDefault()}
                >
                  <Pause aria-hidden />
                  {t("game:pause.pauseGame")}
                </Button>
              )}
            </div>
          )}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export default RejoinQrDialog
