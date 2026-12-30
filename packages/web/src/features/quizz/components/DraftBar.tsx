import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import type { StoredDraft } from "@razzoozle/web/features/quizz/drafts"
import { useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { QUESTION_TEXT_ID } from "./QuestionEditor/editorParts"

interface DraftBarProps {
  /** Newest first. Without any, only an open question about deleting one remains. */
  drafts: StoredDraft[]
  /** Whether the quiz has a saved version to go back to. */
  saved: boolean
  canRestore: boolean
  onRestore: (draft: StoredDraft) => void
  onDiscard: (draft: StoredDraft) => void
  onOpenSaved: () => void
}

/** Offers the drafts found in this browser, with the newest as the main action. */
export const DraftBar = ({ drafts, saved, canRestore, onRestore, onDiscard, onOpenSaved }: DraftBarProps) => {
  const { t, i18n } = useTranslation("quizz")
  const id = useId()
  const bar = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [toDiscard, setToDiscard] = useState<StoredDraft | null>(null)
  const date = (time: number) => new Date(time).toLocaleString(i18n.language, {
    day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit",
  })

  return (
    <>
      {drafts.length > 0 && (
        <div ref={bar} className="flex max-h-60 shrink-0 flex-col gap-1 overflow-y-auto border-b border-line bg-surface-2 px-3 py-2 sm:px-4">
          {drafts.map((item, index) => {
            const textId = `${id}-${index}`
            const { subject, savedAt, questions } = item.draft
            return (
              <div key={item.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p id={textId} role="status" className="mr-auto flex min-w-0 flex-wrap items-baseline gap-x-3 text-sm text-ink-medium">
                  <strong className="font-semibold text-ink">{t("quizz:draft.title")}</strong>
                  {!saved && subject && <span className="min-w-0 wrap-anywhere">{subject}</span>}
                  <span>{t("quizz:draft.meta", { date: date(savedAt), count: questions.length })}</span>
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-describedby={textId}
                  onClick={(event) => {
                    trigger.current = event.currentTarget
                    setToDiscard(item)
                  }}
                >
                  {t("quizz:leave.remove")}
                </Button>
                {index === 0 && (
                  <Button size="sm" variant="secondary" onClick={onOpenSaved}>
                    {t(saved ? "quizz:draft.openSaved" : "quizz:editor.startBlank")}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant={index === 0 ? "primary" : "secondary"}
                  aria-describedby={textId}
                  disabled={!canRestore}
                  onClick={() => onRestore(item)}
                >
                  {t("quizz:draft.restore")}
                </Button>
              </div>
            )
          })}
        </div>
      )}
      <AlertDialog
        open={toDiscard !== null}
        onOpenChange={(open) => { if (!open) setToDiscard(null) }}
        title={t("quizz:leave.removeTitle")}
        description={t("quizz:leave.removeText")}
        confirmLabel={t("quizz:leave.removeConfirm")}
        onConfirm={() => {
          if (!toDiscard) return
          onDiscard(toDiscard)
          setToDiscard(null)
        }}
        onCloseAutoFocus={(event) => {
          const target = trigger.current?.isConnected
            ? trigger.current
            : bar.current?.querySelector<HTMLElement>("button:not(:disabled)") ?? document.getElementById(QUESTION_TEXT_ID)
          trigger.current = null
          if (target) {
            event.preventDefault()
            target.focus()
          }
        }}
      />
    </>
  )
}
