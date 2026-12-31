import type { AssignmentReport, AssignmentSummary } from "@razzoozle/common/validators/assignment"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import StatusBadge from "@razzoozle/web/components/StatusBadge"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import { AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import { managerAssignmentsApi as api } from "@razzoozle/web/features/manager/api/assignments"
import { EmptyState, ListRow, SectionCard, listMotion, rowDividersClass } from "@razzoozle/web/features/manager/components/console"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { formatDeadline } from "@razzoozle/web/features/manager/utils/deadline"
import { ChevronLeft, CircleStop, ClipboardList, Download, Pencil, RefreshCw, Share2, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import AssignmentDetail from "./AssignmentDetail"
import AssignmentEditDialog from "./AssignmentEditDialog"
import AssignmentShareDialog from "./AssignmentShareDialog"
import { downloadAssignmentCsv } from "./assignmentExport"

type Action = "share" | "edit" | "close" | "delete"
type Load = { id?: string }
type Mutation = { run: () => Promise<void>; opener: HTMLElement | null; keepFocus?: boolean }
const tone = { open: "online", closed: "pending", unavailable: "offline" } as const
const rowId = (id: string) => `assignment-row-${id}`

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof AssignmentApiError) {
    if (error.status === 401) return "errors:assignments.unauthorized"
    if (error.status === 404) return "errors:assignments.not_found"
  }
  return fallback
}

export default function AssignmentList() {
  const { t, i18n } = useTranslation()
  const selectTab = useSelectConsoleTab()
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([])
  const [report, setReport] = useState<AssignmentReport | null>(null)
  const [dialog, setDialog] = useState<{ action: Action; assignment: AssignmentSummary } | null>(null)
  const [request, load] = useState<Load | null>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ message: string; retry: Load | Mutation; keepFocus?: boolean } | null>(null)
  const mutationInFlight = useRef(false)
  const trigger = useRef<HTMLElement | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  // The row that takes the focus once the list is usable again. "" names no row: the heading.
  const [focusId, setFocusId] = useState<string | null>(null)
  const rowFocus = useDeleteFocus(rowId(focusId ?? ""), "results-heading")
  const alert = useRef<HTMLParagraphElement>(null)
  const pending = !!request || saving
  const current = report?.assignment

  useEffect(() => { back.current?.focus() }, [current?.id])
  useEffect(() => {
    if (focusId === null || pending) return
    setFocusId(null)
    rowFocus.focusList()
  }, [focusId, pending])
  useEffect(() => { if (error && !error.keepFocus) alert.current?.focus() }, [error])

  const replace = (summary: AssignmentSummary) => {
    setAssignments((list) => list.map((item) => item.id === summary.id ? summary : item))
  }

  useEffect(() => {
    if (!request) return
    let cancelled = false
    setError(null)
    const fetchData = async () => {
      try {
        if (request.id) {
          const data = await api.results(request.id)
          if (cancelled) return
          setReport(data)
          replace(data.assignment)
        } else {
          const data = await api.list()
          if (!cancelled) setAssignments(data.assignments)
        }
      } catch (failure) {
        if (!cancelled) setError({ message: errorMessage(failure, "errors:assignments.listFailed"), retry: request })
      } finally {
        if (!cancelled) load(null)
      }
    }
    void fetchData()
    return () => { cancelled = true }
  }, [request])

  const dismiss = () => {
    setDialog(null)
    const target = trigger.current
    setTimeout(() => target?.focus(), 0)
  }

  const updated = (summary: AssignmentSummary) => {
    setError(null)
    replace(summary)
    if (report) load({ id: summary.id })
  }

  const change = async (run: () => Promise<void>, opener: HTMLElement | null, keepFocus?: boolean) => {
    if (pending || mutationInFlight.current) return
    mutationInFlight.current = true
    setSaving(true)
    setError(null)
    try {
      await run()
    } catch (failure) {
      setError({ message: errorMessage(failure, "errors:assignments.saveFailed"), retry: { run, opener, keepFocus }, keepFocus })
    } finally {
      mutationInFlight.current = false
      setSaving(false)
    }
  }

  const retry = (failed: Load | Mutation) => {
    if ("run" in failed) {
      failed.opener?.focus()
      void change(failed.run, failed.opener, failed.keepFocus)
    } else {
      load(failed)
    }
  }

  const confirm = () => {
    if (!dialog) return
    const { action, assignment } = dialog
    const opener = trigger.current
    void change(async () => {
      if (action === "delete") {
        await api.delete(assignment.id)
        const index = assignments.findIndex((item) => item.id === assignment.id)
        setAssignments((list) => list.filter((item) => item.id !== assignment.id))
        const focused = document.activeElement
        // A fast server answers while the dialog is still closing.
        if (focused === opener || focused === document.body || focused?.closest("[role=alertdialog]")) {
          setFocusId((assignments[index + 1] ?? assignments[index - 1])?.id ?? "")
        }
      } else if (action === "close") {
        updated(await api.patch(assignment.id, { closeNow: true }))
      }
    }, opener, action === "delete")
  }

  const name = (item: AssignmentSummary) =>
    t("manager:assignments.quizAndClass", { quiz: item.quizSubject, className: item.className })

  const due = (item: AssignmentSummary) => item.deadline === null
    ? t("manager:assignments.noDeadline")
    : t(item.state === "closed" ? "manager:assignments.deadlineWas" : "manager:assignments.dueBy", {
      date: formatDeadline(item.deadline, i18n.resolvedLanguage ?? i18n.language),
    })

  const badge = (item: AssignmentSummary) => (
    <StatusBadge status={tone[item.state]}>{t(`manager:assignments.${item.state}`)}</StatusBadge>
  )

  const actions = (assignment: AssignmentSummary) => {
    const open = (action: Action) => () => setDialog({ action, assignment })
    return [
      { key: "share", icon: Share2, label: t("manager:assignments.share"), onClick: open("share"), disabled: pending },
      { key: "edit", icon: Pencil, label: t("manager:assignments.edit"), onClick: open("edit"), disabled: pending },
      { key: "close", icon: CircleStop, label: t("manager:assignments.closeNow"), onClick: open("close"), disabled: pending || assignment.state === "closed" },
      { key: "delete", icon: Trash2, label: t("manager:assignments.delete"), onClick: open("delete"), disabled: pending, destructive: true },
    ]
  }

  const refresh = (
    <Button size="sm" variant="secondary" disabled={pending} onClick={() => load({ id: current?.id })}>
      <RefreshCw aria-hidden />{t("manager:assignments.refresh")}
    </Button>
  )

  return (
    <div
      className="flex flex-col gap-4"
      onFocus={(event) => {
        if (event.currentTarget.contains(event.target)) trigger.current = event.target
      }}
    >
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-status-offline-bg p-3">
          <p ref={alert} tabIndex={-1} role="alert" className="text-sm text-status-offline-text">{t(error.message)}</p>
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => retry(error.retry)}>
            {t("manager:assignments.retry")}
          </Button>
        </div>
      )}
      {pending && <p role="status" className="text-sm text-ink-subtle">{t("common:loading")}</p>}
      {report && current ? (
        <>
          <Button ref={back} variant="ghost" size="sm" className="self-start pl-0 focus-visible:-outline-offset-2" disabled={pending} onClick={() => {
            setFocusId(current.id)
            setReport(null)
            setError(null)
          }}>
            <ChevronLeft aria-hidden />{t("manager:assignments.listTitle")}
          </Button>
          <SectionCard icon={<ClipboardList className="size-5" />} title={name(current)} actions={badge(current)}
            description={[
              due(current),
              current.maxAttempts === null ? `${t("manager:assignments.csvAttempts")} · ${t("manager:assignments.unlimited")}`
                : t(current.maxAttempts === 1 ? "manager:assignments.attemptLimitOne" : "manager:assignments.attemptLimit", { count: current.maxAttempts }),
              t(current.showSolutions ? "manager:assignments.solutionsAfterDeadline" : "manager:assignments.neverShowSolutions"),
            ].join(" · ")}
          >
            {current.state === "unavailable" && <p className="text-sm text-ink-muted">{t("manager:assignments.unavailableHint")}</p>}
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("manager:assignments.actions")}>
              {refresh}
              {actions(current).filter(({ key }) => key !== "delete").map(({ key, icon: Icon, label, onClick, disabled }) => (
                <Button key={key} size="sm" variant="secondary" onClick={onClick} disabled={disabled}>
                  <Icon aria-hidden />{label}
                </Button>
              ))}
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => downloadAssignmentCsv(report, t)}>
                <Download aria-hidden />{t("manager:assignments.downloadCsv")}
              </Button>
            </div>
          </SectionCard>
          <AssignmentDetail report={report} pending={pending} onUnlock={(studentId) => void change(async () => {
            await api.unlock(current.id, { studentId })
            setReport({ ...report, students: report.students.map((student) =>
              student.studentId === studentId ? { ...student, lockedUntil: null } : student) })
            toast.success(t("manager:assignments.unlocked"))
          }, trigger.current)} />
        </>
      ) : assignments.length ? (
        <SectionCard icon={<ClipboardList className="size-5" />} title={t("manager:assignments.listTitle")} actions={refresh}>
          <div className={rowDividersClass} ref={listMotion("assignments", assignments.length)}>
            {assignments.map((item) => (
              <ListRow
                key={item.id}
                bodyId={rowId(item.id)}
                title={item.quizSubject}
                meta={
                  <span className="flex flex-col gap-1 wrap-anywhere">
                    <span>{item.className} · {due(item)}</span>
                    <span className="flex flex-wrap items-center gap-2 tabular-nums">
                      {badge(item)}
                      {t("manager:assignments.submittedCount", { count: item.submittedCount, total: item.rosterCount })}
                    </span>
                    {item.state === "unavailable" && <span>{t("manager:assignments.unavailableHint")}</span>}
                  </span>
                }
                onClick={() => load({ id: item.id })}
                disabled={pending}
                overflow={<OverflowMenu actions={actions(item)} />}
              />
            ))}
          </div>
        </SectionCard>
      ) : !pending && !error && (
        <EmptyState
          icon={ClipboardList}
          headline={t("manager:assignments.emptyTitle")}
          hint={t("manager:assignments.emptyHint")}
          action={{ label: t("manager:assignments.goToPlay"), onClick: () => selectTab("play") }}
        />
      )}
      {dialog?.action === "share" && (
        <AssignmentShareDialog assignment={dialog.assignment} open onOpenChange={(open) => { if (!open) dismiss() }} />
      )}
      {dialog?.action === "edit" && (
        <AssignmentEditDialog assignment={dialog.assignment} onClose={dismiss} onSaved={(summary) => {
          dismiss()
          updated(summary)
        }} />
      )}
      {dialog && (dialog.action === "close" || dialog.action === "delete") && (
        <AlertDialog
          open
          onOpenChange={(open) => { if (!open) dismiss() }}
          title={t(dialog.action === "delete" ? "manager:assignments.confirmDeleteTitle" : "manager:assignments.confirmCloseTitle")}
          description={<>
            <strong className="mb-2 block text-ink">{name(dialog.assignment)}</strong>
            {dialog.action === "delete"
              ? t("manager:assignments.confirmDeleteText", { count: dialog.assignment.attemptCount })
              : t("manager:assignments.confirmCloseText")}
          </>}
          confirmLabel={t(dialog.action === "delete" ? "manager:assignments.delete" : "manager:assignments.confirmClose")}
          confirmDisabled={pending}
          onConfirm={confirm}
        />
      )}
    </div>
  )
}
