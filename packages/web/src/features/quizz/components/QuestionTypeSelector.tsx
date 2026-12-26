import {
  useRef,
  useEffect,
  useState,
  useCallback,
  useId,
  useLayoutEffect,
  type CSSProperties,
} from "react"
import { useTranslation } from "react-i18next"
import { createPortal } from "react-dom"
import { ChevronDown } from "lucide-react"
import Button from "@razzoozle/web/components/Button"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import { TYPE_META, TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import QuestionTypeDropdownList from "./QuestionTypeDropdownList"

export interface QuestionTypeSelectorProps {
  currentType: QuestionTypeKey
  onTypeChange: (next: QuestionTypeKey) => void
  excludeTypes?: QuestionTypeKey[]
  showDescription?: boolean
}

const POPOVER_GAP = 8
const POPOVER_VIEWPORT_PAD = 8
const INITIAL_OVERLAY_STYLE: CSSProperties = { position: "fixed", visibility: "hidden" }

/**
 * Calculate fixed position for the dropdown overlay, with flip-above logic.
 * The overlay fits the trigger column and stays within the viewport.
 */
function positionDropdown(
  triggerRect: DOMRect,
  contentHeight: number,
): CSSProperties {
  const viewportRight = window.innerWidth - POPOVER_VIEWPORT_PAD
  const left = Math.min(viewportRight, Math.max(POPOVER_VIEWPORT_PAD, triggerRect.left))
  const width = Math.max(0, Math.min(viewportRight, triggerRect.right) - left)

  const viewportBottom = window.innerHeight - POPOVER_VIEWPORT_PAD
  const belowTop = Math.max(POPOVER_VIEWPORT_PAD, triggerRect.bottom + POPOVER_GAP)
  const aboveBottom = Math.min(viewportBottom, triggerRect.top - POPOVER_GAP)
  const spaceBelow = viewportBottom - belowTop
  const spaceAbove = aboveBottom - POPOVER_VIEWPORT_PAD
  const placeAbove = spaceBelow < contentHeight && spaceAbove > spaceBelow
  const maxHeight = Math.max(0, placeAbove ? spaceAbove : spaceBelow)

  return {
    position: "fixed",
    left,
    zIndex: 50,
    width,
    maxHeight,
    ...(placeAbove
      ? { bottom: window.innerHeight - aboveBottom }
      : { top: belowTop }),
  }
}

function getListboxOptions(
  overlay: HTMLDivElement | null,
): HTMLButtonElement[] {
  if (!overlay?.querySelectorAll) return []
  return Array.from(
    overlay.querySelectorAll<HTMLButtonElement>('[role="option"]:not([disabled])'),
  )
}

function focusOption(option: HTMLButtonElement | undefined) {
  if (!option) return
  option.focus()
  option.scrollIntoView?.({ block: "nearest" })
}

/**
 * QuestionTypeSelector — Dropdown-based question type picker.
 *
 * Renders TYPE_META grouped by TYPE_CATEGORIES in a dropdown overlay with Portal.
 * Portal positioning: above scroll containers (right sidebar).
 * Full A11y: listbox role, option semantics, arrow/Home/End navigation,
 * Escape to close with focus restoration, click-outside to close.
 */
export function QuestionTypeSelector({
  currentType,
  onTypeChange,
  excludeTypes = [],
  showDescription = false,
}: QuestionTypeSelectorProps) {
  const { t } = useTranslation("quizz")
  const config = useManagerStore((s) => s.config)
  const klassenEnabled = config?.klassenEnabled ?? false
  const listboxId = useId()
  const descriptionId = `${listboxId}-description`
  const classModeHintId = `${listboxId}-classes`
  const showClassModeHint = !klassenEnabled && TYPE_META.some(({ id, requiresKlassen }) =>
    requiresKlassen && id !== currentType && !excludeTypes.includes(id))

  const triggerRef = useRef<HTMLButtonElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const pendingFocusTargetRef = useRef<"selected" | "first" | "last">(
    "selected",
  )
  const [isOpen, setIsOpen] = useState(false)
  const [style, setStyle] = useState(INITIAL_OVERLAY_STYLE)

  const currentTypeMeta = Object.hasOwn(TYPE_META_BY_ID, currentType) ? TYPE_META_BY_ID[currentType] : undefined
  const CurrentTypeIcon = currentTypeMeta?.icon

  // Update overlay position on open, resize, scroll
  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    const overlay = overlayRef.current
    if (!trigger || !overlay || !isOpen) return

    const listbox = overlay.firstElementChild
    const clippedHeight = listbox ? listbox.scrollHeight - listbox.clientHeight : 0
    const anchor = trigger.parentElement ?? trigger
    const next = positionDropdown(anchor.getBoundingClientRect(), overlay.getBoundingClientRect().height + clippedHeight)
    setStyle({ ...next, visibility: "visible" })
  }, [isOpen])

  useLayoutEffect(() => {
    updatePosition()
  }, [updatePosition, isOpen])

  const focusTargetInOverlay = (mode: "selected" | "first" | "last") => {
    const options = getListboxOptions(overlayRef.current)
    if (options.length === 0) return

    const targetOption =
      mode === "first"
        ? options[0]
        : mode === "last"
          ? options[options.length - 1]
          : options.find((el) => el.getAttribute("aria-selected") === "true") ??
            options[0]

    focusOption(targetOption)
  }

  // Focus after the positioning render has made the options visible.
  useLayoutEffect(() => {
    if (!isOpen || style.visibility !== "visible") return
    focusTargetInOverlay(pendingFocusTargetRef.current)
  }, [isOpen, style.visibility])

  // Capture-phase Escape handler so closing the dropdown never closes an outer modal
  useEffect(() => {
    if (!isOpen) return

    const onCaptureEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }

    window.addEventListener("keydown", onCaptureEscape, true)
    return () => window.removeEventListener("keydown", onCaptureEscape, true)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return

    const onScrollOrResize = () => updatePosition()
    window.addEventListener("resize", onScrollOrResize)
    window.addEventListener("scroll", onScrollOrResize, true)
    return () => {
      window.removeEventListener("resize", onScrollOrResize)
      window.removeEventListener("scroll", onScrollOrResize, true)
    }
  }, [updatePosition, isOpen])

  // Close on click outside (type cast to HTMLElement for ref array compatibility)
  useOnClickOutside({
    ref: [
      triggerRef as React.RefObject<HTMLElement>,
      overlayRef as React.RefObject<HTMLElement>,
    ],
    handler: () => {
      if (isOpen) {
        setIsOpen(false)
      }
    },
  })

  const openWithFocus = (mode: "selected" | "first" | "last") => {
    pendingFocusTargetRef.current = mode
    if (isOpen) {
      focusTargetInOverlay(mode)
    } else {
      setStyle(INITIAL_OVERLAY_STYLE)
      setIsOpen(true)
    }
  }

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      openWithFocus("selected")
      return
    }

    if (e.key === "Home") {
      e.preventDefault()
      openWithFocus("first")
      return
    }

    if (e.key === "End") {
      e.preventDefault()
      openWithFocus("last")
      return
    }

    if (e.key === "Escape" && isOpen) {
      e.preventDefault()
      e.stopPropagation()
      setIsOpen(false)
      triggerRef.current?.focus()
    }
  }

  // Handle keyboard navigation inside the open listbox
  const handleOverlayKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const options = getListboxOptions(overlayRef.current)
    const active = document.activeElement as HTMLButtonElement | null
    const currentIdx = active ? options.indexOf(active) : -1

    if (e.key === "ArrowDown") {
      e.preventDefault()
      const nextIdx =
        currentIdx < 0 ? 0 : Math.min(currentIdx + 1, options.length - 1)
      focusOption(options[nextIdx])
      return
    }

    if (e.key === "ArrowUp") {
      e.preventDefault()
      const prevIdx =
        currentIdx < 0
          ? options.length - 1
          : Math.max(currentIdx - 1, 0)
      focusOption(options[prevIdx])
      return
    }

    if (e.key === "Home") {
      e.preventDefault()
      focusOption(options[0])
      return
    }

    if (e.key === "End") {
      e.preventDefault()
      focusOption(options[options.length - 1])
      return
    }

    if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      setIsOpen(false)
      triggerRef.current?.focus()
      return
    }

    if (e.key === "Tab") {
      e.stopPropagation()
      setIsOpen(false)
      triggerRef.current?.focus()
      return
    }

    if (
      (e.key === "Enter" || e.key === " ") &&
      active &&
      active.getAttribute("role") === "option"
    ) {
      e.preventDefault()
      active.click()
    }
  }

  const handleTriggerClick = () => {
    if (isOpen) {
      setIsOpen(false)
    } else {
      openWithFocus("selected")
    }
  }

  const handleOptionSelect = (typeId: QuestionTypeKey) => {
    setIsOpen(false)
    triggerRef.current?.focus()
    onTypeChange(typeId)
  }

  const selectTypeLabel = t("quizz:type.selectType")
  const currentTypeLabel = currentTypeMeta ? t(currentTypeMeta.labelKey) : ""
  const triggerAriaLabel = currentTypeLabel
    ? `${selectTypeLabel}: ${currentTypeLabel}`
    : selectTypeLabel

  return (
    <div className="min-w-0">
      {/* Trigger Button */}
      <Button
        ref={triggerRef}
        type="button"
        variant="secondary"
        className="w-full aria-expanded:bg-accent-tint"
        classNameContent="w-full justify-between text-left"
        data-testid="question-type-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={triggerAriaLabel}
        aria-describedby={showDescription && currentTypeMeta ? descriptionId : undefined}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="flex min-w-0 items-center gap-2">
          {CurrentTypeIcon && (
            <CurrentTypeIcon className="size-5 shrink-0" aria-hidden />
          )}
          <span className="min-w-0 wrap-anywhere">{currentTypeLabel || selectTypeLabel}</span>
        </span>
        <ChevronDown className={isOpen ? "rotate-180" : undefined} aria-hidden />
      </Button>
      {showDescription && currentTypeMeta && (
        <p id={descriptionId} className="mt-1 text-xs text-ink-subtle">{t(currentTypeMeta.descKey)}</p>
      )}

      {/* Dropdown Overlay (Portal) */}
      {isOpen &&
        createPortal(
          <div
            ref={overlayRef}
            style={style}
            onKeyDown={handleOverlayKeyDown}
            className="console-shell flex flex-col overflow-hidden rounded-theme border border-hairline bg-surface shadow-flat"
          >
            <div
              id={listboxId}
              role="listbox"
              aria-label={selectTypeLabel}
              aria-describedby={showClassModeHint ? classModeHintId : undefined}
              data-testid="question-type-list"
              className="console-scroll min-h-0 overflow-y-auto overscroll-contain p-1"
            >
              <QuestionTypeDropdownList
                currentType={currentType}
                onSelect={handleOptionSelect}
                excludeTypes={excludeTypes}
                klassenEnabled={klassenEnabled}
              />
            </div>
            {showClassModeHint && (
              <p id={classModeHintId} className="shrink-0 border-t border-hairline px-3 py-2 text-xs text-ink-subtle">
                {t("quizz:type.classModeHint")}
              </p>
            )}
          </div>,
          triggerRef.current?.closest('[role="dialog"], dialog') ?? document.body,
        )}
    </div>
  )
}

export default QuestionTypeSelector
