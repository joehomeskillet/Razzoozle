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
  Plus,
  SearchX,
  SquarePen,
  Trash2,
} from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import {
  listContainerMotion,
  listItemMotion,
} from "@razzoozle/web/features/manager/components/console/listMotion"
import { useTranslation } from "react-i18next"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { EVENTS } from "@razzoozle/common/constants"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"

import type { useQuizzManager } from "./useQuizzManager"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"

// sm is 40rem (640px) and covers the D13 cutoff of 600px. One menu follows
// that query. Two CSS-hidden menus drop the focused instance when zoom
// crosses sm, and the hidden one can stay open.
const NARROW_LIST_QUERY = "(width < 40rem)"

const narrowListMatches = () =>
  typeof globalThis.matchMedia === "function" &&
  globalThis.matchMedia(NARROW_LIST_QUERY).matches

const useNarrowList = () => {
  const [narrow, setNarrow] = useState(narrowListMatches)

  useEffect(() => {
    if (typeof globalThis.matchMedia !== "function") return
    const media = globalThis.matchMedia(NARROW_LIST_QUERY)
    const onChange = () => setNarrow(media.matches)
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])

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
  | "handleExport"
  | "handleArchived"
  | "setPendingDelete"
  | "setPendingDuplicate"
  | "setShowArchived"
> & {
  selected: Set<string>
  toggleSelect: (id: string) => void
  labels: Label[]
}

const QuizzList = ({
  quizz,
  hasMatches,
  activeQuizz,
  archivedQuizz,
  selected,
  showArchived,
  navigate,
  toggleSelect,
  handleExport,
  handleArchived,
  setPendingDelete,
  setPendingDuplicate,
  setShowArchived,
  labels,
}: QuizzListProps) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { klassenEnabled } = useConfig()
  const reducedMotion = useReducedMotion()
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

  // Wide: edit and duplicate stay inline. Below sm, D13 allows at most two
  // visible actions, so duplicate moves into the overflow menu.
  const buildActiveActions = (
    q: QuizzMeta,
  ): {
    visible: ListRowAction[]
    overflowWide: ListRowAction[]
    overflowNarrow: ListRowAction[]
  } => {
    const goEdit = () => {
      void navigate({
        to: "/manager/quizz/$quizzId",
        params: { quizzId: q.id },
      })
    }
    const duplicate: ListRowAction = {
      key: "duplicate",
      icon: Copy,
      label: t("manager:quizz.duplicate", { name: q.subject }),
      onClick: () => setPendingDuplicate({ id: q.id, subject: q.subject }),
    }
    const overflowWide: ListRowAction[] = [
      {
        key: "export",
        icon: Download,
        label: t("manager:quizz.export", { name: q.subject }),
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
        {
          key: "edit",
          icon: SquarePen,
          label: t("manager:quizz.edit", { name: q.subject }),
          onClick: goEdit,
        },
        { ...duplicate, className: "max-sm:hidden" },
      ],
      overflowWide,
      overflowNarrow: [duplicate, ...overflowWide],
    }
  }

  // Wide: edit, export and restore stay inline. Below sm, export and restore
  // join the overflow menu so at most two controls remain (edit + menu).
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
      label: t("manager:quizz.export", { name: q.subject }),
      onClick: () => handleExport(q.id),
    }
    const restore: ListRowAction = {
      key: "restore",
      icon: ArchiveRestore,
      label: t("manager:quizz.unarchive"),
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
          onClick: () => {
            void navigate({
              to: "/manager/quizz/$quizzId",
              params: { quizzId: q.id },
            })
          },
        },
        { ...exportAction, className: "max-sm:hidden" },
        { ...restore, className: "max-sm:hidden" },
      ],
      overflowWide: [deleteAction],
      overflowNarrow: [exportAction, restore, deleteAction],
    }
  }

  const questionCountMeta = (count: number | null | undefined) => (
    <span>{t("manager:catalog.count", { count: count ?? 0 })}</span>
  )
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
      hint={t("manager:quizz.noResultsHint")}
    />
  ) : (
    <motion.div
      className="min-h-0 flex-1 space-y-3 p-0.5"
      {...listContainerMotion(reducedMotion)}
    >
      {activeQuizz.map((q, index) => {
        const assignedLabels = getLabelMap(q)
        const availableLabels = labels.filter(
          (l: Label) => !assignedLabels.some((al: Label) => al.id === l.id),
        )
        const { visible, overflowWide, overflowNarrow } = buildActiveActions(q)

        return (
          <motion.div key={q.id} {...listItemMotion(index, reducedMotion)}>
            <ListRow
              selected={selected.has(q.id)}
              selection={
                <RowSelectionControl
                  checked={selected.has(q.id)}
                  onChange={() => toggleSelect(q.id)}
                  ariaLabel={t("manager:quizz.selectQuiz", { name: q.subject })}
                />
              }
              leading={
                <ListChecks className="size-5 shrink-0 text-[var(--ink-muted)]" />
              }
              title={q.subject}
              meta={questionCountMeta(q.questionCount)}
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
                  <div className="flex flex-wrap items-center gap-1.5">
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
          </motion.div>
        )
      })}

      {archivedQuizz.length > 0 && (
        <div className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-[var(--ink-muted)]">
                {t("manager:quizz.archivedSection")}
              </p>
              {showArchived && (
                <p className="mt-1 text-sm text-[var(--ink-subtle)]">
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

          {showArchived &&
            archivedQuizz.map((q, index) => {
              const { visible, overflowWide, overflowNarrow } =
                buildArchivedActions(q)
              // Meta: question count OR "Archiviert" status (no opacity dimmer)
              const archivedMeta =
                q.questionCount != null ? (
                  questionCountMeta(q.questionCount)
                ) : (
                  <span>{t("manager:quizz.archived")}</span>
                )

              return (
                <motion.div
                  key={q.id}
                  {...listItemMotion(index, reducedMotion)}
                >
                  <ListRow
                    selection={
                      <span aria-hidden className="block size-11 shrink-0" />
                    }
                    leading={
                      <ListChecks className="size-5 shrink-0 text-[var(--ink-muted)]" />
                    }
                    title={q.subject}
                    meta={archivedMeta}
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
                </motion.div>
              )
            })}
        </div>
      )}
    </motion.div>
  )
}

export default QuizzList
