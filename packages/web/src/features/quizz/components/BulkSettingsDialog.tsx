import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useId, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { useQuizzEditor } from "../contexts/quizz-editor-context"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  ids: readonly string[]
}

export function BulkSettingsDialog({ open, onOpenChange, ids }: Props) {
  const { t } = useTranslation("quizz")
  const { applyToQuestions } = useQuizzEditor()
  const titleId = useId()
  const [time, setTime] = useState("")
  const [points, setPoints] = useState("")
  const [noChanges, setNoChanges] = useState(false)
  const seconds = Number(time)
  const valid = time === "" || (Number.isInteger(seconds) && seconds >= 5 && seconds <= 120)

  const close = () => {
    onOpenChange(false)
    setTime("")
    setPoints("")
    setNoChanges(false)
  }

  const apply = () => {
    if (!ids.length || !valid || (!time && !points)) return
    const count = applyToQuestions(ids, {
      ...(time && { time: seconds }),
      ...(points && { bonus: points === "double", practice: points === "none" }),
    })
    if (!count) {
      setNoChanges(true)
      return
    }
    close()
    toast.success(t("quizz:list.settingsApplied", { count }))
  }

  return (
    <DialogPanel
      open={open}
      onOpenChange={(next) => next ? onOpenChange(true) : close()}
      contentId="bulk-question-settings"
      titleId={titleId}
      title={t("quizz:bulk.title", { count: ids.length })}
      size="s"
      footer={<>
        <Button variant="secondary" onClick={close}>{t("common:cancel")}</Button>
        <Button disabled={!ids.length || !valid || (!time && !points)} onClick={apply}>
          {t("quizz:bulk.apply")}
        </Button>
      </>}
    >
      <div className="grid gap-4">
        <label className="grid gap-1 text-sm text-ink">
          <span>{t("quizz:question.config.answerTime")}</span>
          <Input
            aria-label={t("quizz:question.config.answerTime")}
            aria-invalid={valid ? undefined : true}
            type="number"
            min={5}
            max={120}
            step={1}
            placeholder={t("quizz:bulk.unchanged")}
            value={time}
            onChange={(event) => {
              setTime(event.target.value)
              setNoChanges(false)
            }}
          />
          {!valid && <span className="text-status-offline-text">{t("errors:quizz.timeRange")}</span>}
        </label>
        <label className="grid gap-1 text-sm text-ink">
          <span>{t("quizz:question.config.scoring")}</span>
          <Select value={points} onChange={(event) => {
            setPoints(event.target.value)
            setNoChanges(false)
          }}>
            <option value="">{t("quizz:bulk.unchanged")}</option>
            <option value="normal">{t("quizz:question.config.pointsNormal")}</option>
            <option value="double">{t("quizz:question.config.pointsDouble")}</option>
            <option value="none">{t("quizz:question.config.pointsNone")}</option>
          </Select>
        </label>
      </div>
      <div role="status">
        {noChanges && <p className="mt-4 text-sm text-ink-muted">{t("quizz:bulk.noChanges")}</p>}
      </div>
    </DialogPanel>
  )
}
