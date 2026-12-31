import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import clsx from "clsx"
import { X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

export interface SelectionBarProps {
  /** Id of the tick box, also its test id. */
  id: string
  emptyFocusId?: string
  /** Name of the toolbar, without the count: the bar shows and announces it once. */
  label: string
  selectedCount: number
  totalCount: number
  allSelected: boolean
  someSelected: boolean
  onToggleAll: () => void
  onClear: () => void
  actions: readonly ListRowAction[]
  "data-testid"?: string
}

// One action is always a word. Several stay in the menu below sm, and further up until the
// longest of the six languages fits on the line: three from md, four from lg.
// No range syntax in the query: Chrome 100 and iOS 16.0 do not know it.
const wordsQuery = (count: number) => `(min-width: ${count > 3 ? 64 : 48}rem)`

/**
 * The one line above a list with multiple selection: "select all" at rest, count
 * and actions once something is selected. Always 44px high, so the list below
 * never moves. The tick box stands above the tick boxes of the rows.
 */
export function SelectionBar({
  id,
  emptyFocusId,
  label,
  selectedCount,
  totalCount,
  allSelected,
  someSelected,
  onToggleAll,
  onClear,
  actions,
  "data-testid": dataTestId,
}: SelectionBarProps) {
  const { t } = useTranslation()
  const query = wordsQuery(actions.length)
  const [roomy, setRoomy] = useState(() => globalThis.matchMedia?.(query).matches ?? true)
  const checkboxRef = useRef<HTMLInputElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const trackFocusOnRemoval = useCallback((bar: HTMLDivElement | null) => {
    if (!bar || !emptyFocusId) return
    return () => {
      // A delayed reply can remove the bar after a dialog has returned focus to it.
      const checkbox = checkboxRef.current
      if (checkbox && checkbox === document.activeElement) document.getElementById(emptyFocusId)?.focus()
    }
  }, [emptyFocusId])

  useEffect(() => {
    const media = globalThis.matchMedia?.(query)
    if (!media) return
    setRoomy(media.matches)
    const onChange = () => {
      // Words and menu replace each other and would take the focus with them.
      if (actionsRef.current?.contains(document.activeElement)) checkboxRef.current?.focus()
      setRoomy(media.matches)
    }
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [query])

  if (totalCount === 0 && selectedCount === 0) return null

  const active = selectedCount > 0
  const selectAll = t("manager:bulk.selectAll")

  return (
    <div
      ref={trackFocusOnRemoval}
      role={active ? "toolbar" : undefined}
      aria-label={active ? label : undefined}
      data-testid={dataTestId}
      className={clsx(
        "flex h-11 shrink-0 items-center gap-1 pl-4 text-sm text-ink sm:gap-3 sm:pr-4",
        active && "bg-accent-tint",
      )}
    >
      <div className="flex shrink-0 items-center gap-3 whitespace-nowrap">
        <label className="flex h-11 cursor-pointer items-center gap-3">
          <span className="flex size-11 items-center justify-center">
            <Checkbox
              ref={checkboxRef}
              id={id}
              data-testid={id}
              aria-label={selectAll}
              checked={allSelected}
              indeterminate={someSelected}
              onChange={onToggleAll}
            />
          </span>
          {!active && <span>{selectAll}</span>}
        </label>
        <span aria-live="polite" className="font-semibold tabular-nums">
          {active && t("manager:bulk.selected", { count: selectedCount })}
        </span>
      </div>

      {active && (
        <>
          <div ref={actionsRef} className="flex min-w-0 items-center gap-1">
            {roomy || actions.length <= 1 ? (
              actions.map(({ key, label: word, onClick, disabled, title, destructive, testId, className }) => (
                <Button
                  key={key}
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onClick}
                  disabled={disabled}
                  aria-label={title}
                  title={title ?? word}
                  data-testid={testId}
                  className={clsx(
                    "min-w-0 px-2 sm:px-3",
                    destructive && "text-status-offline-text hover:bg-status-offline-bg active:bg-danger-pressed",
                    className,
                  )}
                  classNameContent="truncate"
                >
                  {word}
                </Button>
              ))
            ) : (
              <OverflowMenu actions={actions} />
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("manager:bulk.clearSelection")}
            className="ml-auto shrink-0 max-sm:w-11 max-sm:px-0"
            onClick={() => {
              // This button disappears together with the selection.
              checkboxRef.current?.focus()
              onClear()
            }}
          >
            <X aria-hidden className="sm:hidden" />
            <span className="max-sm:sr-only">{t("manager:bulk.clearSelection")}</span>
          </Button>
        </>
      )}
    </div>
  )
}
