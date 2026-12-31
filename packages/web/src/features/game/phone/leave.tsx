import * as RadixAlertDialog from "@radix-ui/react-alert-dialog"
import Button from "@razzoozle/web/components/Button"
import { useRef, type JSX } from "react"
import { useTranslation } from "react-i18next"
import { Board } from "./Board"
import { FitText } from "./FitText"

interface LeaveBoardProps {
  open: boolean
  onStay: () => void
  onLeave: () => void
}

/** Asks before Back ends the game. The game goes on below and keeps what was typed. */
export function LeaveBoard({ open, onStay, onLeave }: LeaveBoardProps): JSX.Element {
  const { t } = useTranslation()
  const opener = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)
  // Radix moves the focus while it mounts, so remember it before.
  if (open && !wasOpen.current) opener.current = document.activeElement as HTMLElement | null
  wasOpen.current = open

  return (
    <RadixAlertDialog.Root open={open} onOpenChange={(next) => { if (!next) onStay() }}>
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Content
          className="fixed inset-x-0 top-0 z-50 flex h-dvh flex-col pb-[env(safe-area-inset-bottom)] outline-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            opener.current?.focus({ preventScroll: true })
            // What had the focus can be gone or locked by now.
            if (!opener.current || opener.current === document.body || document.activeElement !== opener.current) {
              document.querySelector<HTMLElement>('[data-audience="player"]')?.focus({ preventScroll: true })
            }
          }}
        >
          <Board
            tone="main"
            above={
              <RadixAlertDialog.Title className="space-y-2">
                <span className="phone-word block">{t("game:phone.leave.lead")}{" "}</span>
                <FitText text={t("game:phone.leave.word")} max={104} min={32} className="font-extrabold leading-none tracking-tight" />
              </RadixAlertDialog.Title>
            }
            below={
              <>
                <RadixAlertDialog.Description className="phone-text">{t("game:phone.leave.description")}</RadixAlertDialog.Description>
                <div className="mt-auto flex flex-col gap-1 pt-4">
                  <RadixAlertDialog.Cancel asChild>
                    <Button type="button" variant="stage" className="phone-button">{t("game:phone.leave.stay")}</Button>
                  </RadixAlertDialog.Cancel>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-primary-contrast-text underline underline-offset-4 hover:bg-transparent active:bg-transparent"
                    onClick={onLeave}
                  >
                    {t("game:phone.leave.leave")}
                  </Button>
                </div>
              </>
            }
          />
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}
