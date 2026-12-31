import { fieldLabel, spacedFormActions } from "../../console/formStyles"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import LabelColorPicker from "@razzoozle/web/components/labels/LabelColorPicker"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useState, useEffect } from "react"
import { useTranslation } from "react-i18next"

import type { Label } from "./useLabelManager"

interface EditLabelDialogProps {
  label: Label | null
  /** Waits for the server. */
  saving: boolean
  onClose: () => void
  /** The caller closes the dialog once the server has confirmed. */
  onUpdate: (id: number, name: string, color: string) => void
}

const EditLabelDialog = ({ label, saving, onClose, onUpdate }: EditLabelDialogProps) => {
  const { t } = useTranslation()
  const [name, setName] = useState("")
  const [color, setColor] = useState("gray")

  useEffect(() => {
    if (label) {
      setName(label.name)
      setColor(label.color)
    }
  }, [label])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || saving) return
    if (label) onUpdate(label.id, name, color)
  }

  if (!label) return null

  return (
    <DialogPanel
      open={label !== null}
      onOpenChange={onClose}
      titleId="edit-label-dialog-title"
      title={t("manager:labels.editTitle")}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="label-name-edit" className={fieldLabel}>
            {t("manager:labels.namePlaceholder")}
          </label>
          <Input
            id="label-name-edit"
            value={name}
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("manager:labels.namePlaceholder")}
            className="mt-1 w-full"
            autoFocus
          />
        </div>
        <LabelColorPicker value={color} onChange={setColor} />
        <div className={spacedFormActions}>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button variant="primary" type="submit" disabled={saving || !name.trim()}>
            {t("manager:labels.update")}
          </Button>
        </div>
      </form>
    </DialogPanel>
  )
}

export default EditLabelDialog
