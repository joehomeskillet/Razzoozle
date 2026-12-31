import clsx from "clsx"
import { AlertTriangle } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import type { EmojiPinSetEntry } from "@razzoozle/common/types/game/socket"
import { fetchWithAuth } from "@razzoozle/web/lib/api"
import { splitGraphemes } from "@razzoozle/web/utils/splitGraphemes"
import { ANSWER_TILE_SURFACE, FIELD_ERROR } from "@razzoozle/web/features/game/utils/answers"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import Button from "@razzoozle/web/components/Button"

interface Props {
  value: string[]
  onChange: (next: string[]) => void
  error?: string
  disabled?: boolean
  /** The assignment board scrolls the symbols within its PIN block. */
  assignment?: boolean
  onActivate?: () => void
  /** Counts up when the caller hands over the focus, e.g. after a name was chosen. */
  focusRequest?: number
}

// Five columns keep every symbol at least 44 px wide on a 320 px screen.
const GRID_COLUMNS = 5
const GRID_STEPS: Record<string, number | undefined> = {
  ArrowDown: GRID_COLUMNS,
  ArrowUp: -GRID_COLUMNS,
  ArrowRight: 1,
  ArrowLeft: -1,
}

// Same fold for the query and the visible name: accents, ’ and ß must not hide a hit.
function normalizeEmojiSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\u2019/g, "'")
    .toLowerCase()
    .replace(/ß/g, "ss")
}

const EmojiPinInput = ({ value, onChange, error, disabled = false, assignment = false, onActivate, focusRequest = 0 }: Props) => {
  const { t } = useTranslation()
  const [emojiSet, setEmojiSet] = useState<EmojiPinSetEntry[]>([])
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading")
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [activeSlot, setActiveSlot] = useState<number | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [activeOption, setActiveOption] = useState<number | null>(null)
  const listId = useId()
  const slotRefs = useRef<Array<HTMLDivElement | null>>([])
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const focusSearch = useRef(true)
  const pickerRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  // The slot only gets the focus. The picker opens when the player activates it.
  useEffect(() => {
    if (focusRequest === 0) return
    slotRefs.current[Math.max(0, value.findIndex((symbol) => !symbol))]?.focus()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest])

  useEffect(() => {
    if (activeSlot === null) return
    if (focusSearch.current) searchInputRef.current?.focus({ preventScroll: true })
    // The picker opens in the flow, so on a short phone it starts below the fold.
    if (!assignment) pickerRef.current?.scrollIntoView?.({ block: "nearest" })
  }, [activeSlot, assignment])

  useEffect(() => {
    const focused = document.activeElement
    // On a touch screen the focus stays on the slot.
    if (
      !assignment && loadState === "ready" &&
      (pickerRef.current?.contains(focused) || slotRefs.current.some((slot) => slot?.contains(focused)))
    ) {
      pickerRef.current?.scrollIntoView?.({ block: "nearest" })
    }
  }, [assignment, loadState])

  // Fetch emoji set from server
  useEffect(() => {
    let cancelled = false
    const fetchEmojiSet = async () => {
      try {
        const response = await fetchWithAuth("/api/emoji-pin-set")
        if (!response.ok) throw new Error("Emoji set request failed")
        const data = await response.json()
        if (!Array.isArray(data) || data.length === 0 || !data.every((entry) =>
          typeof entry?.emoji === "string" && entry.emoji.length > 0 &&
          typeof entry.label === "string" && entry.label.length > 0,
        )) throw new Error("Invalid emoji set")
        if (cancelled) return
        setEmojiSet(data)
        setLoadState("ready")
      } catch {
        if (!cancelled) setLoadState("error")
      }
    }

    void fetchEmojiSet()
    return () => { cancelled = true }
  }, [loadAttempt])

  // Keep the wire symbol and legacy search alias alongside the translated name.
  const trimmedQuery = searchQuery.trim()
  const query = normalizeEmojiSearch(trimmedQuery)
  const filteredEmoji = activeSlot === null ? [] : emojiSet
    .map(({ emoji, label }) => ({
      emoji,
      label,
      name: t(`join:emojiPin.names.${emoji}`, { defaultValue: label }),
    }))
    .filter(({ emoji, label, name }) =>
      normalizeEmojiSearch(name).includes(query) ||
      normalizeEmojiSearch(label).includes(query) ||
      emoji.includes(trimmedQuery.toLowerCase()),
    )

  const openSlot = (index: number, query = "", withSearch = true) => {
    if (disabled) return
    onActivate?.()
    focusSearch.current = withSearch
    setActiveSlot(index)
    setSearchQuery(query)
    setActiveOption(null)
    if (withSearch) searchInputRef.current?.focus()
  }

  // On a touch screen the focused search would open the keyboard over the symbols.
  const handleSlotClick = (index: number) =>
    openSlot(index, "", !window.matchMedia("(pointer: coarse)").matches)

  const handleEmojiSelect = (emoji: string) => {
    if (disabled || activeSlot === null) return
    const next = [...value]
    next[activeSlot] = emoji
    onChange(next)

    // Advance to next empty slot or close picker
    const nextEmptySlot = next.findIndex((e, i) => !e && i > activeSlot)
    setActiveSlot(nextEmptySlot === -1 ? null : nextEmptySlot)
    setSearchQuery("")
    setActiveOption(null)
    if (nextEmptySlot === -1) slotRefs.current[activeSlot]?.focus()
  }

  const handleSlotKeyDown =
    (index: number) => (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (disabled || isComposingKey(e)) return

      if (e.key === "Escape" && activeSlot !== null) {
        e.preventDefault()
        const slotToFocus = activeSlot
        setActiveSlot(null)
        setSearchQuery("")
        setActiveOption(null)
        slotRefs.current[slotToFocus]?.focus()
        return
      }

      // Enter opens picker
      if (e.key === "Enter") {
        e.preventDefault()
        openSlot(index)
        return
      }

      // Backspace clears slot and moves to previous
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault()
        if (value[index]) {
          const next = [...value]
          next[index] = ""
          onChange(next)
        }
        if (index > 0) {
          slotRefs.current[index - 1]?.focus()
        }
        return
      }

      // Tab moves to next slot
      if (e.key === "Tab") {
        const nextIndex = e.shiftKey ? index - 1 : index + 1
        if (nextIndex >= 0 && nextIndex < 4) {
          e.preventDefault()
          slotRefs.current[nextIndex]?.focus()
        }
        return
      }

      // Arrow left/right moves between slots
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        if (index > 0) {
          slotRefs.current[index - 1]?.focus()
        }
        return
      }

      if (e.key === "ArrowRight") {
        e.preventDefault()
        if (index < 3) {
          slotRefs.current[index + 1]?.focus()
        }
        return
      }

      // Arrow up/down or any character opens picker
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault()
        openSlot(index)
        return
      }

      // Any printable character opens picker and starts search
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        openSlot(index, e.key)
      }
    }

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(e)) return
    if (e.key === "Escape") {
      e.preventDefault()
      setActiveSlot(null)
      setSearchQuery("")
      setActiveOption(null)
      slotRefs.current[activeSlot ?? 0]?.focus()
      return
    }

    // Left and right move the text cursor until a symbol is active.
    const step = GRID_STEPS[e.key]
    if (step && filteredEmoji.length && (activeOption !== null || Math.abs(step) > 1)) {
      e.preventDefault()
      const last = filteredEmoji.length - 1
      const start = step > 0 ? 0 : last
      const next = activeOption === null
        ? start
        : Math.max(0, Math.min(activeOption + step, last))
      setActiveOption(next)
      listRef.current?.children[next]?.scrollIntoView?.({ block: "nearest" })
      return
    }

    if (e.key === "Enter" && filteredEmoji.length > 0) {
      e.preventDefault()
      handleEmojiSelect((filteredEmoji[activeOption ?? 0] ?? filteredEmoji[0]).emoji)
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (disabled) return
    e.preventDefault()
    const pasted = e.clipboardData.getData("text")
    const emojis = splitGraphemes(pasted).slice(0, 4)
    const next = [...value]
    emojis.forEach((emoji, i) => {
      if (i < 4) next[i] = emoji
    })
    onChange(next)
  }

  // Close after an outside click or when keyboard focus leaves the widget.
  useEffect(() => {
    const closeOutside = (target: Node | null) => {
      if (
        pickerRef.current &&
        !pickerRef.current.contains(target) &&
        !slotRefs.current.some((ref) => ref?.contains(target))
      ) {
        setActiveSlot(null)
        setSearchQuery("")
        setActiveOption(null)
      }
    }

    if (activeSlot !== null) {
      let tabFrame = 0
      const handleClick = (event: MouseEvent) => closeOutside(event.target as Node)
      const handleTab = (event: KeyboardEvent) => {
        if (event.key !== "Tab" || event.defaultPrevented) return
        // Check the destination after the browser moves focus.
        cancelAnimationFrame(tabFrame)
        tabFrame = requestAnimationFrame(() => closeOutside(document.activeElement))
      }

      // Close after the click so controls below the picker stay under the pointer.
      document.addEventListener("click", handleClick)
      document.addEventListener("keydown", handleTab)
      return () => {
        cancelAnimationFrame(tabFrame)
        document.removeEventListener("click", handleClick)
        document.removeEventListener("keydown", handleTab)
      }
    }
  }, [activeSlot])

  return (
    <div className={assignment ? "flex min-h-0 flex-col" : undefined}>
      {/* Label */}
      <label
        htmlFor="emoji-pin-1"
        className="mb-3 block shrink-0 text-sm font-semibold text-field-ink"
      >
        {t("join:emojiPin.label")}
      </label>

      {/* Slots wrapper */}
      <div
        className="flex shrink-0 gap-3"
        aria-label={t("join:emojiPin.wrapperAria")}
        onPaste={handlePaste}
        role="group"
      >
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            ref={(el) => {
              slotRefs.current[i] = el
            }}
            id={`emoji-pin-${i + 1}`}
            tabIndex={disabled ? -1 : 0}
            role="button"
            aria-disabled={disabled}
            aria-pressed={activeSlot === i}
            aria-label={t("join:emojiPin.slotAria", {
              slot: i + 1,
              emoji: value[i]
                ? t(`join:emojiPin.names.${value[i]}`, { defaultValue: value[i] })
                : t("join:emojiPin.emptySlot"),
            })}
            aria-invalid={!!error}
            aria-describedby={error ? "emoji-pin-error" : undefined}
            onKeyDown={handleSlotKeyDown(i)}
            onClick={() => handleSlotClick(i)}
            className={clsx(
              "flex size-12 min-h-11 min-w-11 items-center justify-center rounded-lg border-2 text-4xl transition-colors duration-150",
              {
                "border-hairline bg-surface": !error,
                "border-state-wrong bg-surface": error,
                "ring-2 ring-primary ring-offset-2":
                  activeSlot === i,
                "cursor-pointer hover:bg-field-cream": !disabled && !value[i],
                "cursor-default opacity-60": disabled,
                outline: false,
              },
            )}
            style={{
              outlineOffset: "-4px",
            }}
          >
            {value[i] || (
              <span className="text-xl text-field-ink/70">·</span>
            )}
          </div>
        ))}
      </div>

      {/* Keep the picker in the scrollable form so it cannot cover the submit button. */}
      {activeSlot !== null && (
        <div
          ref={pickerRef}
          className={clsx("mt-2 w-full", ANSWER_TILE_SURFACE, assignment && "flex min-h-0 flex-col")}
        >
          {/* Search input */}
          <div className={clsx("shrink-0 border-b-2 border-hairline px-3", assignment ? "pt-1 pb-0.75" : "pt-3 pb-2.75")}>
            <input
              ref={searchInputRef}
              type="text"
              role="combobox"
              aria-label={t("join:emojiPin.pickerLabel")}
              aria-expanded={true}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeOption !== null && filteredEmoji[activeOption] ? `${listId}-${activeOption}` : undefined}
              placeholder={t("join:emojiPin.searchPlaceholder")}
              value={searchQuery}
              disabled={disabled}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setActiveOption(null)
              }}
              onKeyDown={handleSearchKeyDown}
              className="min-h-11 w-full rounded-lg border-2 border-hairline bg-surface px-2.75 py-1.75 text-base text-field-ink placeholder:text-field-ink/70"
              autoComplete="off"
            />
          </div>

          {/* Emoji list */}
          <div ref={listRef} id={listId} role="listbox" aria-label={t("join:emojiPin.pickerLabel")} className="grid max-h-64 grid-cols-5 overflow-y-auto">
            {filteredEmoji.map((entry, index) => (
              <div
                key={entry.emoji}
                id={`${listId}-${index}`}
                role="option"
                aria-label={entry.name}
                tabIndex={-1}
                aria-selected={activeOption === index}
                aria-posinset={index + 1}
                aria-setsize={filteredEmoji.length}
                onClick={() => handleEmojiSelect(entry.emoji)}
                className={clsx(
                  "flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-3xl transition-colors hover:bg-field-cream",
                  activeOption === index && "bg-field-cream outline-2 -outline-offset-2 outline-field-ink",
                )}
              >
                <span aria-hidden="true">{entry.emoji}</span>
              </div>
            ))}
          </div>
          {loadState === "error" ? (
            <div className="flex flex-col items-center gap-2 p-4 text-center">
              <p role="alert" className="text-sm text-field-ink">{t("join:emojiPin.loadFailed")}</p>
              <Button type="button" variant="stage" onClick={() => {
                setLoadState("loading")
                setLoadAttempt((attempt) => attempt + 1)
                searchInputRef.current?.focus()
              }}>
                {t("common:offlinePage.retry")}
              </Button>
            </div>
          ) : (loadState === "loading" || filteredEmoji.length === 0) && (
            <div role="status" className="px-4 py-6 text-center text-sm text-field-ink/70">
              {t(loadState === "loading" ? "join:emojiPin.loading" : "join:emojiPin.noResults")}
            </div>
          )}
        </div>
      )}

      {/* Error message */}
      {error && (
        <div
          id="emoji-pin-error"
          role="alert"
          className={FIELD_ERROR}
        >
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
          {error}
        </div>
      )}
    </div>
  )
}

export default EmojiPinInput
