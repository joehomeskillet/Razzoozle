import Button from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import Input from "@razzoozle/web/components/Input"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import clsx from "clsx"
import { ChevronDown, Plus, Undo2, X } from "lucide-react"
import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type PropsWithChildren,
} from "react"
import { useTranslation } from "react-i18next"
import { MathInput } from "./MathInput"

export const QUESTION_TEXT_ID = "question-text"

// Fields in a folded section cannot take the focus.
const FIELDS = 'input:not([type="radio"], [type="checkbox"]):not(:disabled):not(details:not([open]) *)'

/** Enter moves on to the next field. In the last one it does nothing. */
export const focusNextField = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key !== "Enter" || event.defaultPrevented || isComposingKey(event)) return
  const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FIELDS))
  const index = fields.indexOf(event.target as HTMLElement)
  if (index < 0) return
  event.preventDefault()
  fields[index + 1]?.focus()
}

/** Enter in the question text continues in the form of its type. */
export const focusFirstField = () =>
  document.querySelector<HTMLElement>(`[data-editor-fields] :is(${FIELDS}, textarea)`)?.focus()

type EditorCardProps = PropsWithChildren<{ title?: string; hint?: string }>

/** The one frame around the form of every question type. */
export const EditorCard = ({ title, hint, children }: EditorCardProps) => (
  <Card>
    {(title || hint) && (
      <div className="flex flex-col gap-1">
        {title && <h3 className="text-base font-semibold text-ink">{title}</h3>}
        {hint && <p className="text-sm text-ink-subtle">{hint}</p>}
      </div>
    )}
    {children && (
      <div data-editor-fields className="flex flex-col gap-4" onKeyDown={focusNextField}>
        {children}
      </div>
    )}
  </Card>
)

type IssuePath = readonly (string | number)[]

interface FieldIssueProps {
  /** The control carries the same id as `data-field-message`. */
  id: string
  /** Where the field lives in the question, as in a validation issue. */
  path: IssuePath
  className?: string
}

/** Why the last save failed at this field. An issue without an index means the first one. */
export const FieldIssue = ({ id, path, className = "text-status-offline-text" }: FieldIssueProps) => {
  const { issue } = useContext(EditorFeedbackContext)
  if (!issue || !path.every((part, i) => part === (issue.path[i] ?? 0))) return null

  return (
    <p id={id} className={clsx("text-sm font-medium", className)}>
      {issue.message}
    </p>
  )
}

type EntryInputProps = ComponentProps<typeof Input> & { path: IssuePath }

/** A text field of an editor row, with room for its own error. */
export const EntryInput = ({ className, path, ...props }: EntryInputProps) => {
  const messageId = useId()

  return (
    <div className={clsx("flex min-w-0 flex-1 flex-col gap-1", className)}>
      <Input
        data-field-message={messageId}
        data-issue-path={path.join(".")}
        className="w-full aria-invalid:border-status-offline-text"
        {...props}
      />
      <FieldIssue id={messageId} path={path} />
    </div>
  )
}

type MathEntryProps = ComponentProps<typeof MathInput> & { path: IssuePath }

/** The same row field for text that may contain formulas. */
export const MathEntry = ({ className, path, ...props }: MathEntryProps) => {
  const messageId = useId()

  return (
    <div className={clsx("flex min-w-0 flex-1 flex-col gap-1", className)}>
      <MathInput data-field-message={messageId} data-issue-path={path.join(".")} {...props} />
      <FieldIssue id={messageId} path={path} />
    </div>
  )
}

/** Without its row, the focus of a keyboard user goes to where rows are added. */
const keepKeyboardFocus = (event: MouseEvent<HTMLButtonElement>) => {
  if (event.detail !== 0) return
  const button = event.currentTarget
  // The options of a blank or a pair are a group of their own.
  const list = button.closest("fieldset, [data-editor-fields]")
  window.requestAnimationFrame(() => {
    if (button.isConnected || !list) return
    Array.from(list.querySelectorAll<HTMLElement>("[data-add-entry]:not(:disabled)")).at(-1)?.focus()
  })
}

interface RemoveButtonProps {
  label: string
  onClick: () => void
  /** Colours for a surface of its own, such as an answer tile. */
  className?: string
}

/**
 * Rendered only while there is something to spare. Not `Button danger`: on
 * /submit, outside the console, that is solid red.
 */
export const RemoveButton = ({
  label,
  onClick,
  className = "bg-status-offline-bg text-status-offline-text enabled:hover:bg-surface-2 in-[.console-shell]:enabled:hover:bg-danger-hover",
}: RemoveButtonProps) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={(event) => {
      keepKeyboardFocus(event)
      onClick()
    }}
    className={clsx("flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors", className)}
  >
    <X className="size-5" aria-hidden />
  </button>
)

type AddButtonProps = Omit<ComponentProps<typeof Button>, "variant" | "size" | "children"> & {
  label: string
}

/** The cursor goes on to where typing continues: the entry field if there is one, else the new row. */
const focusAdded = (button: HTMLButtonElement) => {
  const group = "fieldset, [data-editor-fields]"
  const list = button.closest(group)
  if (!list) return
  // The options of other pairs and blanks are rendered anew and must not count.
  const fields = () => Array.from(list.querySelectorAll<HTMLElement>(FIELDS)).filter((field) => field.closest(group) === list)
  const before = new Set(fields())
  window.requestAnimationFrame(() => {
    const after = fields()
    const target = after.find((field) => field.matches("[data-add-entry]")) ?? after.find((field) => !before.has(field))
    target?.focus()
  })
}

export const AddButton = ({ label, ...props }: AddButtonProps) => (
  <Button data-add-entry variant="secondary" size="sm" className="w-full" {...props} onClickCapture={(event) => focusAdded(event.currentTarget)}>
    <Plus aria-hidden />
    <span>{label}</span>
  </Button>
)

/**
 * The entry removed last, until the number of entries changes again.
 * Text typed into the others in the meantime stays.
 */
export const useRemoved = <T,>(count: number) => {
  const [removed, setRemoved] = useState<{ count: number; entry: T } | null>(null)

  return [
    removed?.count === count ? removed.entry : null,
    (entry: T | null) => setRemoved(entry && { count: count - 1, entry }),
  ] as const
}

export const insertAt = <T,>(list: T[], index: number, entry: T): T[] => [
  ...list.slice(0, index),
  entry,
  ...list.slice(index),
]

export const UndoNotice = ({ label, onUndo }: { label?: string; onUndo: () => void }) => {
  const { t } = useTranslation("quizz")

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span role="status" className="text-sm text-ink-muted">
        {label ?? t("quizz:editor.entryRemoved")}
      </span>
      <Button variant="secondary" size="sm" onClick={onUndo}>
        <Undo2 aria-hidden />
        <span>{t("quizz:editor.undo")}</span>
      </Button>
    </div>
  )
}

/** Rarely needed fields. `open` only ever opens: clearing a field must not fold it away. */
export const Disclosure = ({
  label,
  open = false,
  summaryClassName,
  children,
}: PropsWithChildren<{ label: string; open?: boolean; summaryClassName?: string }>) => {
  const details = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    if (open && details.current) details.current.open = true
  }, [open])

  return (
    <details ref={details} className="group w-full min-w-0 flex-1">
      <summary className={clsx("flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg text-sm font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden", summaryClassName)}>
        <ChevronDown className="size-5 shrink-0 group-open:rotate-180" aria-hidden />
        {label}
      </summary>
      <div className="flex flex-col gap-2 pt-2">{children}</div>
    </details>
  )
}
