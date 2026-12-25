import Avatar from "@razzoozle/web/components/Avatar"
import StatusBadge from "@razzoozle/web/components/StatusBadge"
import type { RosterEntry } from "@razzoozle/common/types/game/socket"
import clsx from "clsx"
import { type ChangeEvent, type KeyboardEvent, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  roster: RosterEntry[]
  value: number | null
  onChange: (studentId: number) => void
  disabled?: boolean
  describedBy?: string
}

/**
 * PlayerNameSelect — searchable listbox for selecting a student name from class roster.
 * Used in class-mode join flow (Stage 3).
 *
 * Renders a search input above a scrollable list of roster entries. Each row displays:
 * [Avatar] [Name] [Status/Already-Joined badge] [visual radio mark]
 *
 * The listbox is the only tab stop. aria-activedescendant points at a stable
 * option id, and the mark is not a control. Already-joined rows are greyed
 * out and not selectable.
 */
const PlayerNameSelect = ({
  roster,
  value,
  onChange,
  disabled = false,
  describedBy,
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
      onChange(studentId)
      setSearch("")
      commitActive(null, false)
      setCollapsed(true)
    }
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

  const handleListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (filteredRoster.length === 0) return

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
      const entry = filteredRoster.find(
        (item) => item.studentId === activeStudentIdRef.current,
      )
      if (entry && !disabled && !entry.alreadyJoined) {
        handleRowClick(entry.studentId, entry.alreadyJoined)
        searchInputRef.current?.focus()
      }
      return
    }

    if (e.key === "Escape") {
      e.preventDefault()
      commitActive(null, false)
      searchInputRef.current?.focus()
    }
  }

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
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
    listContainerRef.current?.focus()
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Search input */}
      <div>
        <label htmlFor="student-search" className="sr-only">
          {t("game:nameSelect.searchLabel", {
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
          placeholder={
            (collapsed ? selectedName : undefined) ??
            t("game:nameSelect.searchPlaceholder", {
              defaultValue: "Type to find yourself",
            })
          }
          maxLength={40}
          disabled={disabled}
          aria-invalid={describedBy ? true : undefined}
          aria-describedby={describedBy}
          className={clsx(
            "w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] px-4 py-3 text-ink placeholder:text-ink-subtle",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
            disabled && "cursor-not-allowed opacity-50",
          )}
          aria-label={t("game:nameSelect.searchLabel", {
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
            "flex max-h-[300px] flex-col gap-2 overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-white p-2",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
          )}
          onKeyDown={handleListKeyDown}
          onFocus={handleListFocus}
          tabIndex={disabled ? -1 : 0}
          aria-activedescendant={activeEntry ? optionDomId(activeEntry.studentId) : undefined}
          aria-label={t("game:nameSelect.rosterLabel", {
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
                aria-selected={isSelected}
                aria-disabled={isDisabledRow}
                aria-posinset={index + 1}
                aria-setsize={filteredRoster.length}
                onClick={() => handleRowClick(entry.studentId, entry.alreadyJoined)}
                className={clsx(
                  "flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border-hairline)] px-4 py-3 transition-colors",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-primary)]",
                  isActive && !isDisabledRow
                    ? "bg-blue-50"
                    : "bg-[var(--surface)]",
                  isDisabledRow && "cursor-not-allowed opacity-50",
                  isSelected && !isDisabledRow
                    ? "ring-2 ring-[var(--color-primary)]"
                    : "",
                )}
                tabIndex={-1}
                onMouseEnter={() => {
                  if (!isDisabledRow) commitActive(entry.studentId, false)
                }}
              >
                {/* Avatar */}
                <Avatar src={undefined} name={entry.displayName} size={40} />

                {/* Name */}
                <div className="flex-1 min-w-0">
                  <p
                    className="truncate text-sm font-medium text-ink"
                    title={entry.displayName}
                  >
                    {entry.displayName}
                  </p>
                </div>

                {/* Status badge or already-joined indicator */}
                {entry.alreadyJoined && (
                  <StatusBadge
                    status="online"
                    className="shrink-0 text-xs"
                  >
                    {t("game:nameSelect.alreadyJoined", {
                      defaultValue: "Joined",
                    })}
                  </StatusBadge>
                )}

                <span
                  aria-hidden="true"
                  className={clsx(
                    "size-5 shrink-0 rounded-full border-2 border-hairline bg-surface",
                    isSelected && !isDisabledRow && "border-primary bg-primary",
                  )}
                />
              </div>
            )
          })}
        </div>
      ) : (
        /* Empty state */
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] py-8 text-center text-sm text-gray-500"
        >
          {t("game:nameSelect.empty", {
            defaultValue: "No students found. Contact your teacher.",
          })}
        </div>
      )}
    </div>
  )
}

export default PlayerNameSelect
