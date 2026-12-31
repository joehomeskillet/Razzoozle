import { rowListClass } from "../console/rowStyles"
import { EVENTS } from "@razzoozle/common/constants"
import type { GameResult } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import DateInput from "@razzoozle/web/components/DateInput"
import { InlineNotice } from "@razzoozle/web/components/manager/InlineNotice"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import {
  EmptyState,
  ListRow,
  SearchField,
} from "@razzoozle/web/features/manager/components/console"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import ResultModal from "@razzoozle/web/features/manager/components/ResultModal"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import {
  captureFocusTrigger,
  useDeleteFocus,
} from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { formatMoment } from "@razzoozle/web/utils/formatWhen"
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { BarChart3, SearchX, Share2, Trash2 } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import AssignmentList from "./assignments/AssignmentList"
import { type AckSummary, describeBatch, useAckQueue } from "./useAckQueue"

/** Same rule as safe_asset_id. The server leaves any other ID unanswered. */
const isResultId = (id: string) =>
  /^[A-Za-z0-9_-]+$/.test(id) && !["__proto__", "constructor", "prototype"].includes(id)

// The server rejects larger results:bulkDelete requests.
const BULK_LIMIT = 200

const localDateKey = (iso: string) => {
  const d = new Date(iso)
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")

  return `${d.getFullYear()}-${month}-${day}`
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    // The person's sheet was opened from a table, which is one step back.
    fromTable?: boolean
  }
}

const ConfigResults = () => {
  const { socket, isConnected } = useSocket()
  const { results, klassenEnabled } = useConfig()
  const selectConsoleTab = useSelectConsoleTab()
  // The address decides which result is open, so Back, reload and links work.
  const { result: openId, view, person } = useSearch({ strict: false })
  const navigate = useNavigate()
  const router = useRouter()
  const [assignmentsChosen, setAssignmentsChosen] = useState(false)
  const assignments = Boolean(klassenEnabled) && assignmentsChosen
  const [selectedResult, setSelectedResult] = useState<GameResult | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [search, setSearch] = useState("")
  const [dateFilter, setDateFilter] = useState("")
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    name: string
  } | null>(null)
  const [pendingShareId, setPendingShareId] = useState<string | null>(null)
  const shareReturnFocus = useRef<HTMLElement | null>(null)
  const resultReturnFocus = useRef<HTMLElement | null>(null)
  const deleteFocus = useDeleteFocus("results-select-all", "results-heading")
  // Results whose details are on their way, at most one request each.
  const openDetailIds = useRef(new Set<string>())
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [typeConfirmValue, setTypeConfirmValue] = useState("")
  const { t, i18n } = useTranslation()

  // The render lags behind the address: a second click must see the first one.
  const wantedId = () => router.latestLocation.search.result

  const showResult = (id?: string, nextView?: "personen") =>
    void navigate({
      to: "/manager/config/$tab",
      params: { tab: "results" },
      search: { result: id, view: nextView },
      // Only leaving the list adds a step to the history: Back always leads to it.
      replace: id === undefined || wantedId() !== undefined,
    })

  // Opening a sheet adds one step, so Back leads to the table. Paging through
  // people replaces it and keeps that knowledge.
  const showPerson = (id: string, key?: string) => {
    const { state } = router.latestLocation
    if (key === undefined && state?.fromTable) return router.history.back()
    void navigate({
      to: "/manager/config/$tab",
      params: { tab: "results" },
      search: { result: id, view, person: key },
      replace: key === undefined || person !== undefined,
      state: { fromTable: key !== undefined && (person === undefined || Boolean(state?.fromTable)) },
    })
  }

  const closeResult = () => {
    setSelectedResult(null)
    if (wantedId() === undefined) return
    if (!router.latestLocation.state?.fromTable) return showResult()
    // A table lies behind the sheet and would reopen the result: replace that step.
    const stop = router.history.subscribe(() => {
      stop()
      showResult()
    })
    router.history.back()
  }

  const rejectResult = () => {
    setNotFound(true)
    closeResult()
  }

  // The error names no result. The queue sends one request at a time, so every
  // reply has an owner. Its own hook keeps the delete button usable meanwhile.
  const { enqueue: enqueueRead } = useAckQueue(EVENTS.MANAGER.ERROR_MESSAGE)
  const { busy: bulkProcessing, enqueue } = useAckQueue(
    EVENTS.MANAGER.ERROR_MESSAGE,
    (message) => {
      if (message.startsWith("errors:results.")) toast.error(t(message))
    },
  )

  const requestResult = (id: string) => {
    if (openDetailIds.current.has(id)) return
    openDetailIds.current.add(id)
    let details: GameResult | undefined
    enqueueRead(
      [{
        send: ({ complete }) => {
          if (wantedId() === id) socket.emit(EVENTS.RESULTS.GET, id)
          else complete(null)
        },
        replies: {
          [EVENTS.MANAGER.ERROR_MESSAGE]: (message) =>
            message === "errors:results.notFound" ? message : null,
          [EVENTS.RESULTS.DATA]: (data) => {
            if (data.id !== id) return false
            details = data
            return true
          },
        },
      }],
      ({ error }) => {
        openDetailIds.current.delete(id)
        // Another result, Teilen in a row or another tab came in between.
        if (wantedId() !== id) return
        if (details) setSelectedResult(details)
        else if (error === "errors:results.notFound") rejectResult()
        else if (error === "errors:connection.timeout") {
          toast.error(t(error))
          closeResult()
        }
      },
      // Do not wait for the remaining blocks of a large deletion.
      { next: true },
    )
  }

  useEffect(() => {
    if (openId === undefined) {
      setSelectedResult(null)
      return
    }
    setNotFound(false)
    if (!isResultId(openId)) rejectResult()
    else if (isConnected && selectedResult?.id !== openId) requestResult(openId)
  }, [openId, isConnected, socket])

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

  const selection = useEntitySelection<string>(
    filteredResults.map((r) => r.id),
    results.map((r) => r.id),
  )

  const handleOpen = (id: string) => (event?: { currentTarget: EventTarget | null }) => {
    captureFocusTrigger(resultReturnFocus, event)
    showResult(id)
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

    deleteFocus.release()
    deleteResults([pendingDelete.id], ({ failed, error }) => {
      if (failed > 0) toast.error(t(error ?? "errors:results.notFound"))
      else toast.success(t("manager:result.deleted"))
    })
    setPendingDelete(null)
  }

  const handleBulkDelete = () => {
    const ids = Array.from(selection.selected)
    if (ids.length === 0 || bulkProcessing) return

    deleteFocus.release()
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
    // Sharing from the open dialog keeps it open; in a row it drops a pending one.
    if (selectedResult?.id !== id) {
      resultReturnFocus.current = null
      closeResult()
    }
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
    selection.selected.size >= 20 && results.every((r) => selection.isSelected(r.id))
  const confirmPhrase = t("manager:result.confirmAllPhrase")
  // Guard against empty confirm phrase (i18n missing/fallback) with strict validation.
  // Type-confirm gate requires both: i18n-key must exist + user must type exact phrase.
  const isConfirmPhraseValid = confirmPhrase && confirmPhrase.length > 0
  const isTypeConfirmValid =
    needsTypeConfirm ? isConfirmPhraseValid && typeConfirmValue === confirmPhrase : true

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4">
        <PageHeader
          id="results-heading"
          title={t("manager:tabs.results")}
          action={klassenEnabled && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("manager:tabs.results")}>
              <FilterPill active={!assignments} onClick={() => setAssignmentsChosen(false)}>
                {t("manager:assignments.gamesTab")}
              </FilterPill>
              <FilterPill active={assignments} onClick={() => {
                resultReturnFocus.current = null
                closeResult()
                setAssignmentsChosen(true)
              }}>
                {t("manager:assignments.listTitle")}
              </FilterPill>
            </div>
          )}
        />
      </div>

      {notFound && (
        <div className="mb-4 shrink-0">
          <InlineNotice tone="error">{t("errors:results.notFound")}</InlineNotice>
        </div>
      )}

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

          <SelectionBar
            id="results-select-all"
            emptyFocusId="results-heading"
            data-testid="results-bulk-toolbar"
            label={t("manager:tabs.results")}
            selectedCount={selection.selected.size}
            totalCount={filteredResults.length}
            allSelected={selection.allSelected}
            someSelected={selection.someSelected}
            onToggleAll={selection.toggleAll}
            onClear={selection.clear}
            actions={[
              {
                key: "delete",
                icon: Trash2,
                label: t("manager:bulk.deleteSelected"),
                destructive: true,
                disabled: bulkProcessing,
                onClick: (event) => {
                  deleteFocus.capture(event)
                  setBulkConfirm(true)
                  setTypeConfirmValue("")
                },
              },
            ]}
          />

          {filteredResults.length === 0 ? (
            <EmptyState
              icon={SearchX}
              headline={t("manager:result.noResults")}
            />
          ) : (
            <div
              className={`min-h-0 flex-1 ${rowListClass}`}
              ref={listMotion("results", filteredResults.length)}
            >
              {filteredResults.map((r) => {
                const moment = formatMoment(r.date, i18n?.language)
                const name = moment ? `${r.subject} · ${moment}` : r.subject
                return <div key={r.id}>
                  <ListRow
                    selected={selection.isSelected(r.id)}
                    selection={
                      <RowSelectionControl
                        data-testid={`result-select-${r.id}`}
                        checked={selection.isSelected(r.id)}
                        onChange={() => selection.toggle(r.id)}
                        ariaLabel={name}
                      />
                    }
                    leading={<BarChart3 className="size-5 shrink-0 text-ink-muted" aria-hidden />}
                    title={r.subject}
                    meta={
                      <>
                        {moment}
                        {" · "}
                        <span className="tabular-nums">
                          {t("manager:result.playerCount", {
                            count: r.playerCount,
                          })}
                        </span>
                      </>
                    }
                    onClick={handleOpen(r.id)}
                    bodyLabel={t("manager:result.open", { name })}
                    actions={[
                      {
                        key: "share",
                        icon: Share2,
                        label: `${t("manager:result.share.action")} · ${name}`,
                        onClick: handleShare(r.id),
                      },
                      {
                        key: "delete",
                        icon: Trash2,
                        label: `${t("manager:result.delete")} · ${name}`,
                        destructive: true,
                        onClick: (event) => {
                          deleteFocus.capture(event)
                          setPendingDelete({ id: r.id, name })
                        },
                      },
                    ]}
                  />
                </div>
              })}
            </div>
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
          name: pendingDelete?.name ?? "",
        })}
        confirmLabel={t("common:delete")}
        onConfirm={handleDelete}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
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
            items={results.filter((r) => selection.isSelected(r.id))}
            getName={(r) => `${r.subject} · ${formatMoment(r.date, i18n?.language)}`}
          >
            {t("manager:result.bulkDeleteWarning")}
            {/* Only while the filter covers everything that is about to go. */}
            {hasFilter &&
              filteredResults.filter((r) => selection.isSelected(r.id)).length === selection.selected.size && (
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
                  className="mt-2 w-full rounded border-2 border-hairline bg-surface px-2.75 py-1.75 text-sm"
                />
              </>
            )}
          </BulkNamePreview>
        )}
        confirmLabel={t("manager:bulk.deleteSelected")}
        onConfirm={handleBulkDelete}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
        confirmDisabled={bulkProcessing || !isTypeConfirmValid}
      />

      <AlertDialog
        open={pendingShareId !== null}
        onOpenChange={(open) => {
          if (!open) dismissShare()
        }}
        size="s"
        title={t("manager:resultView.shareTitle")}
        description={t("manager:resultView.shareText")}
        confirmLabel={t("manager:resultView.shareAction")}
        confirmVariant="primary"
        onConfirm={() => confirmShare()}
      />

      {selectedResult && selectedResult.id === openId && (
        <ResultModal
          result={selectedResult}
          view={view ?? "fragen"}
          person={person}
          onPersonChange={(key) => showPerson(selectedResult.id, key)}
          onViewChange={(next) => showResult(selectedResult.id, next === "personen" ? next : undefined)}
          onShare={handleShare(selectedResult.id)}
          onClose={closeResult}
          onCloseAutoFocus={handleResultCloseAutoFocus}
        />
      )}
    </div>
  )
}

export default ConfigResults
