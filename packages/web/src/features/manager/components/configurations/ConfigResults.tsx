import { rowListClass } from "../console/rowStyles"
import { EVENTS } from "@razzoozle/common/constants"
import type { GameResult } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DateInput from "@razzoozle/web/components/DateInput"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import BulkActionToolbar from "@razzoozle/web/components/manager/BulkActionToolbar"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import SelectAllControl from "@razzoozle/web/components/manager/SelectAllControl"
import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import {
  EmptyState,
  ListRow,
  SearchField,
} from "@razzoozle/web/features/manager/components/console"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import ResultModal from "@razzoozle/web/features/manager/components/ResultModal"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { BarChart3, SearchX, Share2, Trash2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import AssignmentList from "./assignments/AssignmentList"
import { type AckSummary, describeBatch, useAckQueue } from "./useAckQueue"

// Safari does not focus a button on click, so activeElement stays on the
// previous control. currentTarget is the trigger button either way.
// https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus
const captureFocusTrigger = (
  ref: MutableRefObject<HTMLElement | null>,
  event?: { currentTarget: EventTarget | null },
) => {
  const trigger = event?.currentTarget
  ref.current =
    trigger && typeof (trigger as HTMLElement).focus === "function"
      ? (trigger as HTMLElement)
      : null
}

const formatDate = (iso: string, locale?: string) => {
  const d = new Date(iso)

  return `${d.toLocaleDateString(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} · ${d.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  })}`
}

// The server rejects larger results:bulkDelete requests.
const BULK_LIMIT = 200

const localDateKey = (iso: string) => {
  const d = new Date(iso)
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")

  return `${d.getFullYear()}-${month}-${day}`
}

const ConfigResults = () => {
  const { socket, isConnected } = useSocket()
  const { results } = useConfig()
  const selectConsoleTab = useSelectConsoleTab()
  const [assignments, setAssignments] = useState(false)
  const [selectedResult, setSelectedResult] = useState<GameResult | null>(null)
  const [search, setSearch] = useState("")
  const [dateFilter, setDateFilter] = useState("")
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    subject: string
  } | null>(null)
  const [pendingShareId, setPendingShareId] = useState<string | null>(null)
  const shareReturnFocus = useRef<HTMLElement | null>(null)
  const resultReturnFocus = useRef<HTMLElement | null>(null)
  // Results whose details are on their way, at most one request each.
  const openDetailIds = useRef(new Set<string>())
  // The result to show once its details arrive. Opening Teilen clears it.
  const wantedDetailId = useRef<string | null>(null)
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [typeConfirmValue, setTypeConfirmValue] = useState("")
  const { t, i18n } = useTranslation()
  const { busy: bulkProcessing, enqueue } = useAckQueue(
    EVENTS.MANAGER.ERROR_MESSAGE,
    (message) => {
      // The error names no result, so every row may be requested again.
      if (message === "errors:results.notFound") openDetailIds.current.clear()
      if (message.startsWith("errors:results.")) toast.error(t(message))
    },
  )

  useEffect(() => {
    // Replies to the old connection no longer arrive.
    if (!isConnected) openDetailIds.current.clear()
  }, [isConnected])

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase()

    if (!q && !dateFilter) {
      return results
    }

    return results.filter((r) => {
      const matchesSearch = !q || r.subject.toLowerCase().includes(q)
      const matchesDate = !dateFilter || localDateKey(r.date) === dateFilter

      return matchesSearch && matchesDate
    })
  }, [results, search, dateFilter])

  const selection = useEntitySelection<string>(filteredResults.map((r) => r.id))

  useEvent(
    EVENTS.RESULTS.DATA,
    useCallback((data) => {
      openDetailIds.current.delete(data.id)
      if (wantedDetailId.current !== data.id) return
      wantedDetailId.current = null
      setSelectedResult(data)
    }, []),
  )

  const handleOpen = (id: string) => (event?: { currentTarget: EventTarget | null }) => {
    captureFocusTrigger(resultReturnFocus, event)
    wantedDetailId.current = id
    if (openDetailIds.current.has(id)) return
    openDetailIds.current.add(id)
    socket.emit(EVENTS.RESULTS.GET, id)
  }

  const handleResultCloseAutoFocus = (event: Event) => {
    const returnFocus = resultReturnFocus.current
    resultReturnFocus.current = null
    if (returnFocus) {
      event.preventDefault()
      returnFocus.focus()
    }
  }

  // Single deletes use results:bulkDelete too: only its reply names the ids. A
  // refreshed list proves nothing, because a failed read arrives as an empty one.
  const deleteResults = (
    ids: string[],
    onSettled: (summary: AckSummary) => void,
  ) => {
    const chunks: string[][] = []
    for (let start = 0; start < ids.length; start += BULK_LIMIT) {
      chunks.push(ids.slice(start, start + BULK_LIMIT))
    }

    // Rows the server reported as deleted, per block.
    const deleted = chunks.map(() => 0)
    enqueue(
      chunks.map((chunk, index) => ({
        send: () => socket.emit(EVENTS.RESULTS.BULK_DELETE, { ids: chunk }),
        replies: {
          [EVENTS.MANAGER.ERROR_MESSAGE]: (message) =>
            message.startsWith("errors:results.bulk") ? message : null,
          [EVENTS.RESULTS.BULK_DELETED]: ({ succeeded, failed }) => {
            const answered = new Set([...succeeded, ...failed.map(({ id }) => id)])
            if (answered.size !== chunk.length || !chunk.every((id) => answered.has(id))) return false
            deleted[index] = succeeded.length
            return true
          },
        },
      })),
      ({ error }) => {
        const ok = deleted.reduce((sum, count) => sum + count, 0)
        onSettled({ ok, failed: ids.length - ok, error })
      },
    )
  }

  const handleDelete = () => {
    if (!pendingDelete) {
      return
    }

    deleteResults([pendingDelete.id], ({ failed, error }) => {
      if (failed > 0) toast.error(t(error ?? "errors:results.notFound"))
      else toast.success(t("manager:result.deleted"))
    })
    setPendingDelete(null)
  }

  const handleBulkDelete = () => {
    const ids = Array.from(selection.selected)
    if (ids.length === 0 || bulkProcessing) return

    deleteResults(ids, (summary) => {
      const message = describeBatch(t, summary)
      if (summary.failed > 0) {
        // Deleted rows leave the selection with the refreshed list.
        toast.error(message)
        return
      }
      toast.success(message)
      selection.clear()
    })
    setBulkConfirm(false)
    setTypeConfirmValue("")
  }

  const handleShare = (id: string) => (event?: { currentTarget: EventTarget | null }) => {
    captureFocusTrigger(shareReturnFocus, event)
    resultReturnFocus.current = null
    wantedDetailId.current = null
    setPendingShareId(id)
  }

  const dismissShare = () => {
    const returnFocus = shareReturnFocus.current
    shareReturnFocus.current = null
    setPendingShareId(null)
    // After the dialog unmounts. Radix restores focus on a timer as well.
    if (returnFocus) setTimeout(() => returnFocus.focus(), 0)
  }

  const confirmShare = async () => {
    if (!pendingShareId) return
    const url = `${window.location.origin}/r/${pendingShareId}`
    try {
      await navigator.clipboard.writeText(url)
      toast.success(t("manager:result.share.copied"))
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  const hasFilter = search.trim() !== "" || dateFilter !== ""
  const filterText = search.trim() || dateFilter
  const needsTypeConfirm =
    selection.allSelected && !hasFilter && selection.selected.size >= 20
  const confirmPhrase = t("manager:result.confirmAllPhrase")
  // Guard against empty confirm phrase (i18n missing/fallback) with strict validation.
  // Type-confirm gate requires both: i18n-key must exist + user must type exact phrase.
  const isConfirmPhraseValid = confirmPhrase && confirmPhrase.length > 0
  const isTypeConfirmValid =
    needsTypeConfirm ? isConfirmPhraseValid && typeConfirmValue === confirmPhrase : true

  const getBulkLabel = () => {
    if (!selection.selectionActive) return ""
    const count = selection.selected.size

    if (selection.allSelected) {
      if (hasFilter) {
        // Filtered scope: show "Alle gefilterten ausgewählt" + count of visible results.
        // Implementation sends only visible IDs; semantics: "all within filter scope".
        return t("manager:bulk.allFilteredSelected", { count })
      }
      // No filter: all results in list are selected.
      // Implementation sends all IDs; semantics: "all results".
      return t("manager:bulk.allSelected", { count })
    }

    // Partial selection: show count of selected items within filtered results.
    return t("manager:bulk.selected", { count })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4">
        <PageHeader
          title={t("manager:tabs.results")}
          subtitle={assignments ? undefined : t("manager:result.intro")}
          action={
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("manager:tabs.results")}>
              <FilterPill active={!assignments} onClick={() => setAssignments(false)}>
                {t("manager:assignments.gamesTab")}
              </FilterPill>
              <FilterPill active={assignments} onClick={() => {
                resultReturnFocus.current = null
                wantedDetailId.current = null
                setAssignments(true)
              }}>
                {t("manager:assignments.listTitle")}
              </FilterPill>
            </div>
          }
        />
      </div>

      {assignments ? <AssignmentList /> : results.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center">
          <EmptyState
            icon={BarChart3}
            headline={t("manager:result.emptyHeadline")}
            hint={t("manager:result.none")}
            action={{
              label: t("manager:runningGames.goToPlayTab"),
              onClick: () => selectConsoleTab("play"),
            }}
          />
        </div>
      ) : (
        <>
          <div className="mb-4 flex shrink-0 flex-col gap-4 sm:flex-row">
            <SearchField
              id="results-search"
              value={search}
              onChange={setSearch}
              placeholder={t("manager:result.searchPlaceholder")}
            />
            <div className="sm:w-52">
              <label htmlFor="results-date" className="sr-only">
                {t("manager:result.dateFilter")}
              </label>
              <DateInput
                id="results-date"
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
                aria-label={t("manager:result.dateFilter")}
              />
            </div>
          </div>

          {/* Bulk action toolbar */}
          {selection.selectionActive && (
            <BulkActionToolbar
              data-testid="results-bulk-toolbar"
              count={selection.selected.size}
              label={getBulkLabel()}
              onClear={selection.clear}
            >
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setBulkConfirm(true)
                  setTypeConfirmValue("")
                }}
                disabled={bulkProcessing}
              >
                {t("manager:bulk.deleteSelected")}
              </Button>
            </BulkActionToolbar>
          )}

          {filteredResults.length === 0 ? (
            <EmptyState
              icon={SearchX}
              headline={t("manager:result.noResults")}
              hint={t("manager:result.noResultsHint")}
            />
          ) : (
            <>
              <SelectAllControl
                id="results-select-all"
                data-testid="results-select-all"
                allSelected={selection.allSelected}
                someSelected={selection.someSelected}
                selectedCount={selection.selected.size}
                totalCount={filteredResults.length}
                onToggleAll={selection.toggleAll}
              />

              <div
                className={`min-h-0 flex-1 ${rowListClass}`}
                ref={listMotion("results", filteredResults.length)}
              >
                {filteredResults.map((r) => (
                  <div key={r.id}>
                    <ListRow
                      selected={selection.isSelected(r.id)}
                      selection={
                        <RowSelectionControl
                          data-testid={`result-select-${r.id}`}
                          checked={selection.isSelected(r.id)}
                          onChange={() => selection.toggle(r.id)}
                          ariaLabel={`Auswahl: ${r.subject} · ${formatDate(r.date, i18n?.language)}`}
                        />
                      }
                      leading={<BarChart3 className="size-5 shrink-0 text-ink-muted" aria-hidden />}
                      title={r.subject}
                      meta={
                        <>
                          {formatDate(r.date, i18n?.language)}
                          {" · "}
                          <span className="tabular-nums">
                            {t("manager:result.playerCount", {
                              count: r.playerCount,
                            })}
                          </span>
                        </>
                      }
                      onClick={handleOpen(r.id)}
                      bodyLabel={t("manager:result.open", { name: r.subject })}
                      density="compact"
                      actions={[
                        {
                          key: "share",
                          icon: Share2,
                          label: t("manager:result.share.action"),
                          onClick: handleShare(r.id),
                        },
                        {
                          key: "delete",
                          icon: Trash2,
                          label: t("manager:result.delete"),
                          destructive: true,
                          onClick: () =>
                            setPendingDelete({ id: r.id, subject: r.subject }),
                        },
                      ]}
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {/* Single delete dialog */}
      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null)
          }
        }}
        title={t("manager:result.delete")}
        description={t("manager:result.deleteConfirm", {
          name: pendingDelete?.subject ?? "",
        })}
        confirmLabel={t("common:delete")}
        onConfirm={handleDelete}
      />

      {/* Bulk delete dialog */}
      <AlertDialog
        open={bulkConfirm}
        onOpenChange={(open) => {
          if (!open) {
            setBulkConfirm(false)
            setTypeConfirmValue("")
          }
        }}
        title={t("manager:result.bulkDeleteTitle", {
          count: selection.selected.size,
        })}
        description={bulkConfirm && (
          <BulkNamePreview
            items={filteredResults.filter((r) => selection.isSelected(r.id))}
            getName={(r) => `${r.subject} · ${formatDate(r.date, i18n?.language)}`}
          >
            {t("manager:result.bulkDeleteWarning")}
            {hasFilter && (
              <span className="mt-2 block text-sm text-ink-muted">
                {t("manager:result.bulkDeleteFilterHint", { filter: filterText })}
              </span>
            )}
            {needsTypeConfirm && (
              <>
                <span className="mt-4 block text-sm">
                  {t("manager:result.typeToConfirm", { phrase: confirmPhrase })}
                </span>
                <input
                  data-testid="results-bulk-confirm-input"
                  type="text"
                  value={typeConfirmValue}
                  onChange={(e) => setTypeConfirmValue(e.target.value)}
                  placeholder={confirmPhrase}
                  className="mt-2 w-full rounded border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </>
            )}
          </BulkNamePreview>
        )}
        confirmLabel={t("manager:bulk.deleteSelected")}
        onConfirm={handleBulkDelete}
        confirmDisabled={bulkProcessing || !isTypeConfirmValid}
      />

      <AlertDialog
        open={pendingShareId !== null}
        onOpenChange={(open) => {
          if (!open) dismissShare()
        }}
        title={t("manager:result.share.confirmTitle")}
        description={t("manager:result.share.confirmDescription")}
        confirmLabel={t("manager:result.share.confirmAction")}
        confirmVariant="primary"
        onConfirm={() => confirmShare()}
      />

      {selectedResult && (
        <ResultModal
          result={selectedResult}
          onClose={() => setSelectedResult(null)}
          onCloseAutoFocus={handleResultCloseAutoFocus}
        />
      )}
    </div>
  )
}

export default ConfigResults
