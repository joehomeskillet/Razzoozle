import * as Select from "@radix-ui/react-select"
import Button from "@razzoozle/web/components/Button"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import type { Label } from "@razzoozle/web/components/labels/LabelChip"
import { assignTriggerClass } from "@razzoozle/web/components/manager/Badge"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import type { QuizzMeta } from "@razzoozle/common/types/game"
import {
  EmptyState,
  ListRow,
} from "@razzoozle/web/features/manager/components/console"
import {
  Archive,
  ArchiveRestore,
  Copy,
  Download,
  ListChecks,
  Play,
  Plus,
  SearchX,
  SquarePen,
  Trash2,
} from "lucide-react"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { useTranslation } from "react-i18next"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { EVENTS } from "@razzoozle/common/constants"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { listDrafts } from "@razzoozle/web/features/quizz/drafts"
import { formatDay, formatMoment } from "@razzoozle/web/utils/formatWhen"

import { rowListClass } from "../../console/rowStyles"
import { formatDraftDate, useDraftRevision } from "./QuizzDrafts"
import type { useQuizzManager } from "./useQuizzManager"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"

// sm is 40rem (640px) and covers the D13 cutoff of 600px. One menu follows
// that query. Two CSS-hidden menus drop the focused instance when zoom
// crosses sm, and the hidden one can stay open.
// Not "(width < 40rem)": the build rewrites that in CSS only, and Chrome 100
// and iOS 16.0 read it as "never" here.
const NARROW_LIST_QUERY = "not all and (min-width: 40rem)"

const narrowListMatches = () =>
  typeof globalThis.matchMedia === "function" &&
  globalThis.matchMedia(NARROW_LIST_QUERY).matches

// CSS `max-sm:hidden` drops the focused inline action as the viewport crosses
// sm, often before this listener runs. Remember that control and move focus
// to the menu button, which stays in the row. Duck-typed so a non-browser
// test host can exercise the same path.
const asRowElement = (value: EventTarget | null): HTMLElement | null => {
  if (!value || typeof value !== "object") return null
  if (typeof document !== "undefined") {
    if (value === document.body || value === document.documentElement) return null
  }
  const node = value as HTMLElement
  if (typeof node.className !== "string" || typeof node.focus !== "function") {
    return null
  }
  return node
}

const hiddenRowAction = (value: EventTarget | null): HTMLElement | null => {
  const node = asRowElement(value)
  return node?.className.includes("max-sm:hidden") ? node : null
}

const isCssHidden = (node: HTMLElement) => {
  const view = node.ownerDocument?.defaultView
  if (!view || typeof view.getComputedStyle !== "function") return false
  return view.getComputedStyle(node).display === "none"
}

const moveFocusToRowMenu = (action: HTMLElement) => {
  const menu = action.parentElement?.querySelector<HTMLButtonElement>(
    "button[aria-haspopup='menu']",
  )
  if (!menu || menu === action) return
  menu.focus()
}

const useNarrowList = () => {
  const [narrow, setNarrow] = useState(narrowListMatches)
  const lastHiddenAction = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (typeof document === "undefined") return
    const onFocusIn = (event: Event) => {
      const hidden = hiddenRowAction(event.target)
      if (hidden) {
        lastHiddenAction.current = hidden
        return
      }
      // A real tab away from a still-visible action forgets it. The viewport
      // hide fires focusin on whatever remains; that action is already
      // display:none, so the memory has to survive until the menu is committed.
      if (asRowElement(event.target)) {
        const previous = lastHiddenAction.current
        if (previous && isCssHidden(previous)) return
        lastHiddenAction.current = null
      }
    }
    document.addEventListener("focusin", onFocusIn)

    if (typeof globalThis.matchMedia !== "function") {
      return () => document.removeEventListener("focusin", onFocusIn)
    }
    const media = globalThis.matchMedia(NARROW_LIST_QUERY)
    const onChange = () => {
      if (media.matches) {
        const action =
          hiddenRowAction(document.activeElement) ??
          hiddenRowAction(lastHiddenAction.current)
        // Remember only. The menu button remounts with the narrow state, so
        // focusing it here lands on the instance that is about to unmount.
        if (action) lastHiddenAction.current = action
      }
      setNarrow(media.matches)
    }
    media.addEventListener("change", onChange)
    return () => {
      document.removeEventListener("focusin", onFocusIn)
      media.removeEventListener("change", onChange)
    }
  }, [])

  // After the narrow menu is committed. A dev StrictMode remount drops focus
  // that was set on the previous button; this runs again and puts it back.
  useLayoutEffect(() => {
    if (!narrow) return
    const action = hiddenRowAction(lastHiddenAction.current)
    if (!action) return
    moveFocusToRowMenu(action)
  }, [narrow])

  return narrow
}

const FocusRestore = ({
  compact,
  children,
}: {
  compact: boolean
  children: ReactNode
}) => {
  const wrapRef = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(false)
  const previous = useRef(compact)

  if (previous.current !== compact) {
    const active = globalThis.document?.activeElement
    if (active && wrapRef.current?.contains(active)) {
      restoreFocus.current = true
    }
    previous.current = compact
  }

  useEffect(() => {
    if (!restoreFocus.current) return
    restoreFocus.current = false
    wrapRef.current?.querySelector<HTMLButtonElement>("button")?.focus()
  }, [compact])

  return (
    <div ref={wrapRef} className="shrink-0">
      {children}
    </div>
  )
}

type QuizzListProps = Pick<
  ReturnType<typeof useQuizzManager>,
  | "quizz"
  | "hasMatches"
  | "activeQuizz"
  | "archivedQuizz"
  | "showArchived"
  | "navigate"
  | "busy"
  | "handleExport"
  | "handleArchived"
  | "setPendingDelete"
  | "setPendingDuplicate"
  | "setShowArchived"
> & {
  archiveRef: Ref<HTMLElement>
  selected: Set<string>
  toggleSelect: (id: string) => void
  labels: Label[]
}

const QuizzList = ({
  quizz,
  hasMatches,
  activeQuizz,
  archivedQuizz,
  archiveRef,
  selected,
  showArchived,
  navigate,
  toggleSelect,
  busy,
  handleExport,
  handleArchived,
  setPendingDelete,
  setPendingDuplicate,
  setShowArchived,
  labels,
}: QuizzListProps) => {
  const { t, i18n } = useTranslation()
  const { socket } = useSocket()
  const { klassenEnabled } = useConfig()
  const username = useManagerStore((state) => state.username ?? null)
  useDraftRevision()
  const draftsByQuiz = new Map(
    listDrafts(username).flatMap((item) => (item.quizzId ? [[item.quizzId, item.draft]] : [])),
  )
  const narrow = useNarrowList()
  const [assigningLabelTo, setAssigningLabelTo] = useState<string | null>(null)

  const handleLabelAssign = (quizzId: string, labelIds: number[]) => {
    socket.emit(EVENTS.LABEL.ASSIGN, {
      entityType: "quizz",
      entityId: quizzId,
      labelIds,
    })
    setAssigningLabelTo(null)
  }

  const getLabelMap = (q: QuizzMeta) => {
    const assigned = new Map(labels.map((l: Label) => [l.id, l]))
    return (q.labelIds ?? [])
      .map((id: number) => assigned.get(id))
      .filter((l: Label | undefined) => l) as Label[]
  }

  const openEditor = (quizzId: string) => {
    void navigate({ to: "/manager/quizz/$quizzId", params: { quizzId } })
  }

  // The title opens the editor at every width. Keep the edit icon on wide rows.
  const buildActiveActions = (
    q: QuizzMeta,
  ): {
    visible: ListRowAction[]
    overflowWide: ListRowAction[]
    overflowNarrow: ListRowAction[]
  } => {
    const play: ListRowAction = {
      key: "play",
      icon: Play,
      label: t("manager:quizList.play"),
      onClick: () => void navigate({
        to: "/manager/config/$tab",
        params: { tab: "play" },
        search: { again: q.id },
      }),
    }
    // Short visible menu text. The full name stays on `title`, which the menu
    // and the icon button use as the accessible name. A title without spaces
    // would otherwise widen the right-anchored menu past a 390px viewport.
    const duplicate: ListRowAction = {
      key: "duplicate",
      icon: Copy,
      label: t("manager:quizz.duplicateAction"),
      title: t("manager:quizz.duplicate", { name: q.subject }),
      onClick: () => setPendingDuplicate({ id: q.id, subject: q.subject }),
    }
    const overflowWide: ListRowAction[] = [
      {
        key: "export",
        icon: Download,
        label: t("manager:quizz.exportMenu"),
        title: t("manager:quizz.export", { name: q.subject }),
        disabled: busy,
        onClick: () => handleExport(q.id),
      },
      {
        key: "archive",
        icon: Archive,
        label: t("manager:quizz.archive"),
        onClick: () => handleArchived(q.id, true),
      },
      {
        key: "delete",
        icon: Trash2,
        label: t("manager:quizz.delete"),
        destructive: true,
        onClick: () => setPendingDelete({ id: q.id, subject: q.subject }),
      },
    ]
    return {
      visible: [
        { ...play, showLabel: true, className: "max-sm:hidden" },
        {
          key: "edit",
          icon: SquarePen,
          label: t("manager:quizz.edit", { name: q.subject }),
          onClick: () => openEditor(q.id),
          className: "max-sm:hidden",
        },
        { ...duplicate, className: "max-sm:hidden" },
      ],
      overflowWide,
      overflowNarrow: [play, duplicate, ...overflowWide],
    }
  }

  // Wide: edit, export and restore stay inline. Below sm, export and restore
  // join the overflow menu so only the row body and menu stay visible.
  const buildArchivedActions = (
    q: QuizzMeta,
  ): {
    visible: ListRowAction[]
    overflowWide: ListRowAction[]
    overflowNarrow: ListRowAction[]
  } => {
    const exportAction: ListRowAction = {
      key: "export",
      icon: Download,
      label: t("manager:quizz.exportMenu"),
      title: t("manager:quizz.export", { name: q.subject }),
      disabled: busy,
      onClick: () => handleExport(q.id),
    }
    const restore: ListRowAction = {
      key: "restore",
      icon: ArchiveRestore,
      label: t("manager:quizz.unarchive"),
      disabled: busy,
      onClick: () => handleArchived(q.id, false),
    }
    const deleteAction: ListRowAction = {
      key: "delete",
      icon: Trash2,
      label: t("manager:quizz.delete"),
      destructive: true,
      onClick: () => setPendingDelete({ id: q.id, subject: q.subject }),
    }
    return {
      visible: [
        {
          key: "edit",
          icon: SquarePen,
          label: t("manager:quizz.edit", { name: q.subject }),
          onClick: () => openEditor(q.id),
          className: "max-sm:hidden",
        },
        { ...exportAction, className: "max-sm:hidden" },
        { ...restore, className: "max-sm:hidden" },
      ],
      overflowWide: [deleteAction],
      overflowNarrow: [exportAction, restore, deleteAction],
    }
  }

  const quizMeta = ({ id, questionCount, updatedAt, archived }: QuizzMeta) => {
    const locale = i18n?.language || "de"
    const day = updatedAt && formatDay(updatedAt, locale)
    const serverSavedAt = updatedAt ? Date.parse(updatedAt) : Number.NaN
    const draft = draftsByQuiz.get(id)
    const newerDraft = draft && (!Number.isFinite(serverSavedAt) || draft.savedAt > serverSavedAt)
      ? draft
      : undefined
    const draftDate = newerDraft ? formatDraftDate(newerDraft.savedAt, locale) : ""
    // Meta: question count OR "Archiviert" status (no opacity dimmer)
    const count = archived && questionCount == null
      ? t("manager:quizz.archived")
      : t("manager:catalog.count", { count: questionCount ?? 0 })
    return (
      <span>
        {count}
        {day && (
          <span title={formatMoment(updatedAt, locale)}>
            {" · "}{t("manager:quizList.edited", { day })}
          </span>
        )}
        {newerDraft && draftDate && (
          <span title={formatMoment(newerDraft.savedAt, locale)}>
            {" · "}{t("quizz:draft.newer", { date: draftDate })}
          </span>
        )}
      </span>
    )
  }
  return quizz.length === 0 ? (
    <div className="flex min-h-0 flex-1 flex-col justify-center">
      <EmptyState
        icon={ListChecks}
        headline={t("manager:quizz.none")}
        hint={t("manager:quizz.pleaseCreate")}
        action={{
          label: t("manager:quizz.create"),
          onClick: () => {
            void navigate({ to: "/manager/quizz" })
          },
        }}
      />
    </div>
  ) : !hasMatches ? (
    <EmptyState
      icon={SearchX}
      headline={t("manager:quizz.noResults")}
    />
  ) : (
    <div className="min-h-0 flex-1">
      {activeQuizz.length > 0 && (
        <div className={rowListClass} ref={listMotion("quiz", activeQuizz.length)}>
          {activeQuizz.map((q) => {
            const assignedLabels = getLabelMap(q)
            const availableLabels = labels.filter(
              (l: Label) => !assignedLabels.some((al: Label) => al.id === l.id),
            )
            const { visible, overflowWide, overflowNarrow } = buildActiveActions(q)

            return (
              <div key={q.id}>
                <ListRow
                  selected={selected.has(q.id)}
                  selection={
                    <RowSelectionControl
                      checked={selected.has(q.id)}
                      onChange={() => toggleSelect(q.id)}
                      ariaLabel={t("manager:quizz.selectQuiz", { name: q.subject })}
                    />
                  }
                  title={q.subject}
                  bodyLabel={q.subject}
                  onClick={() => openEditor(q.id)}
                  meta={quizMeta(q)}
                  actions={visible}
                  overflow={
                    <FocusRestore compact={narrow}>
                      <OverflowMenu
                        key={narrow ? "narrow" : "wide"}
                        actions={narrow ? overflowNarrow : overflowWide}
                      />
                    </FocusRestore>
                  }
                  footer={
                    klassenEnabled &&
                    (assignedLabels.length > 0 || availableLabels.length > 0) ? (
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-6">
                        {assignedLabels.map((label: Label) => (
                          <LabelChip
                            key={label.id}
                            label={label}
                            onRemove={() => {
                              const newLabelIds = (q.labelIds ?? []).filter(
                                (id: number) => id !== label.id,
                              )
                              handleLabelAssign(q.id, newLabelIds)
                            }}
                          />
                        ))}

                        {availableLabels.length > 0 && (
                          <Select.Root
                            value={assigningLabelTo === q.id ? "" : ""}
                            onValueChange={(val: string) => {
                              const newLabelIds = [
                                ...(q.labelIds ?? []),
                                Number(val),
                              ]
                              handleLabelAssign(q.id, newLabelIds)
                            }}
                          >
                            <Select.Trigger
                              aria-label={t("manager:labels.assignLabel")}
                              onPointerDown={(e) => e.stopPropagation()}
                              className={assignTriggerClass}
                            >
                              <Plus className="size-3" />
                              <Select.Value
                                placeholder={t("manager:labels.assignTitle")}
                              />
                            </Select.Trigger>
                            <Select.Portal>
                              <Select.Content
                                position="popper"
                                sideOffset={4}
                                onCloseAutoFocus={(e) => e.preventDefault()}
                                className={`z-50 min-w-32 overflow-hidden ${popoverContentClass}`}
                              >
                                <Select.Viewport className="p-1">
                                  {availableLabels.map((label: Label) => (
                                    <Select.Item
                                      key={label.id}
                                      value={String(label.id)}
                                      className={popoverItemClass}
                                    >
                                      <Select.ItemText>
                                        {label.name}
                                      </Select.ItemText>
                                    </Select.Item>
                                  ))}
                                </Select.Viewport>
                              </Select.Content>
                            </Select.Portal>
                          </Select.Root>
                        )}
                      </div>
                    ) : undefined
                  }
                />
              </div>
            )
          })}
        </div>
      )}

      {archivedQuizz.length > 0 && (
        <section ref={archiveRef} tabIndex={-1} aria-label={t("manager:quizz.archivedSection")} className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-ink-muted">
                {t("manager:quizz.archivedSection")}
              </p>
              {showArchived && (
                <p className="mt-1 text-sm text-ink-subtle">
                  {t("manager:quizz.archivedHint")}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowArchived((current) => !current)}
              aria-expanded={showArchived}
            >
              {showArchived
                ? t("manager:quizz.hideArchived")
                : t("manager:quizz.showArchived")}
            </Button>
          </div>

          {showArchived && (
            <div className={rowListClass}>
              {archivedQuizz.map((q) => {
                const { visible, overflowWide, overflowNarrow } =
                  buildArchivedActions(q)

                return (
                  <div key={q.id}>
                    <ListRow
                      selection={
                        <span aria-hidden className="block size-11 shrink-0" />
                      }
                      title={q.subject}
                      bodyLabel={q.subject}
                      onClick={() => openEditor(q.id)}
                      meta={quizMeta(q)}
                      actions={visible}
                      overflow={
                  <FocusRestore compact={narrow}>
                    <OverflowMenu
                      key={narrow ? "narrow" : "wide"}
                      actions={narrow ? overflowNarrow : overflowWide}
                    />
                  </FocusRestore>
                }
                    />
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default QuizzList
