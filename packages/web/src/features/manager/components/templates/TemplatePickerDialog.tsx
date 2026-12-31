import Button from "@razzoozle/web/components/Button"
import Badge from "@razzoozle/web/components/manager/Badge"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import Input from "@razzoozle/web/components/Input"
import { quizzValidator } from "@razzoozle/common/validators/quizz"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import ListRow, { type ListRowAction } from "@razzoozle/web/features/manager/components/console/ListRow"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { rowListClass } from "@razzoozle/web/features/manager/components/console/rowStyles"
import {
  createQuizFromTemplate,
  deleteTemplate,
  formatTemplateApiError,
  listTemplates,
  type TemplateMeta,
} from "@razzoozle/web/lib/templatesApi"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { Edit, Trash2, LayoutTemplate } from "lucide-react"
import { Fragment, useEffect, useState, useCallback, useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "@tanstack/react-router"

export interface TemplatePickerDialogProps {
  open: boolean
  hidden?: boolean
  reloadVersion?: number
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
  onRename: (template: TemplateMeta) => void
  onCreate: () => void
}

const TemplatePickerDialog = ({
  open,
  hidden,
  reloadVersion,
  onOpenChange,
  onCloseAutoFocus,
  onRename,
  onCreate,
}: TemplatePickerDialogProps) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const role = useManagerStore((state) => state.role)

  const [templates, setTemplates] = useState<Awaited<ReturnType<typeof listTemplates>>>([])
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [templateToDelete, setTemplateToDelete] = useState<TemplateMeta | null>(null)
  const [templateToUse, setTemplateToUse] = useState<TemplateMeta | null>(null)
  const [subject, setSubject] = useState("")
  const [createError, setCreateError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const createLock = useRef(false)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const title = quizzValidator.shape.subject.safeParse(subject.trim())

  const loadTemplates = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      setTemplates(await listTemplates())
    } catch (err) {
      setError(formatTemplateApiError(err, t, "manager:templates.loadError"))
    } finally {
      setIsLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (open) void loadTemplates()
  }, [open, reloadVersion, loadTemplates])

  // Compute unique categories from templates
  const categories = useMemo(() => {
    const cats = new Set(templates.map((t) => t.category))
    return Array.from(cats).sort()
  }, [templates])
  const activeCategory = selectedCategory && categories.includes(selectedCategory)
    ? selectedCategory
    : null
  const categoryLabel = (category: string) => {
    switch (category) {
      case "custom": return t("manager:templates.categoryCustom")
      case "deutsch": return t("common:language.de")
      case "english": return t("common:language.en")
      case "geografie": return t("submit:category.geography")
      case "language": return t("manager:templates.categories.language")
      case "science": return t("manager:templates.categories.science")
      case "history": return t("manager:templates.categories.history")
      case "math": return t("manager:templates.categories.math")
      default: return category
    }
  }

  // Filter templates by search query and category
  const filteredTemplates = useMemo(() => {
    return templates.filter((template) => {
      // Category filter
      if (activeCategory !== null && template.category !== activeCategory) {
        return false
      }

      // Search filter (name, description, tags)
      const query = searchQuery.toLowerCase()
      if (!query) return true

      return (
        template.name.toLowerCase().includes(query) ||
        template.description.toLowerCase().includes(query) ||
        template.tags.some((tag) => tag.toLowerCase().includes(query))
      )
    })
  }, [templates, searchQuery, activeCategory])

  const chooseTemplate = (template: TemplateMeta) => {
    setTemplateToUse(template)
    setSubject(template.name)
    setCreateError(null)
  }

  const handleUseTemplate = async () => {
    if (!templateToUse || !title.success || createLock.current) return
    createLock.current = true
    setCreating(true)
    setCreateError(null)
    try {
      const result = await createQuizFromTemplate(templateToUse.id, title.data)
      setTemplateToUse(null)
      onOpenChange(false)
      void navigate({ to: "/manager/quizz/$quizzId", params: { quizzId: result.id } })
    } catch (err) {
      setCreateError(formatTemplateApiError(err, t, "errors:quizz.failedToSave"))
    } finally {
      createLock.current = false
      setCreating(false)
    }
  }

  // Confirm delete template
  const handleConfirmDelete = useCallback(async () => {
    if (!templateToDelete) return

    try {
      await deleteTemplate(templateToDelete.id)
      setTemplates((prev) => prev.filter((t) => t.id !== templateToDelete.id))
      setDeleteConfirmOpen(false)
      setTemplateToDelete(null)
    } catch (err) {
      setError(formatTemplateApiError(err, t, "manager:templates.deleteError"))
      setDeleteConfirmOpen(false)
      setTemplateToDelete(null)
    }
  }, [templateToDelete, t])

  // Request delete template (admin only)
  const handleDeleteTemplate = useCallback((template: TemplateMeta) => {
    setTemplateToDelete(template)
    setDeleteConfirmOpen(true)
  }, [])

  // Render empty state
  const renderEmptyState = () => {
    if (isLoading) {
      return (
        <div aria-live="polite" aria-atomic="true">
          <EmptyState
            icon={LayoutTemplate}
            headline={t("manager:templates.loading")}
            className="mt-6"
          />
        </div>
      )
    }

    if (error) {
      return (
        <EmptyState
          icon={LayoutTemplate}
          headline={t("manager:templates.loadError")}
          hint={
            error === t("manager:templates.loadError") ? undefined : error
          }
          action={{ label: t("common:offlinePage.retry"), onClick: loadTemplates }}
          className="mt-6"
        />
      )
    }

    if (templates.length === 0) {
      return (
        <EmptyState
          icon={LayoutTemplate}
          headline={t("manager:templates.empty.title")}
          hint={t("manager:templates.empty.body")}
          className="mt-6"
        />
      )
    }

    if (filteredTemplates.length === 0) {
      return (
        <EmptyState
          icon={LayoutTemplate}
          headline={t("manager:templates.noMatches")}
          className="mt-6"
        />
      )
    }

    return null
  }

  const emptyState = renderEmptyState()

  return (
    <>
      <DialogPanel
        open={open && !hidden && !templateToUse}
        onOpenChange={onOpenChange}
        onCloseAutoFocus={hidden || templateToUse ? undefined : onCloseAutoFocus}
        titleId="template-picker-title"
        title={t("manager:templates.dialogTitle")}
        size="xl"
        footer={role === "admin" && !isLoading && !error && (
          <Button variant="secondary" onClick={onCreate} data-testid="template-create-btn">
            {t("manager:templates.create")}
          </Button>
        )}
      >
        <div className="mt-4 space-y-4" data-testid="template-picker">
          {/* Search input */}
          {!isLoading && !error && templates.length > 0 && (
            <>
              <Input
                id="template-use-dialog-trigger"
                type="text"
                className="w-full"
                aria-label={t("manager:templates.searchPlaceholder")}
                placeholder={t("manager:templates.searchPlaceholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                data-testid="template-search"
              />

              {/* Category filter pills */}
              {categories.length > 1 && <div className="flex flex-wrap gap-2">
                <FilterPill
                  active={activeCategory === null}
                  onClick={() => setSelectedCategory(null)}
                >
                  {t("manager:templates.allCategories")}
                </FilterPill>
                {categories.map((category) => (
                  <Fragment key={category}>
                    <FilterPill
                      active={activeCategory === category}
                      onClick={() => setSelectedCategory(category)}
                    >
                      {categoryLabel(category)}
                    </FilterPill>
                  </Fragment>
                ))}
              </div>}
            </>
          )}

          {/* Empty state */}
          {emptyState}

          {/* Templates list */}
          {!emptyState && (
            <ul
              className={`${rowListClass} grid gap-x-2 md:grid-cols-2`}
              ref={listMotion("templates", filteredTemplates.length)}
            >
              {filteredTemplates.map((template) => {
                const adminActions: ListRowAction[] = []
                const editAction: ListRowAction = {
                  key: `template-edit-${template.id}`,
                  icon: Edit,
                  label: t("manager:templates.edit"),
                  onClick: () => {
                    onOpenChange(false)
                    navigate({ to: "/manager/template/$templateId", params: { templateId: template.id } })
                  },
                }

                if (role === "admin") {
                  if (template.canUse) adminActions.push(editAction)
                  adminActions.push(
                    {
                      key: `template-rename-${template.id}`,
                      icon: Edit,
                      label: t("manager:templates.form.rename"),
                      onClick: () => onRename(template),
                    },
                    {
                      key: `template-delete-${template.id}`,
                      icon: Trash2,
                      label: t("manager:templates.delete"),
                      onClick: () => handleDeleteTemplate(template),
                      destructive: true,
                    },
                  )
                }

                return (
                  <li
                    key={template.id}
                    className="min-w-0"
                    data-testid={`template-row-${template.id}`}
                  >
                    <ListRow
                      title={template.name}
                      bodyLabel={template.name}
                      onClick={template.canUse ? () => chooseTemplate(template)
                        : role === "admin" ? editAction.onClick : undefined}
                      actions={template.canUse ? [
                        {
                          key: `template-use-${template.id}`,
                          icon: LayoutTemplate,
                          label: t("manager:templates.use"),
                          showLabel: true,
                          onClick: () => chooseTemplate(template),
                        },
                      ] : role === "admin" ? [editAction] : []}
                      overflow={role === "admin" ? <OverflowMenu actions={adminActions} /> : undefined}
                      meta={
                        <span className="flex flex-col gap-1">
                          <span>{`${categoryLabel(template.category)} · ${template.canUse
                            ? t("manager:templates.questionCount", { count: template.questionCount })
                            : t("manager:templates.draft")}`}</span>
                          {template.tags.length > 0 && <span className="flex flex-wrap gap-1">
                            {template.tags.slice(0, 3).map((tag) => (
                              <Fragment key={tag}>
                                <Badge tone="neutral">
                                  {tag}
                                </Badge>
                              </Fragment>
                            ))}
                            {template.tags.length > 3 && (
                              <Badge tone="neutral">+{template.tags.length - 3}</Badge>
                            )}
                          </span>}
                        </span>
                      }
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        {/* Keep clicks in the confirmation inside the picker's React tree for Radix. */}
        <AlertDialog
          open={deleteConfirmOpen}
          onOpenChange={setDeleteConfirmOpen}
          title={t("manager:templates.deleteConfirm.title")}
          description={t("manager:quizz.deleteConfirm", { name: templateToDelete?.name })}
          confirmLabel={t("common:delete", { defaultValue: "Löschen" })}
          onConfirm={handleConfirmDelete}
        />
      </DialogPanel>

      <DialogPanel
        open={Boolean(templateToUse)}
        onOpenChange={(next) => {
          if (!next && !createLock.current) setTemplateToUse(null)
        }}
        contentId="template-use-dialog"
        titleId="template-use-title"
        title={t("manager:templates.useTitle")}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          titleInputRef.current?.focus()
          titleInputRef.current?.select()
        }}
        footer={
          <>
            <Button variant="secondary" disabled={creating} onClick={() => setTemplateToUse(null)}>
              {t("common:cancel")}
            </Button>
            <Button
              type="submit"
              form="template-use-form"
              disabled={creating || !title.success}
            >
              {t("manager:quizz.create")}
            </Button>
          </>
        }
      >
        <form
          id="template-use-form"
          className="mt-4"
          aria-busy={creating}
          onSubmit={(event) => {
            event.preventDefault()
            void handleUseTemplate()
          }}
        >
          <label htmlFor="template-quiz-title" className="block text-sm font-medium text-ink-muted">
            {t("manager:templates.quizTitle")}
          </label>
          <Input
            ref={titleInputRef}
            id="template-quiz-title"
            className="mt-1 w-full"
            value={subject}
            disabled={creating}
            aria-invalid={!title.success}
            aria-describedby={!title.success ? "template-quiz-title-error" : undefined}
            onChange={(event) => setSubject(event.target.value)}
          />
          {!title.success && (
            <p id="template-quiz-title-error" className="mt-1 text-sm text-status-offline-text">
              {t(title.error.issues[0].message)}
            </p>
          )}
          {createError && <p role="alert" className="mt-2 text-sm text-status-offline-text">{createError}</p>}
        </form>
      </DialogPanel>
    </>
  )
}

export default TemplatePickerDialog
