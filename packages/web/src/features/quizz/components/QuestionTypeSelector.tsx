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
import clsx from "clsx"
import { ChevronDown } from "lucide-react"
import type { QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import { TYPE_META } from "@razzoozle/web/lib/questionTypeMeta"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import QuestionTypeDropdownList from "./QuestionTypeDropdownList"
import {
  rowShellBase,
  rowRestState,
  rowHoverState,
  rowSelectedState,
  rowFocusState,
  rowShellDensity,
} from "@razzoozle/web/features/manager/components/console/rowStyles"

export interface QuestionTypeSelectorProps {
  currentType: QuestionTypeKey
  onTypeChange: (next: QuestionTypeKey) => void
  excludeTypes?: QuestionTypeKey[]
}

const POPOVER_GAP = 8
const POPOVER_VIEWPORT_PAD = 8
const OVERLAY_MIN_WIDTH = 240 // px: Mindestbreite damit Inhalte lesbar bleiben (ca. 20 chars @ 12px)

/**
 * Calculate fixed position for the dropdown overlay, with flip-above logic.
 * Overlay-Breite wird an triggerRect.width gekoppelt (mit MIN_WIDTH- und Viewport-Constraint).
 */
function positionDropdown(
  triggerRect: DOMRect,
  contentRect: { width: number; height: number },
): CSSProperties {
  const maxViewportWidth = Math.max(
    0,
    window.innerWidth - POPOVER_VIEWPORT_PAD * 2,
  )
  const overlayWidth = Math.min(
    Math.max(triggerRect.width, OVERLAY_MIN_WIDTH),
    maxViewportWidth,
  )

  const spaceBelow = window.innerHeight - triggerRect.bottom - POPOVER_GAP
  const placeAbove =
    spaceBelow < contentRect.height && triggerRect.top > spaceBelow

  let top = placeAbove
    ? triggerRect.top - contentRect.height - POPOVER_GAP
    : triggerRect.bottom + POPOVER_GAP

  let left = triggerRect.left
  const maxLeft = window.innerWidth - overlayWidth - POPOVER_VIEWPORT_PAD
  left = Math.max(POPOVER_VIEWPORT_PAD, Math.min(left, maxLeft))

  const maxTop = window.innerHeight - contentRect.height - POPOVER_VIEWPORT_PAD
  top = Math.max(POPOVER_VIEWPORT_PAD, Math.min(top, maxTop))

  return { position: "fixed", top, left, zIndex: 50, width: overlayWidth }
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
}: QuestionTypeSelectorProps) {
  const { t } = useTranslation("quizz")
  const config = useManagerStore((s) => s.config)
  const klassenEnabled = config?.klassenEnabled ?? false
  const listboxId = useId()

  const triggerRef = useRef<HTMLButtonElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const pendingFocusTargetRef = useRef<"selected" | "first" | "last">(
    "selected",
  )
  const [isOpen, setIsOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({
    position: "fixed",
    top: -9999,
    left: -9999,
    zIndex: 50,
    visibility: "hidden",
  })

  // Get the current type's metadata for the trigger display
  const currentTypeMeta = TYPE_META.find((t) => t.id === currentType)
  const CurrentTypeIcon = currentTypeMeta?.icon

  // Update overlay position on open, resize, scroll
  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    const overlay = overlayRef.current
    if (!trigger || !overlay || !isOpen) return

    const next = positionDropdown(
      trigger.getBoundingClientRect(),
      overlay.getBoundingClientRect(),
    )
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

  // Move focus into the listbox when it opens
  useEffect(() => {
    if (!isOpen) return
    focusTargetInOverlay(pendingFocusTargetRef.current)
  }, [isOpen])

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
      e.preventDefault()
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

  const selectTypeLabel = t("quizz:type.selectType", {
    defaultValue: "Fragetyp wählen",
  })
  const currentTypeLabel = currentTypeMeta ? t(currentTypeMeta.labelKey) : ""
  const triggerAriaLabel = currentTypeLabel
    ? `${selectTypeLabel}: ${currentTypeLabel}`
    : selectTypeLabel

  return (
    <div className="min-w-0">
      {/* Visible hint label (trigger keeps aria-label with label + current value) */}
      <div
        aria-hidden="true"
        className="mb-2 py-1 text-xs font-semibold text-[var(--ink-subtle)]"
      >
        {selectTypeLabel}
      </div>

      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        data-testid="question-type-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={triggerAriaLabel}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
        className={clsx(
          rowShellBase,
          "min-h-11 w-full",
          rowShellDensity.compact,
          "flex items-center justify-between gap-3",
          "transition-colors",
          isOpen ? rowSelectedState : clsx(rowRestState, rowHoverState, rowFocusState),
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          {CurrentTypeIcon && (
            <CurrentTypeIcon className="size-4 shrink-0 text-[var(--ink-muted)]" />
          )}
          <span className="truncate text-sm font-medium text-[var(--ink)]">
            {currentTypeMeta && t(currentTypeMeta.labelKey)}
          </span>
        </div>
        <ChevronDown
          className={clsx(
            "size-4 shrink-0 text-[var(--ink-muted)] transition-transform",
            isOpen && "rotate-180",
          )}
        />
      </button>

      {/* Dropdown Overlay (Portal) */}
      {isOpen &&
        createPortal(
          <div
            ref={overlayRef}
            id={listboxId}
            role="listbox"
            aria-label={selectTypeLabel}
            data-testid="question-type-list"
            style={style}
            onKeyDown={handleOverlayKeyDown}
            className="console-shell console-scroll max-h-96 overflow-y-auto rounded-lg border border-[var(--line)] bg-[var(--surface)] shadow-lg"
          >
            <QuestionTypeDropdownList
              currentType={currentType}
              onSelect={handleOptionSelect}
              excludeTypes={excludeTypes}
              klassenEnabled={klassenEnabled}
            />
          </div>,
          document.body,
        )}
    </div>
  )
}

export default QuestionTypeSelector
