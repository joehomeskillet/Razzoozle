import Button from "@razzoozle/web/components/Button"
import Select from "@razzoozle/web/components/Select"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  index: number
  count: number
  onClose: () => void
  onMove: (index: number) => void
  onCloseAutoFocus: (event: Event) => void
}

export function MoveQuestionDialog({ index, count, onClose, onMove, onCloseAutoFocus }: Props) {
  const { t } = useTranslation("quizz")
  const titleId = useId()
  const [position, setPosition] = useState(index)

  return (
    <DialogPanel
      open
      onOpenChange={(open) => { if (!open) onClose() }}
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        document.getElementById(`${titleId}-position`)?.focus()
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      titleId={titleId}
      title={t("quizz:list.moveTitle")}
      size="s"
      footer={<>
        <Button variant="secondary" onClick={onClose}>{t("common:cancel")}</Button>
        <Button disabled={position === index || position >= count} onClick={() => {
          onMove(position)
          onClose()
        }}>
          {t("quizz:list.moveConfirm")}
        </Button>
      </>}
    >
      <label className="grid gap-1 text-sm text-ink">
        <span>{t("quizz:list.position")}</span>
        <Select id={`${titleId}-position`} value={position} onChange={(event) => setPosition(Number(event.target.value))}>
          {Array.from({ length: count }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}
        </Select>
      </label>
    </DialogPanel>
  )
}
