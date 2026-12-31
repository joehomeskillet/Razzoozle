import type { QuizzMeta } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import SearchField from "@razzoozle/web/features/manager/components/console/SearchField"
import { fieldLabel } from "@razzoozle/web/features/manager/components/console/formStyles"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { wordMatcher } from "@razzoozle/web/utils/searchWords"
import clsx from "clsx"
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"

interface ApproveTargetProps {
  value: string
  onChange: (_value: string) => void
  onOpenChange?: (_open: boolean) => void
  /** The mobile bulk window is already a dialog. */
  inline?: boolean
  /** For a place whose approve button names the destination: filled until there is one. */
  variant?: "primary" | "secondary"
}

const TITLE_PREFIX = "new:"
const validTitle = (title: string) => !!title && Array.from(title).length <= 255 && !title.includes("\0")

export const getApprovalTarget = (value: string, quizzes: readonly QuizzMeta[]) => {
  if (value === "catalog") return { toCatalog: true }
  if (value.startsWith(TITLE_PREFIX)) {
    const newQuizTitle = value.slice(TITLE_PREFIX.length).trim()
    return validTitle(newQuizTitle) ? { newQuizTitle } : undefined
  }
  if (quizzes.some(({ id, archived }) => id === value && !archived)) return { quizzId: value }
}

/** The name of the destination. A quiz just created has none until the next config. */
export const getTargetName = (value: string, quizzes: readonly QuizzMeta[], catalog: string) =>
  value === "catalog" ? catalog
    : value.startsWith(TITLE_PREFIX) ? value.slice(TITLE_PREFIX.length)
      : quizzes.find(({ id, archived }) => id === value && !archived)?.subject

// Remember recent selections across picker mounts for the lifetime of this page.
const recentQuizIds: string[] = []

export function ApproveTarget({ value, onChange, onOpenChange, inline, variant }: ApproveTargetProps) {
  const { t } = useTranslation()
  const { quizz } = useConfig()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [title, setTitle] = useState<string | null>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const showTitle = title !== null
  useEffect(() => () => onOpenChange?.(false), [onOpenChange])
  useLayoutEffect(() => {
    if (showTitle) titleInput.current?.focus()
  }, [showTitle])
  const quizzes = quizz.filter(({ archived }) => !archived)
  const label = t("manager:submissions.editor.target")
  const catalogLabel = t("manager:submissions.editor.catalog")
  const destinationLabel = variant ? undefined : getTargetName(value, quizzes, catalogLabel)
  const matcher = wordMatcher(query)
  const recent = matcher ? [] : recentQuizIds.flatMap((recentId) =>
    quizzes.filter((quiz) => quiz.id === recentId),
  )
  const matches = matcher ? quizzes.filter((quiz) => matcher(quiz.subject)) : quizzes

  const changeOpen = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
    setQuery("")
    setTitle(null)
  }
  const select = (next: string) => {
    if (quizzes.some((quiz) => quiz.id === next)) {
      const previous = recentQuizIds.indexOf(next)
      if (previous !== -1) recentQuizIds.splice(previous, 1)
      recentQuizIds.unshift(next)
      recentQuizIds.length = Math.min(recentQuizIds.length, 5)
    }
    onChange(next)
    changeOpen(false)
  }
  const submitTitle = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = title?.trim() ?? ""
    if (validTitle(trimmed)) select(`${TITLE_PREFIX}${trimmed}`)
  }
  const quizButton = (quiz: QuizzMeta) => (
    <li key={quiz.id}>
      <Button type="button" size="sm" variant="ghost" className="w-full justify-start aria-pressed:bg-surface-3"
        aria-pressed={value === quiz.id} onClick={() => select(quiz.id)}>
        {quiz.subject}
      </Button>
    </li>
  )

  const options = title !== null ? (
    <form className="flex flex-col gap-2" onSubmit={submitTitle}>
      <label className={fieldLabel} htmlFor={`${id}-title`}>{t("manager:submissions.editor.quizTitle")}</label>
      <Input ref={titleInput} id={`${id}-title`} value={title} onChange={(event) => setTitle(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setTitle(null)}>{t("common:back")}</Button>
        <Button type="submit" variant="secondary" size="sm" disabled={!validTitle(title.trim())}>
          {t("manager:submissions.editor.select")}
        </Button>
      </div>
    </form>
  ) : (
    <div className="flex flex-col gap-2">
      <SearchField id={`${id}-search`} value={query} onChange={setQuery}
        placeholder={t("manager:submissions.editor.search")} />
      <Button type="button" size="sm" variant="ghost" className="justify-start aria-pressed:bg-surface-3"
        aria-pressed={value === "catalog"} onClick={() => select("catalog")}>{catalogLabel}</Button>
      <Button type="button" size="sm" variant="ghost" className="justify-start"
        onClick={() => setTitle(value.startsWith(TITLE_PREFIX) ? value.slice(TITLE_PREFIX.length) : "")}>
        {t("manager:submissions.editor.newQuiz")}
      </Button>
      {recent.length > 0 && (
        <div>
          <p className={fieldLabel}>{t("manager:submissions.editor.recent")}</p>
          <ul>{recent.map(quizButton)}</ul>
        </div>
      )}
      <div>
        <p className={fieldLabel}>{t("manager:submissions.editor.allQuizzes")}</p>
        {matches.length ? <ul>{matches.map(quizButton)}</ul> : (
          <p className="text-sm text-ink-subtle">{t("manager:submissions.editor.noQuizzes")}</p>
        )}
      </div>
    </div>
  )
  if (inline) return options

  return (
    <div className={clsx("min-w-0", variant ? "col-span-2" : "max-sm:w-full")}>
      <Button id={id + "-trigger"} type="button" variant={variant ? "ghost" : "secondary"}
        className={variant ? clsx("w-full rounded-sm", variant === "primary" ? "workspace-yellow text-ink"
          : "underline decoration-2 underline-offset-4") : "max-w-full sm:max-w-56"}
        onClick={() => changeOpen(true)} aria-haspopup="dialog"
        classNameContent={destinationLabel ? "flex flex-col items-start text-left" : undefined}
        aria-label={destinationLabel ? `${label} ${destinationLabel}` : label}>
        {destinationLabel ? <><span className="text-xs">{label}</span><span className="w-full truncate">{destinationLabel}</span></> : label}
      </Button>
      <DialogPanel open={open} onOpenChange={changeOpen} titleId={id + "-target"} contentId={id}
        title={label} size={variant ? "s" : "m"}>
        {options}
      </DialogPanel>
    </div>
  )
}
