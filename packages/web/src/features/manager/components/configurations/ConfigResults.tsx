import { EVENTS } from "@razzoozle/common/constants"
import type { GameResult } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DateInput from "@razzoozle/web/components/DateInput"
import { InlineNotice } from "@razzoozle/web/components/manager/InlineNotice"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
import { duoCurious, duoStar } from "@razzoozle/web/features/characters/art/duo"
import { titleCoverUrl } from "@razzoozle/web/features/characters/art/cover"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import {
  EmptyState,
  SearchField,
} from "@razzoozle/web/features/manager/components/console"
import {
  CoverImage, WorkspaceDetail, WorkspaceList, WorkspacePage, WorkspaceRow, WorkspaceSplit,
} from "@razzoozle/web/features/manager/components/console/workspace"
import ResultModal from "@razzoozle/web/features/manager/components/ResultModal"
import ResultExportMenu from "@razzoozle/web/features/manager/components/results/ResultExportMenu"
import { buildResultMatrix, createPlayerResolver } from "@razzoozle/web/features/manager/components/results/resultMatrix"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { ResultModalProvider } from "@razzoozle/web/features/manager/contexts/result-modal-context"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import {
  captureFocusTrigger,
  useDeleteFocus,
} from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { formatMoment } from "@razzoozle/web/utils/formatWhen"
import { wordMatcher } from "@razzoozle/web/utils/searchWords"
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { BarChart3, Share2, SquareCheck, Trash2, X } from "lucide-react"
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
  // Stored date-only results display that calendar day in every time zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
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
  const { results: configResults, klassenEnabled, quizz } = useConfig()
  const selectConsoleTab = useSelectConsoleTab()
  // The address decides which result is open, so Back, reload and links work.
  const { result: openId, view, person } = useSearch({ strict: false })
  const navigate = useNavigate()
  const router = useRouter()
  const [assignmentsChosen, setAssignmentsChosen] = useState(false)
  const assignments = Boolean(klassenEnabled) && assignmentsChosen
  const [inspectedId, setInspectedId] = useState<string>()
  const inspected = useRef<string | undefined>(undefined)
  const [bulkMode, setBulkMode] = useState(false)
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(() => new Set())
  const results = useMemo(() => configResults.filter(({ id }) => !deletedIds.has(id)), [configResults, deletedIds])
  const [hiddenNames, setHiddenNames] = useState<ReadonlySet<string>>(() => new Set())
  const [selectedResult, setSelectedResult] = useState<GameResult | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [search, setSearch] = useState("")
  const [dateFilter, setDateFilter] = useState("")
  const [pendingDelete, setPendingDelete] = useState<{
    id: string
    name: string
    fromDetail: boolean
  } | null>(null)
  const [pendingShare, setPendingShare] = useState<{ id: string; from?: "detail" | "analysis" } | null>(null)
  const shareReturnFocus = useRef<HTMLElement | null>(null)
  const resultReturnFocus = useRef<HTMLElement | null>(null)
  const deleteFocus = useDeleteFocus("results-select-all", "results-heading")
  // Results whose details are on their way, at most one request each.
  const openDetailIds = useRef(new Set<string>())
  const [bulkConfirm, setBulkConfirm] = useState(false)
  const [typeConfirmValue, setTypeConfirmValue] = useState("")
  const { t, i18n } = useTranslation()

  // A row previews its result without changing the address of the analysis.
  const activeId = openId ?? inspectedId
  const wantedId = () => router.latestLocation.search.result ?? inspected.current
  const inspect = (id?: string) => {
    inspected.current = id
    setInspectedId(id)
    setNotFound(false)
  }

  const showResult = (id?: string, nextView?: "personen") =>
    void navigate({
      to: "/manager/config/$tab",
      params: { tab: "results" },
      search: { result: id, view: nextView },
      // Only leaving the list adds a step to the history: Back always leads to it.
      replace: id === undefined || router.latestLocation.search.result !== undefined,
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
    if (router.latestLocation.search.result === undefined) return
    if (!router.latestLocation.state?.fromTable) return showResult()
    // A table lies behind the sheet and would reopen the result: replace that step.
    const stop = router.history.subscribe(() => {
      stop()
      showResult()
    })
    router.history.back()
  }

  const rejectResult = () => {
    inspect()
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
          inspect()
          closeResult()
        }
      },
      // Do not wait for the remaining blocks of a large deletion.
      { next: true },
    )
  }

  useEffect(() => {
    if (activeId === undefined) {
      setSelectedResult(null)
      return
    }
    setNotFound(false)
    if (!isResultId(activeId)) rejectResult()
    else if (isConnected && selectedResult?.id !== activeId) requestResult(activeId)
  }, [activeId, isConnected, socket])

  const filteredResults = useMemo(() => {
    const matches = wordMatcher(search)

    if (!matches && !dateFilter) {
      return results
    }

    return results.filter((r) => {
      const matchesSearch = !matches || matches(r.subject)
      const matchesDate = !dateFilter || localDateKey(r.date) === dateFilter

      return matchesSearch && matchesDate
    })
  }, [results, search, dateFilter])

  const selection = useEntitySelection<string>(
    filteredResults.map((r) => r.id),
    results.map((r) => r.id),
  )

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
            if (succeeded.length > 0) {
              setDeletedIds((previous) => new Set([...previous, ...succeeded]))
              selection.deselect(succeeded)
              const current = wantedId()
              if (current && succeeded.includes(current)) {
                inspect()
                closeResult()
              }
            }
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
        toast.error(message)
        return
      }
      toast.success(message)
      selection.clear()
    })
    setBulkConfirm(false)
    setTypeConfirmValue("")
  }

  const handleShare = (id: string, from?: "detail" | "analysis") => (event?: { currentTarget: EventTarget | null }) => {
    captureFocusTrigger(shareReturnFocus, event)
    // A row action can supersede an in-flight read for another result.
    const selectedId = wantedId()
    if (selectedId !== id && selectedId !== selectedResult?.id) {
      resultReturnFocus.current = null
      inspect()
      closeResult()
    }
    setPendingShare({ id, from })
  }

  const dismissShare = () => {
    const returnFocus = shareReturnFocus.current
    shareReturnFocus.current = null
    setPendingShare(null)
    // After the dialog unmounts. Radix restores focus on a timer as well.
    if (returnFocus) setTimeout(() => returnFocus.focus(), 0)
  }

  const confirmShare = async () => {
    if (!pendingShare) return
    const url = `${window.location.origin}/r/${pendingShare.id}`
    try {
      await navigator.clipboard.writeText(url)
      toast.success(t("manager:result.share.copied"))
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  const hasFilter = search.trim() !== "" || dateFilter !== ""
  const filterText = [search.trim(), dateFilter].filter(Boolean).join(" · ")
  const needsTypeConfirm =
    selection.selected.size >= 20 && results.every((r) => selection.isSelected(r.id))
  const confirmPhrase = t("manager:result.confirmAllPhrase")
  // Guard against empty confirm phrase (i18n missing/fallback) with strict validation.
  // Type-confirm gate requires both: i18n-key must exist + user must type exact phrase.
  const isConfirmPhraseValid = confirmPhrase && confirmPhrase.length > 0
  const isTypeConfirmValid =
    needsTypeConfirm ? isConfirmPhraseValid && typeConfirmValue === confirmPhrase : true

  const meta = filteredResults.find(({ id }) => id === activeId)
  const result = selectedResult?.id === activeId ? selectedResult : null
  const resultNames = (id: string) => ({
    visible: !hiddenNames.has(id),
    toggle: () => setHiddenNames((previous) => {
      const next = new Set(previous)
      if (!next.delete(id)) next.add(id)
      return next
    }),
  })
  const matrix = useMemo(() => result && buildResultMatrix(result, createPlayerResolver(result, false, t)), [result, t])
  const questionStats = matrix?.questions.flatMap(({ index, correctPct }) =>
    correctPct === null ? [] : [{ index, correctPct }],
  ) ?? []
  const numbers = new Intl.NumberFormat(i18n?.language, { maximumFractionDigits: 1 })
  const percents = new Intl.NumberFormat(i18n?.language, { style: "percent" })
  const askDelete = (id: string, name: string, fromDetail = false) => (event?: { currentTarget: EventTarget | null }) => {
    deleteFocus.capture(event)
    setPendingDelete({ id, name, fromDetail })
  }
  // Keep confirmations inside the dialog that opened them, including its focus scope.
  const deleteDialog = (
    <AlertDialog
      open={pendingDelete !== null}
      onOpenChange={(open) => { if (!open) setPendingDelete(null) }}
      title={t("manager:result.delete")}
      description={t("manager:result.deleteConfirm", { name: pendingDelete?.name ?? "" })}
      confirmLabel={t("common:delete")}
      onConfirm={handleDelete}
      onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
    />
  )
  const shareDialog = (
    <AlertDialog
      open={pendingShare !== null}
      onOpenChange={(open) => { if (!open) dismissShare() }}
      size="s"
      title={t("manager:resultView.shareTitle")}
      description={`${t("manager:resultView.shareText")} ${t("manager:result.shareHiddenHint")}`}
      confirmLabel={t("manager:resultView.shareAction")}
      confirmVariant="primary"
      onConfirm={() => confirmShare()}
    />
  )
  const endSelection = () => {
    selection.clear()
    setBulkMode(false)
  }
  const selectedResults = bulkMode ? results.filter(({ id }) => selection.isSelected(id)) : []
  const detail = bulkMode ? (
    <WorkspaceDetail
      title={t("manager:bulk.selected", { count: selectedResults.length })}
      meta={t("manager:bulk.selectionHint")}
      secondary={[{ label: t("quizz:list.selectDone"), onClick: endSelection }]}
    >
      <ul className="list-disc space-y-1 pl-5">
        {selectedResults.slice(0, 5).map(r => <li key={r.id}>{r.subject} · {formatMoment(r.date, i18n?.language, "short")}</li>)}
      </ul>
      {selectedResults.length > 5 && t("manager:bulk.andNMore", { count: selectedResults.length - 5 })}
    </WorkspaceDetail>
  ) : meta ? (
    <WorkspaceDetail
      title={meta.subject}
      eyebrow={t("manager:result.eyebrow")}
      meta={formatMoment(meta.date, i18n?.language, "short")}
      figure={duoStar}
      primary={result ? {
        label: t("manager:result.openAnalysis"), icon: BarChart3,
        onClick: trigger => {
          resultReturnFocus.current = trigger
          showResult(result.id)
        },
      } : undefined}
      secondary={result ? [{
        label: t("manager:resultView.share"), icon: Share2,
        onClick: currentTarget => handleShare(result.id, "detail")({ currentTarget }),
      }] : undefined}
      extraActions={result && (
        <ResultModalProvider key={result.id} result={result} onClose={closeResult} names={resultNames(result.id)}>
          <ResultExportMenu textAction />
        </ResultModalProvider>
      )}
      danger={result ? {
        label: t("common:delete"), icon: Trash2,
        onClick: currentTarget => askDelete(result.id, `${meta.subject} · ${formatMoment(meta.date, i18n?.language)}`, true)({ currentTarget }),
      } : undefined}
    >
      {result ? (
        <>
          <dl className="grid grid-cols-2 divide-x divide-line border-b border-line pb-4">
            <div className="pr-3">
              <dt className="text-ink-subtle">{t("manager:result.learnerLabel")}</dt>
              <dd className="text-xl font-bold tabular-nums">{numbers.format(result.players.length)}</dd>
            </div>
            {matrix && matrix.scoredTotal > 0 && matrix.rows.length > 0 && (
              <div className="pl-3">
                <dt className="text-ink-subtle">{t("manager:result.averageCorrect")}</dt>
                <dd className="text-xl font-bold tabular-nums">
                  {numbers.format(matrix.averageCorrect)}
                  {" / "}{numbers.format(matrix.scoredTotal)}
                </dd>
              </div>
            )}
          </dl>
          {questionStats.length > 0 && (
            <section className="mb-3 space-y-2">
              <h3 className="font-semibold">{t("manager:result.stats.correctAnswers")}</h3>
              <ul className="space-y-2">
                {questionStats.map(({ index, correctPct }) => (
                  <li key={index} className="flex items-center gap-2">
                    <span>{t("manager:result.questionNumber", { number: numbers.format(index + 1) })}</span>
                    <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-sm bg-surface-3">
                      <span className="block h-full rounded-sm bg-state-correct" style={{ width: `${correctPct}%` }} />
                    </span>
                    <span className="min-w-12 text-right font-semibold tabular-nums">{percents.format(correctPct / 100)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {pendingShare?.from === "detail" && shareDialog}
          {pendingDelete?.fromDetail && deleteDialog}
        </>
      ) : (
        <p role="status">{t(isConnected ? "common:loading" : "common:reconnecting")}</p>
      )}
    </WorkspaceDetail>
  ) : null

  return (
    <WorkspacePage id="results-heading" title={t("manager:tabs.results")}>
      {klassenEnabled && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("manager:tabs.results")}>
          <FilterPill active={!assignments} onClick={() => setAssignmentsChosen(false)}>
            {t("manager:assignments.gamesTab")}
          </FilterPill>
          <FilterPill active={assignments} onClick={() => {
            resultReturnFocus.current = null
            inspect()
            closeResult()
            setAssignmentsChosen(true)
          }}>
            {t("manager:assignments.listTitle")}
          </FilterPill>
        </div>
      )}

      {notFound && <InlineNotice tone="error">{t("errors:results.notFound")}</InlineNotice>}

      {assignments ? <AssignmentList /> : results.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          headline={t("manager:result.emptyHeadline")}
          hint={t("manager:result.none")}
          action={{
            label: t("manager:runningGames.goToPlayTab"),
            onClick: () => selectConsoleTab("play"),
          }}
        />
      ) : (
        <WorkspaceSplit sheetTitle={t("manager:result.analysis")} detail={detail} detailKey={bulkMode ? "multiple" : meta?.id}
          overlayOpen={Boolean(openId || pendingShare?.from === "detail" || pendingDelete?.fromDetail)}>
          {(openDetail) => (
            <>
              <div className="mb-4 flex flex-col gap-3 sm:flex-row">
                <SearchField
                  id="results-search"
                  value={search}
                  onChange={setSearch}
                  placeholder={t("manager:result.searchPlaceholder")}
                />
                <div className="sm:w-52 sm:shrink-0">
                  <label htmlFor="results-date" className="sr-only">
                    {t("manager:result.dateFilter")}
                  </label>
                  <DateInput
                    id="results-date"
                    value={dateFilter}
                    onChange={(event) => setDateFilter(event.target.value)}
                    aria-label={t("manager:result.dateFilter")}
                    className="rounded-sm border-2"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-x-2 pb-1">
                <p aria-live="polite" className="text-sm font-semibold">
                  {t("manager:result.gameCount", { count: filteredResults.length, formattedCount: numbers.format(filteredResults.length) })}
                </p>
                <Button variant="ghost" size="sm" className="underline decoration-2 underline-offset-4" aria-expanded={bulkMode}
                  onClick={bulkMode ? endSelection : () => setBulkMode(true)}>
                  {bulkMode ? <X aria-hidden /> : <SquareCheck aria-hidden />}
                  {t(bulkMode ? "common:cancel" : "manager:result.select")}
                </Button>
              </div>

              {bulkMode && (
                <div className="min-h-23 sm:min-h-11">
                  <SelectionBar
                    id="results-select-all"
                    emptyFocusId="results-heading"
                    data-testid="results-bulk-toolbar"
                    label={t("manager:tabs.results")}
                    selectedCount={selection.selected.size}
                    hiddenCount={selection.hiddenCount}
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
                </div>
              )}

              {filteredResults.length === 0 ? (
                <EmptyState
                  figure={duoCurious}
                  headline={t("manager:result.noResults")}
                  action={{
                    label: t("manager:result.resetFilters"),
                    onClick: () => { setSearch(""); setDateFilter("") },
                  }}
                />
              ) : (
                <WorkspaceList label={t("manager:tabs.results")}>
                  {filteredResults.map((r) => {
                    const moment = formatMoment(r.date, i18n?.language)
                    const name = moment ? `${r.subject} · ${moment}` : r.subject
                    return (
                      <WorkspaceRow
                        key={r.id}
                        testId={bulkMode ? `result-select-${r.id}` : undefined}
                        multiple={bulkMode}
                        selected={bulkMode ? selection.isSelected(r.id) : r.id === activeId}
                        title={r.subject}
                        menuName={name}
                        meta={<>{moment && <>{formatMoment(r.date, i18n?.language, "short")} · </>}<span className="whitespace-nowrap">{t("manager:result.playerCount", { count: r.playerCount })}</span></>}
                        ariaLabel={bulkMode ? name : t("manager:result.open", { name })}
                        cover={<CoverImage src={titleCoverUrl(r.subject, quizz)} motif="classic" />}
                        onSelect={trigger => {
                          if (bulkMode) return selection.toggle(r.id)
                          inspect(r.id)
                          openDetail(trigger)
                        }}
                        actions={bulkMode ? undefined : [
                          { key: "share", icon: Share2, label: t("manager:result.share.action"), title: `${t("manager:result.share.action")} · ${name}`, onClick: handleShare(r.id) },
                          { key: "delete", icon: Trash2, label: t("manager:result.delete"), title: `${t("manager:result.delete")} · ${name}`, destructive: true, onClick: askDelete(r.id, name) },
                        ]}
                      />
                    )
                  })}
                </WorkspaceList>
              )}
            </>
          )}
        </WorkspaceSplit>
      )}

      {!pendingDelete?.fromDetail && deleteDialog}

      {/* Bulk delete dialog */}
      <AlertDialog
        open={bulkConfirm}
        size="m"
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
          <>
            <span data-bulk-preview="true" className="block text-sm text-ink-medium">
              {results.filter((r) => selection.isSelected(r.id)).map((r) => (
                <span key={r.id} className="block">{r.subject} · {formatMoment(r.date, i18n?.language)}</span>
              ))}
            </span>
            <span className="mt-4 block">{t("manager:result.bulkDeleteWarning")}</span>
            {/* Only while the filter covers everything that is about to go. */}
            {hasFilter &&
              filteredResults.filter((r) => selection.isSelected(r.id)).length === selection.selected.size && (
              <span className="mt-2 block text-sm text-ink-muted">
                {t("manager:result.bulkDeleteFilterHint", { filter: filterText })}
              </span>
            )}
            {needsTypeConfirm && (
              <>
                <label htmlFor="results-bulk-confirm" className="mt-4 block text-sm">
                  {t("manager:result.typeToConfirm", { phrase: confirmPhrase })}
                </label>
                <input
                  id="results-bulk-confirm"
                  data-testid="results-bulk-confirm-input"
                  type="text"
                  value={typeConfirmValue}
                  onChange={(e) => setTypeConfirmValue(e.target.value)}
                  placeholder={confirmPhrase}
                  className="mt-2 min-h-11 w-full rounded-sm border-2 border-ink-subtle bg-surface px-3 py-2 text-sm"
                />
              </>
            )}
          </>
        )}
        confirmLabel={t("manager:bulk.deleteSelected")}
        onConfirm={handleBulkDelete}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
        confirmDisabled={bulkProcessing || !isTypeConfirmValid}
      />

      {!pendingShare?.from && shareDialog}

      {result && activeId === openId && (
        <ResultModal
          key={result.id}
          result={result}
          names={resultNames(result.id)}
          view={view ?? "fragen"}
          person={person}
          onPersonChange={(key) => showPerson(result.id, key)}
          onViewChange={(next) => showResult(result.id, next === "personen" ? next : undefined)}
          onShare={handleShare(result.id, "analysis")}
          shareConfirmation={pendingShare?.from === "analysis" ? shareDialog : undefined}
          onClose={closeResult}
          onCloseAutoFocus={handleResultCloseAutoFocus}
        />
      )}
    </WorkspacePage>
  )
}

export default ConfigResults
