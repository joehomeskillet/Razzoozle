import { LoaderCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "@tanstack/react-router"
import Button from "../../../../components/Button"
import DialogPanel from "../../../../components/manager/DialogPanel"
import Input from "../../../../components/Input"
import Select from "../../../../components/Select"
import {
  createTemplate,
  formatTemplateApiError,
  getTemplate,
  updateTemplate,
  type TemplateMeta,
} from "../../../../lib/templatesApi"

export interface TemplateMetaDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** If set, this is an edit dialog; if undefined, this is a create dialog */
  template?: TemplateMeta | undefined
  onSaved: () => void
}

interface FormState {
  name: string
  category: string
  description: string
  tags: string
}

interface FormErrors {
  name?: string
  [key: string]: string | undefined
}

const TemplateMetaDialog = ({
  open,
  onOpenChange,
  template,
  onSaved,
}: TemplateMetaDialogProps) => {
  const { t } = useTranslation("manager")
  const navigate = useNavigate()
  const nameInputRef = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const [serverError, setServerError] = useState("")
  const [errors, setErrors] = useState<FormErrors>({})

  // Initialize form with template data or empty
  const [form, setForm] = useState<FormState>({
    name: template?.name || "",
    category: template?.category || "custom",
    description: template?.description || "",
    tags: template?.tags.join(", ") || "",
  })

  // Reset form when dialog opens/closes or template changes
  useEffect(() => {
    if (open) {
      setForm({
        name: template?.name || "",
        category: template?.category || "custom",
        description: template?.description || "",
        tags: template?.tags.join(", ") || "",
      })
      setErrors({})
      setServerError("")
      // Focus the name field on open
      setTimeout(() => nameInputRef.current?.focus(), 0)
    }
  }, [open, template])

  const isEditMode = !!template

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setServerError("")

    if (!form.name.trim()) {
      setErrors({ name: t("templates.form.nameRequired") })
      nameInputRef.current?.focus()
      return
    }

    setLoading(true)

    try {
      const tags = form.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)

      let createdId: string | undefined
      if (isEditMode && template) {
        // Edit mode: update existing template
        // Fetch full template to get questions
        const fullTemplate = await getTemplate(template.id)
        await updateTemplate(template.id, {
          name: form.name.trim(),
          category: form.category,
          description: form.description,
          tags,
          questions: fullTemplate.questions, // Pass through unchanged
        })
      } else {
        // Create mode: create new template
        const created = await createTemplate({
          name: form.name.trim(),
          category: form.category,
          description: form.description,
          tags,
          questions: [], // New templates start empty
        })
        createdId = created.id
      }

      // Success
      onOpenChange(false)
      onSaved()
      if (createdId) {
        void navigate({ to: "/manager/template/$templateId", params: { templateId: createdId } })
      }
    } catch (error) {
      setServerError(formatTemplateApiError(error, t, "templates.saveError"))
    } finally {
      setLoading(false)
    }
  }

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, name: e.target.value }))
    if (errors.name) {
      setErrors((prev) => ({ ...prev, name: undefined }))
    }
  }

  const titleId = `template-${isEditMode ? "edit" : "create"}-title`
  const dialogTitle = isEditMode ? t("templates.form.rename") : t("templates.create")

  return (
    <DialogPanel
      open={open}
      onOpenChange={onOpenChange}
      titleId={titleId}
      title={dialogTitle}
      size="m"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {t("common:cancel")}
          </Button>
          <Button
            type="submit"
            form="template-meta-form"
            disabled={loading}
            data-testid="template-save-btn"
          >
            {loading && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
            {isEditMode ? t("common:save") : t("templates.create")}
          </Button>
        </>
      }
    >
      <form
        id="template-meta-form"
        onSubmit={handleSubmit}
        className="mt-4 space-y-4"
        data-testid="template-meta-form"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {/* Name field */}
          <div className="space-y-1">
            <label htmlFor="template-name" className="block text-sm font-medium text-ink-muted">
              {t("templates.form.name")}
              <span className="text-brand-primary">*</span>
            </label>
            <Input
              ref={nameInputRef}
              id="template-name"
              type="text"
              value={form.name}
              onChange={handleNameChange}
              placeholder={t("templates.form.namePlaceholder")}
              disabled={loading}
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? "template-name-error" : undefined}
              className={errors.name ? "w-full border-status-offline-text" : "w-full"}
            />
            {errors.name && (
              <p id="template-name-error" role="alert" className="text-xs text-status-offline-text">
                {errors.name}
              </p>
            )}
          </div>

          {/* Category field */}
          <div className="space-y-1">
            <label htmlFor="template-category" className="block text-sm font-medium text-ink-muted">
              {t("templates.form.category")}
            </label>
            <Select
              id="template-category"
              className="sm:w-72 sm:max-w-full"
              value={form.category}
              onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
              disabled={loading}
            >
              <option value="custom">{t("templates.categoryCustom")}</option>
              <option value="language">{t("templates.categories.language")}</option>
              <option value="science">{t("templates.categories.science")}</option>
              <option value="history">{t("templates.categories.history")}</option>
              <option value="math">{t("templates.categories.math")}</option>
            </Select>
          </div>
        </div>

        {/* Description field */}
        <div className="space-y-1">
          <label htmlFor="template-description" className="block text-sm font-medium text-ink-muted">
            {t("templates.form.description")}
          </label>
          <Input
            id="template-description"
            type="text"
            className="w-full"
            value={form.description}
            onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            placeholder={t("templates.form.descriptionPlaceholder")}
            disabled={loading}
          />
        </div>

        {/* Tags field */}
        <div className="space-y-1">
          <label htmlFor="template-tags" className="block text-sm font-medium text-ink-muted">
            {t("templates.form.tags")}
          </label>
          <Input
            id="template-tags"
            type="text"
            className="w-full"
            value={form.tags}
            onChange={(e) => setForm((prev) => ({ ...prev, tags: e.target.value }))}
            placeholder={t("templates.form.tagsPlaceholder")}
            disabled={loading}
          />
          <p className="text-xs text-ink-medium">{t("templates.form.tagsHint")}</p>
        </div>

        {/* Server error */}
        {serverError && (
          <div role="alert" className="rounded-theme border border-status-offline-text bg-status-offline-bg p-3 text-xs text-status-offline-text">
            {serverError}
          </div>
        )}
      </form>
    </DialogPanel>
  )
}

export default TemplateMetaDialog
