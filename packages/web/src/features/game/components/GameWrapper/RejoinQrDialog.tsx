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
          variant="secondary"
          size="icon"
          className="min-h-11 min-w-11"
          title={t("game:rejoin")}
          aria-label={t("game:rejoin")}
        >
          <QrCode className="size-5" aria-hidden />
        </Button>
      </AlertDialog.Trigger>

      <AlertDialog.Portal>
        <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-black/40" />
        <AlertDialog.Content
          ref={qrContentRef}
          aria-describedby={undefined}
          className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 flex w-[min(92vw,28rem)] flex-col items-center gap-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 text-[color:var(--color-field-ink)] shadow-[var(--shadow-flat)]"
        >
          <AlertDialog.Title className="text-2xl font-bold">
            {t("game:rejoin")}
          </AlertDialog.Title>
          {/* Cancel (not a bare button) so Radix moves focus here on open. */}
          <AlertDialog.Cancel asChild>
            <button
              ref={closeRef}
              type="button"
              onClick={() => setQrOpen(false)}
              className="absolute -top-3 -right-3 rounded-full border border-[var(--border-hairline)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-flat)] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              aria-label={t("common:cancel")}
            >
              <X className="size-6 text-[color:var(--color-field-ink)]" aria-hidden />
            </button>
          </AlertDialog.Cancel>
          <QRCode
            className="size-56 md:size-64"
            size={300}
            value={buildJoinUrl(inviteCode)}
          />
          <div className="text-4xl font-extrabold tabular-nums slashed-zero">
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
            <>
              <p className="text-center text-sm text-[color:var(--color-field-ink)] opacity-70">
                {t("game:pause.resumeHint")}
              </p>
              <div className="flex w-full justify-center gap-3">
                {isPaused ? (
                  // Locked once closed: Enter still reaches it during the fade-out.
                  <Button
                    variant="primary"
                    size="sm"
                    className="min-h-11 px-5"
                    disabled={!qrOpen}
                    aria-disabled={pausePending}
                    onClick={changePause}
                    onKeyDown={(event) => event.repeat && event.preventDefault()}
                  >
                    <Play className="size-5" aria-hidden />
                    {t("game:pause.resumeGame")}
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-11 px-5"
                    disabled={!qrOpen}
                    aria-disabled={pausePending}
                    onClick={changePause}
                    onKeyDown={(event) => event.repeat && event.preventDefault()}
                  >
                    <Pause className="size-5" aria-hidden />
                    {t("game:pause.pauseGame")}
                  </Button>
                )}
              </div>
            </>
          )}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export default RejoinQrDialog
