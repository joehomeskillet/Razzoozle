import Button from "@razzoozle/web/components/Button"
import clsx from "clsx"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { Board } from "./Board"
import { FitText } from "./FitText"
import { noticeActions, publicNoticeText, type NoticeId } from "./notices"

interface PhoneNoticeProps {
  id: NoticeId
  onAction?: () => void
  onSecond?: () => void
}

export function PhoneNotice({ id, onAction, onSecond }: PhoneNoticeProps) {
  const { t } = useTranslation()
  const paused = id === "paused"
  const namespace = id === "notFound" || id === "crash" ? "common" : "game"
  const copy = `${namespace}:phone.notices.${id === "gone" ? "ended" : id}`
  const fallback = id === "notFound" || id === "crash" ? publicNoticeText[id] : undefined
  const column = fallback && "md:max-w-sm"
  const action = onAction && noticeActions[id]
  const hasAction = Boolean(action)
  const second = (id === "full" || id === "locked") && onSecond
  const primary = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    primary.current?.focus({ preventScroll: true })
  }, [id, hasAction])

  return (
    <div role={id === "crash" ? "alert" : "status"} className="flex min-h-0 flex-1 flex-col">
      <Board
        tone={paused ? "scene" : "main"}
        landscape={paused}
        above={
          <h1 className={clsx("space-y-2", column)}>
            <span className="phone-word block">{t(`${copy}.lead`, fallback && { defaultValue: fallback.lead })}{" "}</span>
            <FitText text={t(`${copy}.word`, fallback && { defaultValue: fallback.word })} max={104} min={32} className="font-extrabold leading-none tracking-tight" />
          </h1>
        }
        below={
          <>
            {id !== "gone" && <p className={clsx("phone-text", column)}>{t(`${copy}.description`, fallback && { defaultValue: fallback.description })}</p>}
            {(action || second) && (
              <div className={clsx("mt-auto flex flex-col gap-1 pt-4", column)}>
                {action && (
                  <Button ref={primary} type="button" variant="stage" className="phone-button" onClick={onAction}>
                    {t(action, fallback && { defaultValue: fallback.action })}
                  </Button>
                )}
                {second && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-primary-contrast-text underline underline-offset-4 active:bg-transparent"
                    onClick={second}
                  >
                    {t("game:phone.notices.actions.otherPin")}
                  </Button>
                )}
              </div>
            )}
          </>
        }
      />
    </div>
  )
}
