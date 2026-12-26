import Markdown from "@razzoozle/web/components/Markdown"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import * as Dialog from "@radix-ui/react-dialog"
import clsx from "clsx"
import { X } from "lucide-react"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "./types"

// CSS-only tap scale-down. Solo intentionally omits this — pre-existing
// per-variant drift, preserved as-is (not "fixed" here).
const PRESS_FEEDBACK =
  "transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"

/**
 * Bottom sheet when the viewport is narrow or as short as an iPhone 8 (375×667).
 * A wide but short window still cannot fit the popover over the question.
 */
const SHEET_QUERY = "(max-width: 767px), (max-height: 667px)"
const POPOVER_GAP = 8
const POPOVER_VIEWPORT_PAD = 8

/**
 * WortartenPicker value — one POS choice per sentence token (null = unset),
 * plus which token's POS picker is currently expanded (one at a time).
 */
export interface WortartenValue {
  choices: Array<string | null>
  openTokenIndex: number | null
}

interface Props extends AnswerViewProps<WortartenValue> {
  /** Source sentence (markdown). Server-provided, optional. */
  sentence?: string
  // Whitespace tokens of the sentence — server-split, NEVER re-split here
  // (emoji/grapheme safety — see memory `emoji_grapheme_vs16`).
  tokens?: string[]
  /** Fixed POS label set the player picks from. */
  posSet?: string[]
  /** Indices of tokens that are disabled (not scored/clickable). */
  disabledTokens?: number[]
  /** Solo: the server has the answer. Partly right answers carry no feedback. */
  submitted?: boolean
}

function usePrefersSheet(): boolean {
  const [sheet, setSheet] = useState(
    () => typeof window !== "undefined" && window.matchMedia(SHEET_QUERY).matches,
  )

  useEffect(() => {
    if (typeof window === "undefined") return
    const mql = window.matchMedia(SHEET_QUERY)
    const onChange = () => setSheet(mql.matches)
    onChange()
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return sheet
}

/** Fixed popover coords from token rect; flip above when short on space below. */
function positionPopover(
  anchor: DOMRect,
  content: { width: number; height: number },
): CSSProperties {
  const spaceBelow = window.innerHeight - anchor.bottom - POPOVER_GAP
  const placeAbove =
    spaceBelow < content.height && anchor.top > spaceBelow

  let top = placeAbove
    ? anchor.top - content.height - POPOVER_GAP
    : anchor.bottom + POPOVER_GAP

  let left = anchor.left + anchor.width / 2 - content.width / 2
  const maxLeft = window.innerWidth - content.width - POPOVER_VIEWPORT_PAD
  left = Math.max(POPOVER_VIEWPORT_PAD, Math.min(left, maxLeft))

  const maxTop = window.innerHeight - content.height - POPOVER_VIEWPORT_PAD
  top = Math.max(POPOVER_VIEWPORT_PAD, Math.min(top, maxTop))

  return { position: "fixed", top, left, zIndex: 50 }
}

interface PosOptionGridProps {
  tokenIndex: number
  posSet: string[]
  testIdPrefix: string
  isSolo: boolean
  onSelect: (tokenIndex: number, pos: string) => void
  /** Set while the sheet fades out: Enter still reaches the focused option. */
  disabled?: boolean
  /** Extra classes for layout (sheet grid vs popover wrap). */
  className?: string
  firstOptionRef?: RefObject<HTMLButtonElement | null>
}

function PosOptionGrid({
  tokenIndex,
  posSet,
  testIdPrefix,
  isSolo,
  onSelect,
  disabled = false,
  className,
  firstOptionRef,
}: PosOptionGridProps) {
  const { t } = useTranslation()
  return (
    <div className={className}>
      {posSet.map((pos, index) => (
        <button
          key={pos}
          ref={index === 0 ? firstOptionRef : undefined}
          type="button"
          disabled={disabled}
          data-testid={`${testIdPrefix}wortarten-pos-${tokenIndex}-${pos}`}
          onClick={() => onSelect(tokenIndex, pos)}
          className={clsx(
            ANSWER_TILE_SURFACE,
            "min-h-11 min-w-11 px-3 py-2 text-sm font-medium wrap-anywhere text-[color:var(--game-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary",
            !isSolo && PRESS_FEEDBACK,
          )}
        >
          {t(`quizz:wortarten.pos.${pos}`, pos)}
        </button>
      ))}
    </div>
  )
}

interface MobileSheetProps {
  open: boolean
  tokenLabel: string
  tokenIndex: number
  posSet: string[]
  testIdPrefix: string
  isSolo: boolean
  onRestoreFocus: () => void
  onClose: () => void
  onSelect: (tokenIndex: number, pos: string) => void
}

function MobileBottomSheet({
  open,
  tokenLabel,
  tokenIndex,
  posSet,
  testIdPrefix,
  isSolo,
  onRestoreFocus,
  onClose,
  onSelect,
}: MobileSheetProps) {
  const { t } = useTranslation()
  const titleId = `${testIdPrefix}wortarten-sheet-title`
  // Radix handles Escape and both focus moves (see Content): the sheet stays
  // mounted while closed, so listeners of its own would never stop.
  const firstOptionRef = useRef<HTMLButtonElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const handleOpenAutoFocus = useCallback((event: Event) => {
    if (firstOptionRef.current) {
      event.preventDefault()
      firstOptionRef.current.focus()
    }
  }, [])
  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault()
      onRestoreFocus()
    },
    [onRestoreFocus],
  )

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          ref={backdropRef}
          className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-40 bg-black/40"
        />
        <Dialog.Content
          aria-labelledby={titleId}
          aria-describedby={undefined}
          data-testid={`${testIdPrefix}wortarten-sheet`}
          onOpenAutoFocus={handleOpenAutoFocus}
          onCloseAutoFocus={handleCloseAutoFocus}
          // The backdrop lets taps through while the sheet fades out. Without this,
          // the tap that opens the next word would also close its sheet again.
          onPointerDownOutside={(event) => {
            if (event.target !== backdropRef.current) event.preventDefault()
          }}
          style={{ "--game-fg": "#0E1120" } as CSSProperties}
          className={clsx(
            ANSWER_TILE_SURFACE,
            "fixed inset-x-0 bottom-0 z-50 max-h-dvh touch-pan-y overflow-y-auto rounded-t-2xl border-b-0 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[var(--shadow-flat)] outline-none",
            "data-[state=open]:animate-sheet-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none!",
          )}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <Dialog.Title
              id={titleId}
              className="truncate text-base font-semibold text-[color:var(--game-fg)]"
            >
              {tokenLabel}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className={clsx(
                  "flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-theme)] text-[color:var(--game-fg)]/70 hover:text-[color:var(--game-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                  PRESS_FEEDBACK,
                )}
                aria-label={t("common:close")}
              >
                <X className="size-5" aria-hidden />
              </button>
            </Dialog.Close>
          </div>
          <PosOptionGrid
            tokenIndex={tokenIndex}
            posSet={posSet}
            testIdPrefix={testIdPrefix}
            isSolo={isSolo}
            onSelect={onSelect}
            disabled={!open}
            firstOptionRef={firstOptionRef}
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

interface DesktopPopoverProps {
  tokenIndex: number
  posSet: string[]
  testIdPrefix: string
  isSolo: boolean
  anchorRef: RefObject<HTMLButtonElement | null>
  onRestoreFocus: () => void
  onClose: () => void
  onSelect: (tokenIndex: number, pos: string) => void
}

function DesktopPopover({
  tokenIndex,
  posSet,
  testIdPrefix,
  isSolo,
  anchorRef,
  onRestoreFocus,
  onClose,
  onSelect,
}: DesktopPopoverProps) {
  const { t } = useTranslation()
  const popoverRef = useRef<HTMLDivElement>(null)
  const firstOptionRef = useRef<HTMLButtonElement>(null)
  const [style, setStyle] = useState<CSSProperties>({
    position: "fixed",
    top: -9999,
    left: -9999,
    zIndex: 50,
    visibility: "hidden",
  })

  const updatePosition = useCallback(() => {
    const anchorEl = anchorRef.current
    const popEl = popoverRef.current
    if (!anchorEl || !popEl) return
    const next = positionPopover(
      anchorEl.getBoundingClientRect(),
      popEl.getBoundingClientRect(),
    )
    setStyle({ ...next, visibility: "visible" })
  }, [anchorRef])

  useLayoutEffect(() => {
    updatePosition()
  }, [updatePosition, posSet, tokenIndex])

  // Focus only once the popover is positioned and visible in the DOM.
  useLayoutEffect(() => {
    if (style.visibility !== "visible") return
    const target = firstOptionRef.current ?? popoverRef.current
    target?.focus()
  }, [style.visibility, tokenIndex])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog above the popover has taken this Escape already.
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation?.()
      onClose()
      onRestoreFocus()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [onClose, onRestoreFocus])

  const handleOptionSelect = useCallback(
    (idx: number, pos: string) => {
      onSelect(idx, pos)
      onRestoreFocus()
    },
    [onSelect, onRestoreFocus],
  )

  useEffect(() => {
    const onScrollOrResize = () => updatePosition()
    window.addEventListener("resize", onScrollOrResize)
    // Capture scroll from nested containers too.
    window.addEventListener("scroll", onScrollOrResize, true)
    return () => {
      window.removeEventListener("resize", onScrollOrResize)
      window.removeEventListener("scroll", onScrollOrResize, true)
    }
  }, [updatePosition])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (popoverRef.current?.contains(target)) return
      // Token button toggles via its own onClick — do not close here.
      if (anchorRef.current?.contains(target)) return
      onClose()
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
    }
  }, [anchorRef, onClose])

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return
        const options = event.currentTarget.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        )
        const first = options[0]
        const last = options[options.length - 1]
        if (
          !first ||
          event.target === event.currentTarget ||
          event.target === (event.shiftKey ? first : last)
        ) {
          event.preventDefault()
          const target = event.shiftKey ? last : first
          target?.focus()
        }
      }}
      data-testid={`${testIdPrefix}wortarten-popover`}
      aria-label={t("quizz:wortarten.selectLabel")}
      style={{ ...style, "--game-fg": "#0E1120" } as CSSProperties}
      className={clsx(ANSWER_TILE_SURFACE, "max-w-[16rem] p-2")}
    >
      <PosOptionGrid
        tokenIndex={tokenIndex}
        posSet={posSet}
        testIdPrefix={testIdPrefix}
        isSolo={isSolo}
        onSelect={handleOptionSelect}
        firstOptionRef={firstOptionRef}
        className="flex flex-wrap justify-center gap-1"
      />
    </div>,
    document.body,
  )
}

/**
 * WortartenPicker — sentence-token tap-to-open POS picker (MP + Solo).
 *
 * Pure props: no socket/store access, no sound/haptics. `onChange` carries
 * local UI state only; `onSubmit` just signals intent — the caller builds
 * the wire payload via `buildWortartenAnswer`. `testIdPrefix` doubles as the
 * MP/Solo discriminator for the container/submit-button treatments that
 * genuinely differ between the two (feedback border, width, press-feedback).
 *
 * Adaptive chrome (WP-3a / issue 316): mobile bottom-sheet (Radix Dialog portal)
 * and desktop fixed popover (createPortal). Token row never reflows.
 */
export default function WortartenPicker({
  value: { choices, openTokenIndex },
  onChange,
  onSubmit,
  disabled,
  submitted,
  feedback,
  testIdPrefix = "",
  sentence,
  tokens,
  posSet,
  disabledTokens,
}: Props) {
  const { t } = useTranslation()
  const isSolo = testIdPrefix === "solo-"
  const prefersSheet = usePrefersSheet()
  const rootRef = useRef<HTMLDivElement>(null)
  const tokenRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map())
  // Keep pointing at the last opened token across the closing render so
  // onCloseAutoFocus can return focus after openTokenIndex becomes null.
  const openTokenRef = useRef<HTMLButtonElement | null>(null)
  if (openTokenIndex != null) {
    const tokenEl = tokenRefs.current.get(openTokenIndex)
    if (tokenEl) openTokenRef.current = tokenEl
  }

  const isTokenDisabled = (i: number): boolean =>
    disabledTokens?.includes(i) ?? false

  const closePicker = useCallback(() => {
    onChange({ choices, openTokenIndex: null })
  }, [choices, onChange])

  const handleSelectPos = useCallback(
    (tokenIndex: number, pos: string) => {
      if (disabled || tokenIndex !== openTokenIndex) return
      const next = [...choices]
      next[tokenIndex] = pos
      onChange({ choices: next, openTokenIndex: null })
    },
    [choices, disabled, onChange, openTokenIndex],
  )

  // Every ACTIVE (non-disabled) token must have a choice before submit unlocks.
  const hasIncompleteActiveTokens = choices.some(
    (choice, idx) => !isTokenDisabled(idx) && choice === null,
  )
  const submitDisabled =
    disabled || choices.length === 0 || hasIncompleteActiveTokens

  const tokenList = tokens ?? []
  const posList = posSet ?? []
  const openToken =
    !disabled && openTokenIndex != null && !isTokenDisabled(openTokenIndex)
      ? tokenList[openTokenIndex]
      : undefined
  const pickerOpen = openTokenIndex != null && openToken !== undefined
  // The sheet keeps its last word while it closes.
  const sheetTokenRef = useRef(0)
  if (pickerOpen) sheetTokenRef.current = openTokenIndex

  const restoreTokenFocus = useCallback(() => {
    const anchor = openTokenRef.current
    if (anchor?.isConnected && !anchor.disabled) {
      anchor.focus({ preventScroll: true })
      return
    }

    const enabledTokens = Array.from(tokenRefs.current.entries()).filter(
      ([, token]) => token && !token.disabled,
    )
    const next = enabledTokens.find(([index]) => index > sheetTokenRef.current) ?? enabledTokens.at(-1)
    const root = rootRef.current
    const target = next?.[1] ?? root?.closest<HTMLElement>('[data-audience="player"]') ?? root
    target?.focus({ preventScroll: true })
  }, [])

  useLayoutEffect(() => {
    if (openTokenIndex === null || pickerOpen) return
    closePicker()
    if (!prefersSheet && document.activeElement === document.body) {
      restoreTokenFocus()
    }
  }, [closePicker, openTokenIndex, pickerOpen, prefersSheet, restoreTokenFocus])

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className={clsx(
        "mx-auto mb-4 flex w-full flex-col gap-4 px-4",
        isSolo
          ? [
              "max-w-3xl rounded-[var(--radius-theme)] border p-4",
              feedback
                ? feedback.correct
                  ? "border-[var(--state-correct)]"
                  : "border-[var(--state-wrong)]"
                : "border-transparent",
            ]
          : "max-w-4xl",
      )}
    >
      {sentence && (
        <p className="text-center text-lg font-semibold text-[color:var(--game-fg)]">
          <Markdown>{sentence}</Markdown>
        </p>
      )}
      {!disabled && <p className="text-center text-sm font-medium text-[color:var(--game-fg)]/80">
        {t("quizz:wortarten.tapHint")}
      </p>}

      <div className="flex flex-wrap items-start justify-center gap-2">
        {tokenList.map((token, i) => {
          const choice = choices[i] ?? null
          const choiceLabel = choice ? t(`quizz:wortarten.pos.${choice}`, choice) : undefined
          const isOpen = pickerOpen && openTokenIndex === i
          const isDisabled = isTokenDisabled(i)

          return (
            <div key={i} className="flex flex-col items-center gap-1">
              <button
                type="button"
                ref={(el) => {
                  if (el) {
                    tokenRefs.current.set(i, el)
                    // First paint can open a token before render sees the ref, so
                    // update the popover anchor here, and never clear it on ref swap.
                    if (i === openTokenIndex) openTokenRef.current = el
                  } else {
                    tokenRefs.current.delete(i)
                  }
                }}
                data-testid={`${testIdPrefix}wortarten-token-${i}`}
                onClick={() => {
                  if (disabled || isDisabled) return
                  onChange({ choices, openTokenIndex: isOpen ? null : i })
                  if (isOpen && !prefersSheet) restoreTokenFocus()
                }}
                disabled={disabled || isDisabled}
                aria-expanded={isOpen}
                aria-haspopup="dialog"
                aria-label={disabled
                  ? (choiceLabel ? `${token}, ${choiceLabel}` : token)
                  : `${t("quizz:wortarten.selectLabel")}: ${token}${choiceLabel ? `, ${choiceLabel}` : ""}`}
                className={clsx(
                  ANSWER_TILE_SURFACE,
                  "group flex min-h-11 flex-col items-center gap-0.5 px-3 py-2 font-semibold text-[color:var(--game-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100",
                  !disabled && !isDisabled && PRESS_FEEDBACK,
                  choice && !isDisabled && "ring-2 ring-[var(--color-accent)]",
                )}
              >
                <span>{token}</span>
                {choice && (
                  <span className="text-xs font-normal text-ink-subtle group-disabled:text-ink-muted">
                    {choiceLabel}
                  </span>
                )}
              </button>
            </div>
          )
        })}
      </div>

      {prefersSheet ? (
        <MobileBottomSheet
          open={pickerOpen}
          tokenLabel={tokenList[sheetTokenRef.current] ?? ""}
          tokenIndex={sheetTokenRef.current}
          posSet={posList}
          testIdPrefix={testIdPrefix}
          isSolo={isSolo}
          onRestoreFocus={restoreTokenFocus}
          onClose={closePicker}
          onSelect={handleSelectPos}
        />
      ) : (
        pickerOpen && (
          <DesktopPopover
            key={openTokenIndex}
            tokenIndex={openTokenIndex}
            posSet={posList}
            testIdPrefix={testIdPrefix}
            isSolo={isSolo}
            anchorRef={openTokenRef}
            onRestoreFocus={restoreTokenFocus}
            onClose={closePicker}
            onSelect={handleSelectPos}
          />
        )
      )}

      <StageAction className="max-w-3xl px-4">
        <button
          type="button"
          data-testid={`${testIdPrefix}wortarten-submit`}
          onClick={onSubmit}
          disabled={submitDisabled}
          className={clsx(
            "button-primary bg-brand-primary mx-auto rounded-[var(--radius-theme)] px-8 py-3 text-xl font-bold text-primary-contrast-text transition duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 lg:px-12 lg:py-5 lg:text-[clamp(1.25rem,3vh,2.5rem)]",
            !isSolo && "motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none",
          )}
        >
          {isSolo && disabled
            ? t(submitted ? "game:slider.submitted" : "game:sending")
            : t("game:submitAnswer")}
        </button>
      </StageAction>
    </div>
  )
}
