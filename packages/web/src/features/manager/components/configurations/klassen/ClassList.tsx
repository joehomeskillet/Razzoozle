import { rowListClass } from "../../console/rowStyles"
import * as Select from "@radix-ui/react-select"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import { assignTriggerClass } from "@razzoozle/web/components/manager/Badge"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import ListRow from "@razzoozle/web/features/manager/components/console/ListRow"
import {
  EmptyState,
} from "@razzoozle/web/features/manager/components/console"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import Badge from "@razzoozle/web/components/manager/Badge"
import {
  ChevronDown,
  ChevronRight,
  GraduationCap,
  Plus,
  Power,
  SearchX,
  SquarePen,
  Trash2,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { useEffect, useState } from "react"
import { useLabelLock } from "../labels/useLabelLock"
import { useLabelManager } from "../labels/useLabelManager"
import Button from "@razzoozle/web/components/Button"

import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import type { FocusTriggerEvent } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import type { Student } from "./useClassManager"

// design.md D13 is "<600px", while Tailwind `sm` starts at 640px.
// Tailwind v4 compiles max-[600px] to "width < 600px".
const HIDE_BELOW_600 = "max-[600px]:hidden"
const HIDE_FROM_600 = "min-[600px]:hidden"

interface Class {
  id: number
  name: string
  createdAt: string
  studentCount?: number
  students?: Student[]
  studentsError?: boolean
  ownerName?: string
  labelIds?: number[]
  active?: boolean
}

interface ClassListProps {
  classes: Class[]
  selectedIds?: Set<number>
  onToggleSelect?: (id: number) => void
  onToggleSingleAction?: (id: number, action: 'activate' | 'deactivate') => void
  onResetFilters?: () => void
  onEditClass: (classObj: { id: number; name: string }) => void
  onDeleteClass: (classObj: { id: number; name: string }, event?: FocusTriggerEvent) => void
  onAddStudent: (classId: number) => void
  onEditStudent: (student: Student) => void
  onDeleteStudent: (
    student: { id: number; displayName: string; classId: number },
    event?: FocusTriggerEvent,
  ) => void
  onFetchStudents?: (classId: number) => void
  onAssignLabels?: (classId: number, labelIds: number[]) => void
}

const ClassList = ({
  classes,
  selectedIds,
  onToggleSelect,
  onToggleSingleAction,
  onResetFilters,
  onEditClass,
  onDeleteClass,
  onAddStudent,
  onEditStudent,
  onDeleteStudent,
  onFetchStudents,
  onAssignLabels,
}: ClassListProps) => {
  const { t } = useTranslation()
  const { labels } = useLabelManager()
  const labelLock = useLabelLock("class", classes)
  const assignLabels = (classId: number, labelIds: number[]) => {
    if (labelLock.start(classId)) onAssignLabels?.(classId, labelIds)
  }
  const [expandedClassId, setExpandedClassId] = useState<number | null>(null)
  const [pendingLabelPickerId, setPendingLabelPickerId] = useState<number | null>(null)
  const rosterToLoad = classes.find((c) => c.id === expandedClassId && c.students === undefined)?.id
  useEffect(() => {
    if (rosterToLoad !== undefined) onFetchStudents?.(rosterToLoad)
  }, [rosterToLoad, onFetchStudents])

  if (classes.length === 0) {
    return (
      <div className="flex flex-1 flex-col justify-center">
        <EmptyState
          icon={onResetFilters ? SearchX : GraduationCap}
          headline={t(onResetFilters ? "manager:classes.noResults" : "manager:classes.none")}
          hint={onResetFilters ? undefined : t("manager:classes.pleaseCreate")}
          // Creating lives in the footer only (design.md AF-09).
          action={onResetFilters
            ? { label: t("manager:classes.resetFilters"), onClick: onResetFilters }
            : undefined}
        />
      </div>
    )
  }

  return (
    <div className={`flex flex-1 flex-col ${rowListClass}`}>
      {classes.map((classObj) => {
        const classLabels = (classObj.labelIds ?? [])
          .map((id) => labels.find((l) => l.id === id))
          .filter((l) => l !== undefined)
        const availableLabels = labels.filter(
          (l) => !(classObj.labelIds ?? []).includes(l.id),
        )

        const handleToggleExpand = () => {
          setExpandedClassId(expandedClassId === classObj.id ? null : classObj.id)
        }

        const expandAction: ListRowAction = {
          key: `expand-${classObj.id}`,
          icon:
            expandedClassId === classObj.id ? ChevronDown : ChevronRight,
          label:
            expandedClassId === classObj.id
              ? t("common:collapse")
              : t("common:expand"),
          onClick: handleToggleExpand,
          "aria-expanded": expandedClassId === classObj.id,
        }
        const overflowActions: ListRowAction[] = [
          {
            key: `toggle-${classObj.id}`,
            icon: Power,
            label: classObj.active !== false ? t("manager:classes.deactivate") : t("manager:classes.activate"),
            onClick: () => {
              onToggleSingleAction?.(classObj.id, classObj.active !== false ? 'deactivate' : 'activate')
            },
          },
          {
            key: `edit-${classObj.id}`,
            icon: SquarePen,
            label: t("manager:classes.editClass"),
            onClick: () =>
              onEditClass({ id: classObj.id, name: classObj.name }),
          },
          {
            key: `delete-${classObj.id}`,
            icon: Trash2,
            label: t("manager:classes.deleteClass"),
            onClick: (event) =>
              onDeleteClass({ id: classObj.id, name: classObj.name }, event),
            destructive: true,
          },
        ]
        const actions: ListRowAction[] = [
          expandAction,
          ...overflowActions.map((action) => ({
            ...action,
            className: HIDE_BELOW_600,
          })),
        ]

        const studentCount = classObj.students?.length ?? classObj.studentCount ?? 0

        const footer =
          classLabels.length > 0 || labels.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-6">
              {classLabels.map((label) => (
                <LabelChip
                  key={label.id}
                  label={label}
                  busy={labelLock.busy}
                  onRemove={() => {
                    const updated = (classObj.labelIds ?? []).filter(
                      (id) => id !== label.id,
                    )
                    assignLabels(classObj.id, updated)
                  }}
                />
              ))}

              {labels.length > 0 && (
                <Select.Root
                  value={pendingLabelPickerId === classObj.id ? "pending" : ""}
                  disabled={labelLock.busy}
                  onValueChange={(val) => {
                    const labelId = Number(val)
                    const updated = [...(classObj.labelIds ?? []), labelId]
                    assignLabels(classObj.id, updated)
                    setPendingLabelPickerId(null)
                  }}
                >
                  <Select.Trigger
                    aria-label={t("manager:labels.assignTitle")}
                    className={assignTriggerClass}
                    onClick={() => setPendingLabelPickerId(classObj.id)}
                    onPointerDown={(e) => e.stopPropagation()}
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
                      className={`z-50 min-w-40 overflow-hidden ${popoverContentClass}`}
                      onCloseAutoFocus={(e) => e.preventDefault()}
                    >
                      <Select.Viewport className="p-1">
                        {availableLabels.length > 0 ? (
                          availableLabels.map((label) => (
                            <Select.Item
                              key={label.id}
                              value={String(label.id)}
                              className={popoverItemClass}
                            >
                              <Select.ItemText>{label.name}</Select.ItemText>
                            </Select.Item>
                          ))
                        ) : (
                          <div className="px-3 py-1.5 text-sm text-ink-subtle">
                            {t("manager:labels.noLabels")}
                          </div>
                        )}
                      </Select.Viewport>
                    </Select.Content>
                  </Select.Portal>
                </Select.Root>
              )}
            </div>
          ) : undefined

        const isSelected = selectedIds?.has(classObj.id) ?? false

        return (
          <ListRow
            key={classObj.id}
            className="min-w-0"
            selected={isSelected}
            selection={
              onToggleSelect
                ? (
                    <RowSelectionControl
                      checked={isSelected}
                      onChange={() => onToggleSelect(classObj.id)}
                      ariaLabel={t("manager:classes.selectRow", { name: classObj.name })}
                      data-testid={`class-select-${classObj.id}`}
                    />
                  )
                : undefined
            }
            title={classObj.name}
            meta={
              <div className="flex items-center gap-2">
                <span>{t("manager:classes.studentCount", { count: studentCount })}</span>
                {classObj.active === false && (
                  <Badge tone="warning">{t("manager:classes.statusInactive")}</Badge>
                )}
              </div>
            }
            footer={footer}
            actions={actions}
            overflow={
              <span className={HIDE_FROM_600}>
                <OverflowMenu actions={overflowActions} />
              </span>
            }
            expanded={expandedClassId === classObj.id}
            details={
              expandedClassId === classObj.id ? (
                <div className="space-y-2">
                  {classObj.studentsError ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-status-offline-bg p-3">
                      <p role="alert" className="text-sm text-status-offline-text">
                        {t("errors:class.studentsFailed")}
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => onFetchStudents?.(classObj.id)}
                      >
                        {t("common:offlinePage.retry")}
                      </Button>
                    </div>
                  ) : classObj.students === undefined ? (
                    <p role="status" className="text-sm text-ink-subtle">
                      {t("common:loading")}
                    </p>
                  ) : classObj.students.length > 0 ? (
                    <div className={rowListClass}>
                      {classObj.students.map((student) => (
                        <ListRow
                          key={student.id}
                          title={student.displayName}
                          meta={student.active === false && (
                            <Badge tone="warning">{t("manager:schueler.statusInactive")}</Badge>
                          )}
                          actions={[
                            {
                              key: "edit",
                              icon: SquarePen,
                              label: t("manager:classes.editStudent"),
                              onClick: () => onEditStudent(student),
                            },
                            {
                              key: "delete",
                              icon: Trash2,
                              label: t("manager:classes.deleteStudent"),
                              destructive: true,
                              onClick: (event) =>
                                onDeleteStudent({
                                  id: student.id,
                                  displayName: student.displayName,
                                  classId: classObj.id,
                                }, event),
                            },
                          ]}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg bg-surface-2 px-3 py-2 text-center">
                      <p className="text-xs text-ink-subtle">
                        {t("manager:classes.noStudents")}
                      </p>
                    </div>
                  )}

                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={() => onAddStudent(classObj.id)}
                    className="w-full"
                  >
                    <Plus aria-hidden />
                    {t("manager:classes.addStudent")}
                  </Button>
                </div>
              ) : undefined
            }
          />
        )
      })}
    </div>
  )
}

export default ClassList
