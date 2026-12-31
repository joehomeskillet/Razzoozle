import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { InlineNotice } from "@razzoozle/web/components/manager/InlineNotice"
import { RadioGroup } from "@razzoozle/web/components/Radio"
import {
  createTemplate,
  formatTemplateApiError,
  listTemplates,
  TemplateApiError,
  updateTemplate,
  type TemplateMeta,
} from "@razzoozle/web/lib/templatesApi"
import { formatMoment } from "@razzoozle/web/utils/formatWhen"
import { LoaderCircle } from "lucide-react"
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type JSX,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

export interface TemplateSaveDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  cover?: string
  questions: Question[]
}

type PendingAction = "submit" | "second" | "replace" | null

const normalizeName = (value: string): string => value.trim().toLowerCase()

const findTemplatesByName = (
  templates: readonly TemplateMeta[],
  targetName: string,
): TemplateMeta[] => {
  const key = normalizeName(targetName)
  return templates.filter((item) => normalizeName(item.name) === key)
}

/**
 * Save the current editor questions as a template and confirm before creating
 * a duplicate when another template already has the same name.
 * The opener needs `id="template-save-dialog-trigger"` to get the focus back.
 */
export function TemplateSaveDialog({
  open,
  onOpenChange,
  name,
  cover,
  questions,
}: TemplateSaveDialogProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const idBase = useId()
  const titleId = `${idBase}-title`
  const formId = `${idBase}-form`
  const nameInputId = `${idBase}-name`
  const nameErrorId = `${idBase}-name-error`
  const pickId = `${idBase}-pick`

  const [templateName, setTemplateName] = useState(name)
  const [duplicates, setDuplicates] = useState<TemplateMeta[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [nameError, setNameError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction>(null)

  const busyRef = useRef(false)
  const wasOpen = useRef(false)
  const mountedRef = useRef(true)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  const busy = pendingAction !== null
  const hasDuplicate = duplicates.length > 0
  // Nothing is replaced unless the template is the chosen one.
  const replaceTarget = duplicates.find((item) => item.id === selectedId)

  const showDuplicates = (matches: TemplateMeta[], keepId?: string) => {
    setDuplicates(matches)
    setSelectedId(matches.find((item) => item.id === keepId)?.id ?? "")
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (open && !wasOpen.current) {
      wasOpen.current = true
      setTemplateName(name)
      showDuplicates([])
      setNameError(null)
      setError(null)
      setPendingAction(null)
      busyRef.current = false
    }
    if (!open) {
      wasOpen.current = false
    }
  }, [open, name])

  useEffect(() => {
    if (duplicates.length > 0) {
      cancelButtonRef.current?.focus()
    }
  }, [duplicates])

  const requireValidName = (): string | null => {
    const trimmed = templateName.trim()
    if (!trimmed) {
      setNameError(t("manager:templates.form.nameRequired"))
      nameInputRef.current?.focus()
      return null
    }
    return trimmed
  }

  const finishSave = () => {
    if (!mountedRef.current) return
    toast.success(t("manager:templates.saved"))
    onOpenChange(false)
  }

  const saveNewTemplate = async (trimmedName: string) => {
    await createTemplate({
      name: trimmedName,
      category: "custom",
      description: "",
      tags: [],
      cover,
      questions,
    })
    finishSave()
  }

  const runBusy = async (
    actionKind: Exclude<PendingAction, null>,
    fallbackKey: string,
    work: () => Promise<void>,
  ) => {
    busyRef.current = true
    setPendingAction(actionKind)
    setError(null)
    try {
      await work()
    } catch (err) {
      if (mountedRef.current) {
        setError(formatTemplateApiError(err, t, fallbackKey))
      }
    } finally {
      busyRef.current = false
      if (mountedRef.current) setPendingAction(null)
    }
  }

  const handleNameChange = (event: ChangeEvent<HTMLInputElement>) => {
    setTemplateName(event.target.value)
    if (nameError) setNameError(null)
    if (error) setError(null)
    if (hasDuplicate) showDuplicates([])
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busyRef.current) return
    const trimmed = requireValidName()
    if (!trimmed) return
    // Enter must not decide between replacing and a second template.
    if (hasDuplicate) return

    busyRef.current = true
    setPendingAction("submit")
    setError(null)
    let fallbackKey = "manager:templates.loadError"
    try {
      const templates = await listTemplates()
      if (!mountedRef.current) return
      const matches = findTemplatesByName(templates, trimmed)
      if (matches.length > 0) {
        // A single namesake needs no choice.
        showDuplicates(
          matches,
          matches.length === 1 ? matches[0]?.id : undefined,
        )
        return
      }
      fallbackKey = "manager:templates.saveError"
      await saveNewTemplate(trimmed)
    } catch (err) {
      if (mountedRef.current) {
        setError(formatTemplateApiError(err, t, fallbackKey))
      }
    } finally {
      busyRef.current = false
      if (mountedRef.current) setPendingAction(null)
    }
  }

  const handleCreateSecond = async () => {
    if (busyRef.current) return
    const trimmed = requireValidName()
    if (!trimmed) return
    await runBusy("second", "manager:templates.saveError", () =>
      saveNewTemplate(trimmed),
    )
  }

  const handleReplace = async () => {
    if (!replaceTarget || busyRef.current) return
    const trimmed = requireValidName()
    if (!trimmed) return
    const target = replaceTarget
    await runBusy("replace", "manager:templates.saveError", async () => {
      try {
        // The revision the user confirmed, never a newer one.
        await updateTemplate(
          target.id,
          {
            name: trimmed,
            category: target.category,
            description: target.description,
            tags: target.tags,
            cover: cover ?? null,
            questions,
          },
          target.revision,
        )
      } catch (err) {
        if (
          !(err instanceof TemplateApiError) ||
          err.key !== "errors:quizz.conflict"
        )
          throw err
        const templates = await listTemplates()
        if (!mountedRef.current) return
        showDuplicates(findTemplatesByName(templates, trimmed), target.id)
        setError(t("manager:templates.replaceConflict"))
        return
      }
      finishSave()
    })
  }

  return (
    <DialogPanel
      open={open}
      onOpenChange={(next) => {
        if (!next && busyRef.current) return
        onOpenChange(next)
      }}
      size="s"
      titleId={titleId}
      contentId="template-save-dialog"
      title={t("manager:templates.saveTitle")}
      footer={
        <>
          <Button
            ref={cancelButtonRef}
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t("common:cancel")}
          </Button>
          {hasDuplicate ? (
            <>
              <Button
                type="button"
                variant="danger"
                disabled={busy || !replaceTarget}
                onClick={() => void handleReplace()}
              >
                {pendingAction === "replace" && (
                  <LoaderCircle
                    aria-hidden
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                )}
                {t("manager:templates.replace")}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={busy}
                onClick={() => void handleCreateSecond()}
              >
                {pendingAction === "second" && (
                  <LoaderCircle
                    aria-hidden
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                )}
                {t("manager:templates.createSecond")}
              </Button>
            </>
          ) : (
            <Button
              type="submit"
              form={formId}
              variant="primary"
              disabled={busy}
            >
              {pendingAction === "submit" && (
                <LoaderCircle
                  aria-hidden
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              )}
              {t("manager:templates.saveTitle")}
            </Button>
          )}
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        aria-busy={busy}
        className="mt-2 space-y-4"
      >
        <div className="space-y-1">
          <label
            htmlFor={nameInputId}
            className="text-ink-muted block text-sm font-medium"
          >
            {t("manager:templates.form.name")}
          </label>
          <Input
            ref={nameInputRef}
            id={nameInputId}
            type="text"
            value={templateName}
            onChange={handleNameChange}
            placeholder={t("manager:templates.form.namePlaceholder")}
            disabled={busy}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? nameErrorId : undefined}
            className={
              nameError ? "border-status-offline-text w-full" : "w-full"
            }
          />
          {nameError && (
            <p
              id={nameErrorId}
              role="alert"
              className="text-status-offline-text text-xs"
            >
              {nameError}
            </p>
          )}
        </div>

        <p className="text-ink-subtle text-sm">
          {t("manager:templates.saveText", { count: questions.length })}
        </p>

        {hasDuplicate && (
          <InlineNotice tone="info">
            {t("manager:templates.existsText")}
          </InlineNotice>
        )}

        {(duplicates.length > 1 || (hasDuplicate && !replaceTarget)) && (
          <div className="space-y-1">
            <p id={pickId} className="text-ink-muted text-sm font-medium">
              {t("manager:templates.pickReplace")}
            </p>
            <RadioGroup
              name={pickId}
              aria-labelledby={pickId}
              value={selectedId}
              onChange={setSelectedId}
              options={duplicates.map((item) => ({
                value: item.id,
                label: [
                  item.name,
                  item.updatedAt &&
                    formatMoment(item.updatedAt, i18n.language),
                  t("manager:templates.questionCount", {
                    count: item.questionCount,
                  }),
                ]
                  .filter(Boolean)
                  .join(" · "),
                disabled: busy,
              }))}
            />
          </div>
        )}

        {error && <InlineNotice tone="error">{error}</InlineNotice>}
      </form>
    </DialogPanel>
  )
}

export default TemplateSaveDialog
