import { EVENTS } from "@razzoozle/common/constants"
import type { Submission, SubmissionDecisionAck, SubmissionStatus } from "@razzoozle/common/types/submission"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { EmptyState, type ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { rowDestructiveAction } from "@razzoozle/web/features/manager/components/console/rowStyles"
import SearchField from "@razzoozle/web/features/manager/components/console/SearchField"
import { WorkspaceSplit, WorkspaceTabs } from "@razzoozle/web/features/manager/components/console/workspace"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { mergeSubmissions } from "@razzoozle/web/features/manager/hooks/useManagerConfig"
import { wordMatcher } from "@razzoozle/web/utils/searchWords"
import { Check, Inbox, Pencil, SquareCheck, Trash2, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { ApproveTarget, getApprovalTarget, getTargetName } from "./ApproveTarget"
import { RejectMenu } from "./RejectMenu"
import { SubmissionDetail } from "./SubmissionDetail"
import { SubmissionEditDialog } from "./SubmissionEditDialog"
import { reviewCategory, reviewTitle, SubmissionList, type ReviewRow } from "./SubmissionList"
import { SubmitLinkDialog } from "./SubmitLinkDialog"
import { useSubmissionActions } from "./useSubmissionActions"

const statuses = ["pending", "approved", "rejected"] as const
const desktopQuery = "(min-width: 961px)"
const versionOf = (row: { version: number }) => row.version ?? 0
type Receipt = { status: SubmissionStatus | "deleted"; version: number }
type Confirmation = { remove: ReviewRow[] } | { reopen: ReviewRow; legacy?: boolean }
type DecisionDialog = { kind: "approve" | "reject" | "custom"; rows: ReviewRow[] }

const ConfigSubmissions = () => {
  const { socket, isConnected } = useSocket()
  const { submissions, quizz, submitToken } = useConfig()
  const { t } = useTranslation()
  const actions = useSubmissionActions()
  const [filter, setFilter] = useState<SubmissionStatus>("pending")
  const [bulkMode, setBulkMode] = useState(false)
  const [activeId, setActiveId] = useState<string>()
  const [query, setQuery] = useState("")
  const [targetOpen, setTargetOpen] = useState(false)
  const [desktop, setDesktop] = useState(() => globalThis.matchMedia?.(desktopQuery).matches ?? true)
  const [full, setFull] = useState<Submission[]>()
  const [listError, setListError] = useState<string>()
  const [receipts, setReceipts] = useState<Record<string, Receipt>>({})
  const [target, setTarget] = useState("")
  const [createdQuiz, setCreatedQuiz] = useState<{ id: string; subject: string }>()
  const [edit, setEdit] = useState<{ submission: Submission; opener: HTMLElement }>()
  const [confirm, setConfirm] = useState<Confirmation>()
  const [decisionDialog, setDecisionDialog] = useState<DecisionDialog>()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const rejectRows = useRef<ReviewRow[]>([])
  const detailRegion = useRef<HTMLElement>(null)
  const returnToFilter = useRef(false)
  const dialogOpener = useRef<HTMLElement | null>(null)
  const focusAfterChange = useRef<"filter" | { row: string } | null>(null)
  const requestFull = useCallback(() => {
    socket.emit(EVENTS.MANAGER.LIST_SUBMISSIONS)
  }, [socket])

  useEffect(() => {
    const media = globalThis.matchMedia?.(desktopQuery)
    if (!media) return
    const update = () => setDesktop(media.matches)
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])

  useEffect(() => {
    if (!isConnected) return
    const refresh = () => { if (!running.current) requestFull() }
    refresh()
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [isConnected, requestFull])

  useEvent(EVENTS.MANAGER.SUBMISSIONS_DATA, useCallback((incoming: Submission[]) => {
    setListError(undefined)
    setFull((current) => mergeSubmissions(current ?? [], incoming))
  }, []))

  // Decisions publish the short config to the writing socket. Fetch the complete
  // record when a newer short record arrives, without resetting the open editor.
  const fullById = new Map(full?.map((record) => [record.id, record]))
  const loadedVersion = (id: string) => {
    const record = fullById.get(id)
    return record ? versionOf(record) : -1
  }
  const needsFull = submissions.some((entry) => versionOf(entry) > loadedVersion(entry.id))
  useEvent(EVENTS.MANAGER.CONFIG, (config) => {
    // A late config may describe a decision whose full reload was already requested.
    if (!running.current && config.submissions?.some((entry) =>
      versionOf(entry) > Math.max(loadedVersion(entry.id), receipts[entry.id]?.version ?? -1))) requestFull()
  })
  useEvent(EVENTS.MANAGER.SUBMISSION_ERROR, (message) => {
    // LIST_SUBMISSIONS has no acknowledgement. Decision failures have their own ack and error keys.
    if (message === "errors:generic.description") setListError(message)
  })

  const rows: ReviewRow[] = submissions.flatMap((meta) => {
    const record = fullById.get(meta.id)
    const newest = record && versionOf(record) >= versionOf(meta)
      ? {
        id: record.id, submittedBy: record.submittedBy, submittedAt: record.submittedAt,
        status: record.status, version: record.version, question: record.question.question,
      } : meta
    const receipt = receipts[meta.id]
    const current = receipt && receipt.version >= versionOf(newest) ? receipt : undefined
    const status = current?.status ?? newest.status
    if (status === "deleted") return []
    return [{
      entry: { ...newest, status, version: current?.version ?? versionOf(newest) },
      record: record?.status === status && (!current || versionOf(record) >= current.version) ? record : undefined,
      undo: !!current && status !== "pending",
    }]
  })
  const scoped = filter === "pending"
    ? rows.filter(({ entry, undo }) => entry.status === filter || undo)
    : rows.filter(({ entry }) => entry.status === filter).map((row) => ({ ...row, undo: false }))
  const matches = wordMatcher(query)
  const visible = scoped.filter((row) => !matches || matches(reviewTitle(row), row.entry.submittedBy, reviewCategory(row.record, t)))
  const regular = visible.filter(({ entry }) => entry.status === filter)
  const active = regular.find(({ entry }) => entry.id === activeId) ?? regular[0]
  if (active && active.entry.id !== activeId) setActiveId(active.entry.id)
  const ids = regular.map(({ entry }) => entry.id)
  const eligible = scoped.filter(({ entry }) => entry.status === filter)
  const selection = useEntitySelection(ids, eligible.map(({ entry }) => entry.id))
  const selected = eligible.filter(({ entry }) => selection.selected.has(entry.id))
  const destination = getApprovalTarget(target, quizz)
    ?? (target === createdQuiz?.id && !quizz.some(({ id }) => id === target) ? { quizzId: target } : undefined)
  const locked = busy || actions.busy || !isConnected
  const pending = filter === "pending"
  const bulkDetailCount = desktop ? selected.length : 0
  const forDecision = bulkDetailCount ? selected : active ? [active] : []
  const ready = forDecision.length > 0 && forDecision.every(({ record }) => !!record)
  const bulkReady = selected.length > 0 && selected.every(({ record }) => !!record)
  const statusTab = () => document.querySelector<HTMLElement>(`[data-testid="submission-filter-${filter}"]`)
  /** The title goes with the ID of a quiz just created, until the config lists it. */
  const chooseTarget = (value: string, createdTitle?: string) => {
    setTarget(value)
    setCreatedQuiz((created) => createdTitle ? { id: value, subject: createdTitle } : created?.id === value ? created : undefined)
  }

  useEffect(() => {
    const next = focusAfterChange.current
    if (!next) return
    focusAfterChange.current = null
    if (next === "filter") statusTab()?.focus()
    else if (detailRegion.current?.closest("[role=dialog]")) detailRegion.current.focus({ preventScroll: true })
    else (document.getElementById("submission-open-" + next.row) ?? statusTab())?.focus()
  })

  const reportFailure = (row: ReviewRow, error: string) =>
    toast.error(t("manager:submissions.decisionFailed", { question: reviewTitle(row), error: t(error) }))

  const recordDecision = (id: string, status: Receipt["status"], version: number) => {
    setReceipts((current) => ({ ...current, [id]: { status, version } }))
  }

  const advance = (done: string[], moveFocus = true) => {
    selection.deselect(done)
    if (!active || !done.includes(active.entry.id)) return
    const index = regular.indexOf(active)
    const next = [...regular.slice(index + 1), ...regular.slice(0, index)]
      .find(({ entry }) => !done.includes(entry.id))
    returnToFilter.current = !next && !!detailRegion.current?.closest("[role=dialog]")
    setActiveId(next?.entry.id)
    if (moveFocus) focusAfterChange.current = next ? { row: next.entry.id } : "filter"
  }

  const run = async (
    entries: ReviewRow[],
    status: Receipt["status"],
    send: (_row: ReviewRow) => Promise<SubmissionDecisionAck>,
    focusOrigins = [document.activeElement],
  ) => {
    if (running.current || locked) return
    running.current = true
    setBusy(true)
    const done: string[] = []
    const failed: ReviewRow[] = []
    try {
      for (const row of entries) {
        const result = await send(row)
        if ("error" in result) {
          reportFailure(row, result.error)
          failed.push(row)
          continue
        }
        recordDecision(row.entry.id, status, result.version)
        done.push(row.entry.id)
      }
      if (done.length) {
        const focused = document.activeElement
        advance(done, !focused || focused === document.body || focusOrigins.includes(focused))
        toast.success(t("manager:submissions." + {
          approved: "approved", rejected: "rejected", deleted: "deleted", pending: "reopened",
        }[status], { count: done.length }))
      }
      return failed
    } finally {
      requestFull()
      running.current = false
      setBusy(false)
    }
  }

  const approve = (entries: ReviewRow[], opener: HTMLElement) => {
    if (!destination) return
    let nextTarget = destination
    const returnFocus = decisionDialog?.kind === "approve" ? dialogOpener.current : null
    setDecisionDialog(undefined)
    void run(entries, "approved", async ({ entry, record }) => {
      if (!record) return { error: "errors:submission.notFound" }
      const result = await actions.approve({ id: entry.id, version: versionOf(record), ...nextTarget })
      if ("ok" in result && result.quizId && "newQuizTitle" in nextTarget) {
        chooseTarget(result.quizId, nextTarget.newQuizTitle)
        nextTarget = { quizzId: result.quizId }
      }
      return result
    }, [opener, returnFocus])
  }

  const reject = (entries: ReviewRow[], reason?: string, dialog?: DecisionDialog) => {
    void run(entries, "rejected", ({ entry, record }) => record
      ? actions.reject({ id: entry.id, version: versionOf(record), ...(reason && { reason }) })
      : Promise.resolve({ error: "errors:submission.notFound" }), [document.activeElement, dialogOpener.current]).then((failed) => {
        if (!dialog || !failed) return
        setDecisionDialog((current) => current === dialog
          ? failed.length ? { ...dialog, rows: failed } : undefined
          : current)
      })
  }

  const reopen = (row: ReviewRow, opener: HTMLElement | null, keepInTarget = false) => {
    if (running.current || locked) return
    const focusOrigins = [document.activeElement, opener]
    running.current = true
    setBusy(true)
    void actions.reopen({ id: row.entry.id, version: row.entry.version, ...(keepInTarget && { keepInTarget }) })
      .then((result) => {
        if ("ok" in result) {
          recordDecision(row.entry.id, "pending", result.version)
          const focused = document.activeElement
          advance([row.entry.id], !focused || focused === document.body || focusOrigins.includes(focused))
          toast.success(t("manager:submissions.reopened", { count: 1 }))
          if (filter === "pending" && (!document.activeElement || !opener?.isConnected || document.activeElement === opener)) {
            focusAfterChange.current = { row: row.entry.id }
          }
        } else if (result.error === "errors:submission.targetChanged" && !keepInTarget) {
          dialogOpener.current = opener
          setConfirm({ reopen: row })
        } else {
          reportFailure(row, result.error)
        }
      }).finally(() => {
        requestFull()
        running.current = false
        setBusy(false)
      })
  }

  const askDelete = (remove: ReviewRow[], opener: EventTarget | null = null) => {
    dialogOpener.current = opener instanceof HTMLElement ? opener : null
    setConfirm({ remove })
  }

  const askReopen = (row: ReviewRow, opener: HTMLElement) => {
    if (row.record && row.entry.status === "approved" && !row.record.target && !row.record.targetDeleted) {
      dialogOpener.current = opener
      setConfirm({ reopen: row, legacy: true })
    } else reopen(row, opener)
  }

  const restoreDialogFocus = (event: Event) => {
    event.preventDefault()
    const opener = dialogOpener.current
    if (opener?.isConnected && opener.getClientRects().length) opener.focus()
    else statusTab()?.focus()
  }

  const targetName = getTargetName(target, quizz, t("manager:submissions.editor.catalog"))
    ?? (target === createdQuiz?.id ? createdQuiz.subject : undefined)
  const approveLabel = (count: number) => count
    ? t("manager:submissions.approveCount", { count }) : t("manager:submissions.editor.approve")
  const pendingActions = (count: number) => (
    <div className="grid w-full grid-cols-2 gap-2 border-t-2 border-ink pt-3">
      {/* If the target rows disappear on pointer-down, their button cannot confirm new rows on pointer-up. */}
      {destination && <Button key={JSON.stringify(forDecision.map(({ entry }) => entry.id))} type="button" data-testid="submission-approve"
        variant="ghost" className="workspace-yellow col-span-2 min-w-0 rounded-sm text-ink" aria-label={[approveLabel(count), targetName].filter(Boolean).join(" ")}
        disabled={locked || !ready} onClick={event => approve(forDecision, event.currentTarget)}>
        <Check aria-hidden />
        <span className="min-w-0 leading-tight">
          <span className="block">{approveLabel(count)}</span>
          {targetName && <span className="block truncate text-xs">{targetName}</span>}
        </span>
      </Button>}
      <fieldset className="contents" disabled={locked}>
        <ApproveTarget value={target} onChange={chooseTarget} onOpenChange={setTargetOpen}
          variant={destination ? "secondary" : "primary"} />
      </fieldset>
      {!count && (
        <Button type="button" data-testid="submission-edit" variant="ghost" disabled={locked || !active?.record}
          className="rounded-sm underline decoration-2 underline-offset-4"
          onClick={(event) => {
            if (active?.record) setEdit({ submission: active.record, opener: event.currentTarget })
          }}><Pencil aria-hidden />{t("manager:submissions.edit")}</Button>
      )}
      <RejectMenu label={count ? t("manager:submissions.rejectCount", { count }) : t("manager:submissions.rejectMenu")}
        disabled={locked || !ready} onOpen={(opener) => {
          rejectRows.current = forDecision
          dialogOpener.current = opener
        }} onReject={(reason) => reject(rejectRows.current, reason)}
        onOther={() => setDecisionDialog({ kind: "custom", rows: rejectRows.current })} />
    </div>
  )

  const bulkActions: ListRowAction[] = pending ? (desktop ? [] : [
    {
      key: "approve", icon: Check, label: t("manager:submissions.editor.approve"), disabled: locked || !bulkReady,
      onClick: (event) => {
        dialogOpener.current = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null
        setDecisionDialog({ kind: "approve", rows: selected })
      },
    },
    {
      key: "reject", icon: X, label: t("manager:submissions.reject"), disabled: locked || !bulkReady,
      onClick: (event) => {
        dialogOpener.current = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null
        setDecisionDialog({ kind: "reject", rows: selected })
      },
    },
  ]) : [{
    key: "delete", icon: Trash2, label: t("common:delete"), disabled: locked,
    className: "text-ink-muted " + rowDestructiveAction,
    onClick: (event) => askDelete(selected, event?.currentTarget),
  }]

  const deletion = confirm && "remove" in confirm ? confirm.remove : undefined
  const replacement = confirm && "reopen" in confirm ? confirm.reopen : undefined
  const legacy = confirm && "reopen" in confirm && confirm.legacy
  const approval = decisionDialog?.kind === "approve" ? decisionDialog : undefined
  const rejection = decisionDialog?.kind === "reject" || decisionDialog?.kind === "custom" ? decisionDialog : undefined
  const describeRows = (entries: ReviewRow[]) => entries.slice(0, 5).map(reviewTitle)
    .concat(entries.length > 5 ? t("manager:bulk.andNMore", { count: entries.length - 5 }) : [])
  const switchFilter = (status: SubmissionStatus) => {
    setFilter(status)
    setActiveId(undefined)
    setBulkMode(false)
    selection.clear()
  }
  const title = t("manager:tabs.submissions")
  const listErrorNotice = listError && (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-status-offline-bg p-3">
      <p role="alert" className="text-sm text-status-offline-text">{t(listError)}</p>
      <Button type="button" variant="secondary" size="sm" data-testid="submission-list-retry" disabled={locked}
        onClick={requestFull}>{t("manager:assignments.retry")}</Button>
    </div>
  )
  const detailCount = pending ? bulkDetailCount : 0
  const previewPending = active && !active.record && !detailCount
  const detail = (active || pending && bulkDetailCount > 0) && (
    <SubmissionDetail row={active} count={detailCount} region={detailRegion}
      previewError={listErrorNotice || undefined}
      selectionSummary={selection.hiddenCount ? describeRows(selected).join(" · ") : undefined}
      actions={pending ? pendingActions(bulkDetailCount) : active && !bulkDetailCount && (
        <Button variant="ghost" type="button" disabled={locked || needsFull && !active.record}
          className="rounded-sm underline decoration-2 underline-offset-4"
          onClick={(event) => askReopen(active, event.currentTarget)}>{t("manager:submissions.reopen")}</Button>
      )} />
  )

  return (
    <div className="workspace mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5 text-ink" data-testid="submissions-review"
      onFocus={(event) => {
        // The sheet falls back to the page heading after its last row disappears.
        if (returnToFilter.current && event.target.id === "submissions-title") {
          returnToFilter.current = false
          statusTab()?.focus({ preventScroll: true })
        }
      }}>
      <PageHeader id="submissions-title" title={title}
        action={<SubmitLinkDialog token={submitToken} />} />
      <WorkspaceSplit sheetTitle={t("manager:submissions.review")} detail={detail || null}
        detailKey={pending && bulkDetailCount ? "bulk" : active?.entry.id}
        overlayOpen={!!(targetOpen || edit || confirm || decisionDialog)}>
        {(openDetail) => (
          <div className="flex min-w-0 flex-col gap-3">
            <SearchField id="submissions-search" value={query} placeholder={t("manager:submissions.search")}
              onChange={setQuery} />
            {!previewPending && listErrorNotice}
            <WorkspaceTabs label={t("manager:submissions.statusFilter.label")} value={filter} onChange={switchFilter}
              actions={(bulkMode || eligible.length > 0) && (
                <Button type="button" variant="ghost" size="sm" data-testid="submission-select-mode"
                  className="px-1 underline decoration-2 underline-offset-4 max-sm:px-0" disabled={locked} aria-expanded={bulkMode}
                  onClick={() => {
                    if (bulkMode) selection.clear()
                    setBulkMode(!bulkMode)
                  }}>
                  {/* The text alone stays beside the tabs on a phone. */}
                  {bulkMode ? <X aria-hidden className="max-sm:hidden" /> : <SquareCheck aria-hidden className="max-sm:hidden" />}
                  {t(bulkMode ? "common:cancel" : "manager:result.select")}
                </Button>
              )}
              tabs={statuses.map((status) => ({
                key: status, label: t("manager:submissions.statusFilter." + status),
                count: rows.filter(({ entry }) => entry.status === status).length,
                disabled: locked, testId: "submission-filter-" + status,
              }))}>
              {(visible.length > 0 || selected.length > 0) && <div data-testid="submission-list">
                {bulkMode && <SelectionBar id="submissions-select-all" label={title} emptyFocusId="submissions-search"
                  hiddenCount={selection.hiddenCount} selectedCount={selected.length} totalCount={regular.length} allSelected={selection.allSelected}
                  someSelected={selection.someSelected}
                  onToggleAll={() => { if (!locked) selection.toggleAll() }}
                  onClear={() => { if (!locked) selection.clear() }} actions={bulkActions} />}
                {visible.length > 0 && <SubmissionList rows={visible} activeId={active?.entry.id} checked={selection.selected}
                  busy={locked} bulkMode={bulkMode}
                  onSelect={(id, trigger) => { setActiveId(id); openDetail(trigger) }} onToggle={selection.toggle} onUndo={reopen}
                  onDelete={(row, opener) => askDelete([row], opener)} />}
              </div>}
              {visible.length === 0 && full && !listError && (
                <EmptyState icon={Inbox} headline={t(matches ? "manager:submissions.noMatches"
                  : rows.length ? "manager:submissions.statusEmpty.headline" : "manager:submissions.emptyHeadline")}
                  action={matches ? { label: t("manager:classes.resetFilters"), onClick: () => {
                    setQuery("")
                    document.getElementById("submissions-search")?.focus()
                  } } : undefined} />
              )}
            </WorkspaceTabs>
          </div>
        )}
      </WorkspaceSplit>
      {edit && (
        <SubmissionEditDialog {...edit} target={target} onTarget={chooseTarget} onClose={() => setEdit(undefined)}
          onApproved={(version) => {
            recordDecision(edit.submission.id, "approved", version)
            advance([edit.submission.id])
            toast.success(t("manager:submissions.approved", { count: 1 }))
            requestFull()
          }} />
      )}
      <DialogPanel open={!!approval} onOpenChange={(open) => { if (!open) setDecisionDialog(undefined) }}
        titleId="submissions-bulk-title" size="s"
        title={t("manager:submissions.approveCount", { count: approval?.rows.length ?? 0 })}
        subtitle={approval && describeRows(approval.rows).join(" · ")}
        onCloseAutoFocus={restoreDialogFocus}
        footer={<>
            <Button type="button" variant="secondary" onClick={() => setDecisionDialog(undefined)}>{t("common:cancel")}</Button>
            <Button type="button" disabled={locked || !destination || !approval}
              onClick={event => approval && approve(approval.rows, event.currentTarget)}>
              {t("manager:submissions.approveCount", { count: approval?.rows.length ?? 0 })}
            </Button>
        </>}>
        <ApproveTarget inline value={target} onChange={chooseTarget} />
      </DialogPanel>
      {rejection && (
        <RejectMenu custom={rejection.kind === "custom"} subtitle={describeRows(rejection.rows).join(" · ")}
          disabled={locked} onReject={(reason) => reject(rejection.rows, reason, rejection)}
          onDismiss={restoreDialogFocus} onClose={() => setDecisionDialog(undefined)} />
      )}
      <AlertDialog open={!!confirm} onOpenChange={(open) => { if (!open) setConfirm(undefined) }}
        onCloseAutoFocus={restoreDialogFocus}
        title={replacement ? t(legacy ? "manager:submissions.reopenOnly" : "manager:submissions.reopenChanged")
          : t("manager:submissions.deleteTitle", { count: deletion?.length ?? 1 })}
        description={replacement ? t(legacy ? "manager:submissions.reopenLegacy" : "manager:submissions.reopenOnly")
          : deletion && describeRows(deletion).join("\n")}
        confirmLabel={replacement ? t("manager:submissions.reopen") : t("common:delete")}
        confirmVariant={replacement ? "primary" : "danger"} confirmDisabled={locked}
        onConfirm={() => {
          if (replacement) reopen(replacement, dialogOpener.current, true)
          if (deletion) void run(deletion, "deleted", ({ entry }) => actions.remove({ id: entry.id, version: entry.version }),
            [document.activeElement, dialogOpener.current])
        }} />
    </div>
  )
}

export default ConfigSubmissions
