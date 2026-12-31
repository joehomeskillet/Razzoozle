import * as Select from "@radix-ui/react-select"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import type { Label } from "@razzoozle/web/components/labels/LabelChip"
import { assignTriggerClass } from "@razzoozle/web/components/manager/Badge"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import type { QuizzMeta } from "@razzoozle/common/types/game"
import { CoverImage, WorkspaceList, WorkspaceRow } from "../../console/workspace"
import { quizCoverUrl } from "@razzoozle/web/features/characters/art/cover"
import {
  Archive,
  ArchiveRestore,
  Copy,
  Download,
  Plus,
  SquarePen,
  Trash2,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { EVENTS } from "@razzoozle/common/constants"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { listDrafts } from "@razzoozle/web/features/quizz/drafts"
import { formatDay, formatMoment } from "@razzoozle/web/utils/formatWhen"

import { useLabelLock } from "../labels/useLabelLock"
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
}

type QuizzListProps = Pick<ReturnType<typeof useQuizzManager>,
  "busy" | "handleExport" | "handleArchived" | "setPendingDelete" | "setPendingDuplicate"
> & {
  quizzes: QuizzMeta[]
  selected: string | null
  bulk?: Set<string>
  onSelect: (id: string) => void
  onEdit: (id: string) => void
  capture: ListRowAction["onClick"]
  labels: Label[]
}

const QuizzList = ({
  quizzes, selected, bulk, onSelect, onEdit, capture, busy, handleExport, handleArchived,
  setPendingDelete, setPendingDuplicate, labels,
}: QuizzListProps) => {
  const { t, i18n } = useTranslation()
  const { socket } = useSocket()
  const { klassenEnabled } = useConfig()
  const username = useManagerStore((state) => state.username ?? null)
  useDraftRevision()
  const draftsByQuiz = new Map(
    listDrafts(username).flatMap((item) => (item.quizzId ? [[item.quizzId, item.draft]] : [])),
  )
  useNarrowList()

  const labelLock = useLabelLock("quizz", quizzes)
  const handleLabelAssign = (quizzId: string, labelIds: number[]) => {
    if (!labelLock.start(quizzId)) return
    socket.emit(EVENTS.LABEL.ASSIGN, {
      entityType: "quizz",
      entityId: quizzId,
      labelIds,
    })
  }

  const getLabelMap = (q: QuizzMeta) => {
    const assigned = new Map(labels.map((l: Label) => [l.id, l]))
    return (q.labelIds ?? [])
      .map((id: number) => assigned.get(id))
      .filter((l: Label | undefined) => l) as Label[]
  }

  const actions = (q: QuizzMeta): ListRowAction[] => {
    const edit = {
      key: "edit",
      icon: SquarePen,
      label: t("manager:quizList.edit"),
      title: t("manager:quizz.edit", { name: q.subject }),
      onClick: () => onEdit(q.id),
    }
    const exportQuiz = {
      key: "export",
      icon: Download,
      label: t("manager:quizz.exportMenu"),
      title: t("manager:quizz.export", { name: q.subject }),
      disabled: busy,
      onClick: () => handleExport(q.id),
    }
    const remove: ListRowAction = {
      key: "delete",
      icon: Trash2,
      label: t("manager:quizz.delete"),
      destructive: true,
      disabled: busy,
      onClick: event => {
        capture(event)
        setPendingDelete({ id: q.id, subject: q.subject })
      },
    }
    if (q.archived) return [{
      key: "restore",
      icon: ArchiveRestore,
      label: t("manager:quizz.unarchive"),
      title: `${t("manager:quizz.unarchive")} · ${q.subject}`,
      disabled: busy,
      onClick: () => handleArchived(q.id, false),
    }, edit, exportQuiz, remove]
    return [edit, {
      key: "duplicate",
      icon: Copy,
      label: t("manager:quizz.duplicateAction"),
      title: t("manager:quizz.duplicate", { name: q.subject }),
      disabled: busy,
      onClick: event => {
        capture(event)
        setPendingDuplicate({ id: q.id, subject: q.subject })
      },
    }, exportQuiz, {
      key: "archive",
      icon: Archive,
      label: t("manager:quizz.archive"),
      disabled: busy,
      onClick: () => handleArchived(q.id, true),
    }, remove]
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
      : t("manager:selectQuizz.meta.questions", { count: questionCount ?? 0 })
    return (
      <span>
        {count}
        {day && (
          <span title={formatMoment(updatedAt, locale)}>
            {" · "}<span className="hidden min-[641px]:inline">{t("manager:quizList.edited")}{" "}</span>{day}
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
  return (
    <WorkspaceList label={t("manager:quizList.title")}>
      {quizzes.map((q) => {
        const assignedLabels = getLabelMap(q)
        const availableLabels = labels.filter(l => !assignedLabels.some(al => al.id === l.id))
        return (
          <WorkspaceRow
            key={q.id}
            testId={`quizz-row-${q.id}`}
            title={q.subject}
            meta={quizMeta(q)}
            cover={<CoverImage src={quizCoverUrl(q.id, q.cover)} motif="classic" />}
            selected={bulk ? bulk.has(q.id) : selected === q.id}
            multiple={!!bulk}
            onSelect={() => q.archived ? onEdit(q.id) : onSelect(q.id)}
            shortcut
            actions={bulk ? undefined : actions(q)}
            footer={
              !bulk && !q.archived && klassenEnabled &&
              (assignedLabels.length > 0 || availableLabels.length > 0) ? (
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-6">
                {assignedLabels.map((label: Label) => (
                  <LabelChip
                    key={label.id}
                    label={label}
                    busy={labelLock.busy}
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
                    value=""
                    disabled={labelLock.busy}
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
        )
      })}
    </WorkspaceList>
  )
}

export default QuizzList
