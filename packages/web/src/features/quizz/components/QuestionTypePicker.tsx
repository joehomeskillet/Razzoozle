import clsx from "clsx"
import { useId, useRef, useState, type JSX, type KeyboardEvent } from "react"
import { useTranslation } from "react-i18next"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { rowFocusState, rowHoverState } from "@razzoozle/web/features/manager/components/console/rowStyles"
import { TYPE_GROUPS, TYPE_META_BY_ID, type QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (type: QuestionTypeKey) => void
  currentType?: QuestionTypeKey
  excludeTypes?: QuestionTypeKey[]
}

export function QuestionTypePicker({ open, onOpenChange, onPick, currentType, excludeTypes }: Props): JSX.Element {
  const { t } = useTranslation("quizz")
  const klassenEnabled = useManagerStore((state) => state.config?.klassenEnabled ?? false)
  const titleId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const picked = useRef<QuestionTypeKey | null>(null)
  const [focusedType, setFocusedType] = useState<QuestionTypeKey>()

  const columns = TYPE_GROUPS.map((groups) => groups.map(({ id, types }) => ({
    id,
    types: types.filter((type) =>
      type === currentType ||
      (!excludeTypes?.includes(type) && (klassenEnabled || !TYPE_META_BY_ID[type].requiresKlassen)),
    ),
  })).filter(({ types }) => types.length > 0))
  const firstType = columns.find((groups) => groups.length)?.[0]?.types[0]
  const tabStop = focusedType ?? currentType ?? firstType
  const label = t("quizz:type.selectType")

  const getOptions = () => Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])

  const handleOpenFocus = (event: Event) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const options = getOptions()
    const initial = options.find((option) => option.getAttribute("aria-selected") === "true") ?? options[0]
    if (initial) {
      event.preventDefault()
      initial.focus()
    }
  }

  const handleCloseFocus = (event: Event) => {
    event.preventDefault()
    opener.current?.focus()
    const type = picked.current
    picked.current = null
    setFocusedType(undefined)
    // Let the next field or confirmation dialog take focus after this modal closes.
    if (type !== null) onPick(type)
  }

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const options = getOptions()
    const index = options.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return

    let next: HTMLButtonElement | undefined
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = options[Math.min(index + 1, options.length - 1)]
        break
      case "ArrowLeft":
      case "ArrowUp":
        next = options[Math.max(0, index - 1)]
        break
      case "Home":
        next = options[0]
        break
      case "End":
        next = options[options.length - 1]
        break
      default:
        return
    }
    event.preventDefault()
    next?.focus()
  }

  return (
    <DialogPanel
      open={open}
      onOpenChange={onOpenChange}
      onOpenAutoFocus={handleOpenFocus}
      onCloseAutoFocus={handleCloseFocus}
      titleId={titleId}
      title={label}
      size="l"
    >
      <div
        ref={listRef}
        role="listbox"
        aria-labelledby={titleId}
        data-testid="question-type-list"
        onKeyDown={handleKeys}
        className="grid gap-4 sm:grid-cols-3"
      >
        {columns.map((groups, column) => (
          <div className="grid content-start gap-4" key={column}>
            {groups.map(({ id, types }) => {
              const heading = t(`quizz:typeGroup.${id}`)
              return (
                <div key={id} role="group" aria-label={heading} className="grid gap-1">
                  <p aria-hidden className="text-sm font-semibold text-ink-subtle">{heading}</p>
                  {types.map((type) => {
                    const { icon: Icon, labelKey, descKey } = TYPE_META_BY_ID[type]
                    const selected = type === currentType
                    const descriptionId = `${titleId}-${type}`
                    return (
                      <button
                        key={type}
                        type="button"
                        role="option"
                        aria-label={t(labelKey)}
                        aria-describedby={descriptionId}
                        aria-selected={selected}
                        tabIndex={type === tabStop ? 0 : -1}
                        data-testid={`question-type-option-${type}`}
                        onFocus={() => setFocusedType(type)}
                        onClick={() => {
                          picked.current = type
                          onOpenChange(false)
                        }}
                        className={clsx(
                          "flex min-h-13 w-full items-center gap-2 rounded-lg px-3 text-left transition-colors",
                          rowFocusState,
                          selected
                            ? "bg-accent-tint outline-2 -outline-offset-2 outline-brand-primary"
                            : clsx("bg-surface outline-1 -outline-offset-1 outline-line", rowHoverState),
                        )}
                      >
                        <Icon className="size-4 shrink-0 text-ink-muted" aria-hidden />
                        <span className="min-w-0 wrap-anywhere">
                          <span className="block text-base leading-5 font-medium text-ink">{t(labelKey)}</span>
                          <span id={descriptionId} className="block text-sm leading-4 text-ink-subtle">{t(descKey)}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </DialogPanel>
  )
}
