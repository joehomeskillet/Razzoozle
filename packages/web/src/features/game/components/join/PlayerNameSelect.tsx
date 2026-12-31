import Avatar from "@razzoozle/web/components/Avatar"
import StatusBadge from "@razzoozle/web/components/StatusBadge"
import type { RosterEntry } from "@razzoozle/common/types/game/socket"
import clsx from "clsx"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  useId,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"

interface Props {
  roster: RosterEntry[]
  value: number | null
  onChange: (studentId: number) => void
  disabled?: boolean
  describedBy?: string
  /** Id of the line with the chosen name, so the join button can point at it. */
  selectedNameId?: string
  /** Flat rows that can shrink inside the assignment sign-in board. */
  assignment?: boolean
}

/**
 * PlayerNameSelect — searchable listbox for selecting a student name from class roster.
 * Used in class-mode join flow (Stage 3).
 *
 * Renders a search input above a scrollable list of roster entries. Each row displays:
 * [Avatar] [Name] [Status/Already-Joined badge] [visual radio mark]
 *
 * The listbox is the only tab stop. Pointer and keys keep DOM focus there, and
 * aria-activedescendant names the row that was addressed, including a joined
 * one. Enter commits that same row only. The active mark is a contour, not a
 * control. Already-joined rows stay unselectable.
 */

const studentIdFromTarget = (target: EventTarget | null): number | null => {
  if (typeof Element === "undefined" || !(target instanceof Element)) return null
  const raw = target.closest("[data-student-id]")?.getAttribute("data-student-id")
  if (raw == null || raw === "") return null
  const id = Number(raw)
  return Number.isSafeInteger(id) ? id : null
}
const PlayerNameSelect = ({
  roster,
  value,
  onChange,
  disabled = false,
  describedBy,
  selectedNameId,
  assignment = false,
}: Props) => {
  const { t } = useTranslation()
  const listId = useId()
  const [search, setSearch] = useState("")
  const [collapsed, setCollapsed] = useState(false)
  const [activeStudentId, setActiveStudentId] = useState<number | null>(null)
  const activeStudentIdRef = useRef<number | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const listContainerRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Array<HTMLDivElement | null>>([])
  const selectedName = roster.find((entry) => entry.studentId === value)?.displayName

  const filteredRoster = roster.filter((entry) =>
    entry.displayName.toLowerCase().includes(search.toLowerCase()),
  )
  const activeIndex = filteredRoster.findIndex((entry) => entry.studentId === activeStudentId)
  const activeEntry = activeIndex >= 0 ? filteredRoster[activeIndex] : undefined

  const optionDomId = (studentId: number) => `${listId}-option-${studentId}`

  const firstSelectableIndex = (entries: RosterEntry[]) => {
    const open = entries.findIndex((entry) => !disabled && !entry.alreadyJoined)
    return open >= 0 ? open : 0
  }

  // Keeps the cursor id on the same student when the visible rows change.
  // A student who left the filter moves to the first row that can be chosen.
  const cursorIdFor = (entries: RosterEntry[], studentId: number | null) => {
    if (entries.length === 0) return null
    if (studentId !== null && entries.some((entry) => entry.studentId === studentId)) {
      return studentId
    }
    if (studentId === null) return null
    return entries[firstSelectableIndex(entries)]?.studentId ?? null
  }

  const commitActive = (studentId: number | null, scroll: boolean) => {
    activeStudentIdRef.current = studentId
    setActiveStudentId(studentId)
    if (!scroll || studentId === null) return
    const index = filteredRoster.findIndex((entry) => entry.studentId === studentId)
    if (index < 0) return
    optionRefs.current[index]?.scrollIntoView?.({ block: "nearest" })
  }

  const handleSearchChange = (e: ChangeEvent<HTMLInputElement>) => {
    const nextSearch = e.target.value
    setCollapsed(false)
    setSearch(nextSearch)
    const next = roster.filter((entry) =>
      entry.displayName.toLowerCase().includes(nextSearch.toLowerCase()),
    )
    commitActive(cursorIdFor(next, activeStudentIdRef.current), false)
  }

  const handleRowClick = (studentId: number, alreadyJoined: boolean) => {
    if (!disabled && !alreadyJoined) {
      // The caller moves the focus on; back in the search it would hide the next step.
      onChange(studentId)
      setSearch("")
      commitActive(null, false)
      setCollapsed(true)
    }
  }

  const closeOnEscape = () => {
    commitActive(null, false)
    if (value !== null) {
      setCollapsed(true)
      setSearch("")
    }
    searchInputRef.current?.focus()
  }

  const handleListFocus = () => {
    if (filteredRoster.length === 0) return
    const current = activeStudentIdRef.current
    const existing =
      current === null
        ? -1
        : filteredRoster.findIndex((entry) => entry.studentId === current)
    if (existing >= 0) {
      optionRefs.current[existing]?.scrollIntoView?.({ block: "nearest" })
      return
    }
    const next = filteredRoster[firstSelectableIndex(filteredRoster)]
    if (!next) return
    commitActive(next.studentId, true)
  }

  // A click would otherwise focus the row (tabIndex -1). Enter then bubbles
  // and would commit whatever other name was still active.
  const addressRow = (studentId: number) => {
    commitActive(studentId, false)
    if (document.activeElement === listContainerRef.current) return
    // Keep the pressed row under the pointer until the click arrives.
    listContainerRef.current?.focus({ preventScroll: true })
  }

  const handleOptionMouseDown = (
    event: MouseEvent<HTMLDivElement>,
    studentId: number,
  ) => {
    if (event.button !== 0) return
    event.preventDefault()
    addressRow(studentId)
  }

  const handleOptionFocus = (
    event: FocusEvent<HTMLDivElement>,
    studentId: number,
  ) => {
    event.stopPropagation()
    addressRow(studentId)
  }

  const handleListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isComposingKey(e) || filteredRoster.length === 0) return

    const onList = e.target == null || e.target === e.currentTarget
    const addressed = onList
      ? activeStudentIdRef.current
      : studentIdFromTarget(e.target)
    if (!onList) {
      if (addressed !== null && addressed !== activeStudentIdRef.current) {
        commitActive(addressed, false)
      }
      if (document.activeElement !== listContainerRef.current) {
        listContainerRef.current?.focus({ preventScroll: true })
      }
    }

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const currentIndex = filteredRoster.findIndex(
        (entry) => entry.studentId === activeStudentIdRef.current,
      )
      const direction = e.key === "ArrowDown" ? 1 : -1
      const start = currentIndex >= 0 ? currentIndex : direction === 1 ? -1 : 0
      const nextIndex = (start + direction + filteredRoster.length) % filteredRoster.length
      const next = filteredRoster[nextIndex]
      if (!next) return
      commitActive(next.studentId, true)
      return
    }

    if (e.key === "Enter") {
      e.preventDefault()
      const active = activeStudentIdRef.current
      if (addressed === null || addressed !== active) return
      const entry = filteredRoster.find((item) => item.studentId === active)
      if (entry && !disabled && !entry.alreadyJoined) {
        handleRowClick(entry.studentId, entry.alreadyJoined)
      }
      return
    }

    if (e.key === "Escape") {
      e.preventDefault()
      closeOnEscape()
    }
  }

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(e)) return
    if (e.key === "Escape" && !collapsed && value !== null) {
      e.preventDefault()
      closeOnEscape()
      return
    }

    if (collapsed && (e.key === "Enter" || e.key === "ArrowDown")) {
      e.preventDefault()
      setCollapsed(false)
      return
    }

    if (e.key !== "ArrowDown" || filteredRoster.length === 0) return

    e.preventDefault()
    const next = filteredRoster[firstSelectableIndex(filteredRoster)]
    if (!next) return
    commitActive(next.studentId, true)
    listContainerRef.current?.focus({ preventScroll: true })
  }

  // Nothing to search or choose here.
  if (roster.length === 0) {
    return (
      <p role="status" className="text-center text-base font-semibold text-field-ink">
        {t("join:nameSelect.empty")}
      </p>
    )
  }

  return (
    <div className={clsx("flex flex-col", assignment ? "flex-auto gap-2" : "gap-3")}>
      {/* The chosen name in full; a placeholder would cut it off. */}
      {selectedName !== undefined && (
        <p id={selectedNameId} className="shrink-0 text-sm font-semibold text-field-ink wrap-anywhere">
          {selectedName}
        </p>
      )}

      {/* Search input */}
      <div className={assignment ? "shrink-0" : undefined}>
        <label htmlFor="student-search" className="sr-only">
          {t("join:nameSelect.searchLabel", {
            defaultValue: "Find your name",
          })}
        </label>
        <input
          ref={searchInputRef}
          id="student-search"
          type="text"
          value={search}
          onChange={handleSearchChange}
          onClick={() => setCollapsed(false)}
          onKeyDown={handleSearchKeyDown}
          placeholder={t("join:nameSelect.searchPlaceholder", {
            defaultValue: "Type to find yourself",
          })}
          maxLength={40}
          disabled={disabled}
          aria-invalid={describedBy ? true : undefined}
          aria-describedby={describedBy}
          className={clsx(
            "w-full bg-surface px-4 text-field-ink placeholder:text-field-ink/70",
            assignment ? "min-h-11 rounded-sm border-2 border-ink-subtle py-2" : "rounded-lg border-2 border-hairline py-2.75",
            disabled && "cursor-not-allowed opacity-50",
          )}
          aria-label={t("join:nameSelect.searchLabel", {
            defaultValue: "Find your name",
          })}
        />
      </div>

      {/* Roster listbox */}
      {collapsed ? null : filteredRoster.length > 0 ? (
        <div
          ref={listContainerRef}
          id={listId}
          role="listbox"
          className={clsx(
            "flex max-h-[300px] flex-col overflow-y-auto bg-surface",
            assignment ? "min-h-11 flex-auto contain-size" : "gap-2 rounded-lg border-2 border-hairline p-1.75",
          )}
          onKeyDown={handleListKeyDown}
          onFocus={handleListFocus}
          tabIndex={disabled ? -1 : 0}
          aria-activedescendant={activeEntry ? optionDomId(activeEntry.studentId) : undefined}
          aria-label={t("join:nameSelect.rosterLabel", {
            defaultValue: "Student roster",
          })}
        >
          {filteredRoster.map((entry, index) => {
            const isSelected = value === entry.studentId
            const isActive = entry.studentId === activeStudentId
            const isDisabledRow = disabled || entry.alreadyJoined

            return (
              <div
                key={entry.studentId}
                id={optionDomId(entry.studentId)}
                ref={(node) => {
                  optionRefs.current[index] = node
                }}
                role="option"
                data-student-id={entry.studentId}
                aria-selected={isSelected}
                aria-disabled={isDisabledRow}
                aria-posinset={index + 1}
                aria-setsize={filteredRoster.length}
                onMouseDown={(event) => handleOptionMouseDown(event, entry.studentId)}
                onFocus={(event) => handleOptionFocus(event, entry.studentId)}
                onClick={() => handleRowClick(entry.studentId, entry.alreadyJoined)}
                className={clsx(
                  "flex items-center gap-3 transition-colors",
                  assignment
                    ? "relative min-h-11 shrink-0 border-b-2 border-b-ink ps-3 pe-3"
                    : "rounded-lg border-2 border-hairline px-3.75 py-2.75",
                  // Keep the selection marker separate so it cannot bevel the divider.
                  assignment && (isSelected || isActive) ? "bg-field-cream before:absolute before:inset-y-0 before:start-0 before:w-1 before:bg-ink"
                    : isActive && !isDisabledRow ? "bg-field-cream" : "bg-surface",
                  isActive && "outline-2 -outline-offset-2 outline-field-ink",
                  isDisabledRow ? "cursor-not-allowed" : "cursor-pointer hover:bg-field-cream",
                  isDisabledRow && !isActive && "opacity-50",
                  !assignment && isSelected && !isDisabledRow && "ring-2 ring-primary",
                )}
                tabIndex={-1}
              >
                {/* Avatar */}
                <Avatar src={undefined} name={entry.displayName} size={assignment ? 32 : 40} />

                {/* Name */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-field-ink wrap-anywhere">
                    {entry.displayName}
                  </p>
                </div>

                {/* Status badge or already-joined indicator */}
                {entry.alreadyJoined && (
                  <StatusBadge
                    status="online"
                    className="shrink-0 text-xs"
                  >
                    {t("join:nameSelect.alreadyJoined", {
                      defaultValue: "Joined",
                    })}
                  </StatusBadge>
                )}

                {!assignment && <span
                  aria-hidden="true"
                  className={clsx(
                    "size-5 shrink-0 rounded-full border-2 border-hairline bg-surface",
                    isSelected && !isDisabledRow && "border-primary bg-primary",
                  )}
                />}
              </div>
            )
          })}
        </div>
      ) : (
        /* Empty state */
        <div
          role="status"
          aria-live="polite"
          className={clsx("bg-surface px-4 text-center text-sm text-field-ink/70",
            assignment ? "py-1" : "rounded-lg border-2 border-hairline py-7.75")}
        >
          {t("join:nameSelect.noMatch", {
            defaultValue: "No name matches. Check the spelling or clear the search.",
          })}
        </div>
      )}
    </div>
  )
}

export default PlayerNameSelect
