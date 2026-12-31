import { dialogActions } from "../../console/formStyles"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import { SearchField } from "@razzoozle/web/features/manager/components/console"
import { type FocusTriggerEvent, useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { GraduationCap, Power, PowerOff, Trash2, Users } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import CreateStudentDialog from "./CreateStudentDialog"
import CreateStudentsDialog from "./CreateStudentsDialog"
import PinDialog from "./PinDialog"
import PrintCredentialsDialog from "./PrintCredentialsDialog"
import PrintCredentialsTrigger from "./PrintCredentialsTrigger"
import StudentList from "./StudentList"
import {
  getComposedStudentName,
  useSchuelerManager,
} from "./useSchuelerManager"

/** Per-class membership of the current selection (SDD §9.3). */
type ClassMembership = "all" | "partial" | "none"

const ConfigSchueler = () => {
  const bulkSettleRef = useRef<() => void>(() => {})
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [isCreateManyOpen, setIsCreateManyOpen] = useState(false)
  const [printBatch, setPrintBatch] = useState<{
    classId: number
    studentIds: Set<number>
  } | null>(null)
  const {
    allStudents,
    filteredStudents,
    hasStudents,
    loadState,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    classes,
    classesByRecency,
    pinView,
    clearPinView,
    pendingDeleteStudent,
    setPendingDeleteStudent,
    pendingRemoveFromClass,
    setPendingRemoveFromClass,
    pendingRegenPin,
    setPendingRegenPin,
    createPending,
    firstNameInvalid,
    clearFirstNameError,
    dismissCreateForm,
    handleCreateStudent,
    handleCreateStudents,
    handleShowPin,
    handleRegenPin,
    handleDeleteStudent,
    handleRemoveFromClass,
    handleAddToClass,
    handleSetStudentActive,
    bulkOperationLoading,
    bulkActionsDisabled,
    handleBulkSetStudentActive,
    handleBulkDeleteStudents,
    handleBulkAssignStudents,
    handleBulkRemoveStudents,
    isConnected,
  } = useSchuelerManager({
    onBulkSettled: () => bulkSettleRef.current(),
    onCreateSucceeded: () => setIsCreateDialogOpen(false),
  })

  const { t } = useTranslation()

  const studentIds = useMemo(
    () => filteredStudents.map((s) => s.id),
    [filteredStudents],
  )
  const allStudentIds = useMemo(() => allStudents.map((s) => s.id), [allStudents])
  const selection = useEntitySelection(studentIds, allStudentIds)
  const deleteFocus = useDeleteFocus("schueler-select-all", "schueler-heading")

  // Bulk operation state (SDD §3.2 / §9.3).
  const [pendingBulkAction, setPendingBulkAction] = useState<
    "activate" | "deactivate" | "delete" | null
  >(null)
  // WP-F2d: class assignment dialog (active classes only, tri-state membership).
  const [showAssignDialog, setShowAssignDialog] = useState(false)
  // User checkbox overrides: true/false after toggle; seeded from membership on open.
  const [classChecks, setClassChecks] = useState<Record<number, boolean>>({})
  // Indeterminate only for partial membership until the user toggles that class.
  const [classIndeterminate, setClassIndeterminate] = useState<
    Record<number, boolean>
  >({})

  // Pattern E5: acknowledged bulk op → clear selection and close dialogs.
  bulkSettleRef.current = () => {
    selection.clear()
    setPendingBulkAction(null)
    setShowAssignDialog(false)
  }

  const selectedStudents = useMemo(
    () => allStudents.filter((s) => selection.selected.has(s.id)),
    [allStudents, selection.selected],
  )

  // SDD §9.3: bulk class dialog shows only active classes.
  const filteredActiveClasses = useMemo(
    () => classes.filter((c) => c.active !== false),
    [classes],
  )

  // Membership of selected students per active class: all | partial | none.
  const membershipState = useMemo(() => {
    const map: Record<number, ClassMembership> = {}
    const selected = selectedStudents
    for (const cls of filteredActiveClasses) {
      if (selected.length === 0) {
        map[cls.id] = "none"
        continue
      }
      let inCount = 0
      for (const s of selected) {
        if (s.classes.some((c) => c.id === cls.id)) {
          inCount += 1
        }
      }
      if (inCount === 0) {
        map[cls.id] = "none"
      } else if (inCount === selected.length) {
        map[cls.id] = "all"
      } else {
        map[cls.id] = "partial"
      }
    }
    return map
  }, [filteredActiveClasses, selectedStudents])

  const openAssignDialog = (event?: FocusTriggerEvent) => {
    deleteFocus.capture(event)
    const checks: Record<number, boolean> = {}
    const indet: Record<number, boolean> = {}
    for (const cls of filteredActiveClasses) {
      const state = membershipState[cls.id] ?? "none"
      checks[cls.id] = state !== "none"
      indet[cls.id] = state === "partial"
    }
    setClassChecks(checks)
    setClassIndeterminate(indet)
    setShowAssignDialog(true)
  }

  const toggleClass = (classId: number) => {
    setClassChecks((prev) => ({ ...prev, [classId]: !prev[classId] }))
    setClassIndeterminate((prev) => ({ ...prev, [classId]: false }))
  }

  const targetedClassIds = useMemo(
    () =>
      filteredActiveClasses
        .filter((cls) => classChecks[cls.id])
        .map((cls) => cls.id),
    [filteredActiveClasses, classChecks],
  )

  const namePreview = useMemo(() => {
    const names = selectedStudents.slice(0, 5).map(getComposedStudentName)
    const extra = selectedStudents.length - 5
    if (extra > 0) {
      return `${names.join(", ")} ${t("manager:bulk.andNMore", { count: extra })}`
    }
    return names.join(", ")
  }, [selectedStudents, t])

  const bulkNameDescription = (
    <div className="space-y-2 text-sm">
      <p>{namePreview}</p>
    </div>
  )

  const deleteImpact = t("manager:schueler.deleteImpactNote")

  const handleBulkActivate = () => {
    deleteFocus.release()
    handleBulkSetStudentActive(Array.from(selection.selected), true)
    setPendingBulkAction(null)
  }

  const handleBulkDeactivate = () => {
    deleteFocus.release()
    handleBulkSetStudentActive(Array.from(selection.selected), false)
    setPendingBulkAction(null)
  }

  const handleBulkDelete = () => {
    deleteFocus.release()
    handleBulkDeleteStudents(Array.from(selection.selected))
    setPendingBulkAction(null)
  }

  const handleBulkAssign = () => {
    if (targetedClassIds.length === 0 || selection.selected.size === 0) return
    deleteFocus.release()
    handleBulkAssignStudents(
      Array.from(selection.selected),
      targetedClassIds,
    )
  }

  const handleBulkRemove = () => {
    if (targetedClassIds.length === 0 || selection.selected.size === 0) return
    deleteFocus.release()
    handleBulkRemoveStudents(
      Array.from(selection.selected),
      targetedClassIds,
    )
  }

  return (
    <>
    {/* No min-h-0 here: it breaks sticky ActionFooter (sibling) — see ActionFooter.tsx */}
    <div className="flex flex-1 flex-col gap-4">
      <PageHeader id="schueler-heading" title={t("manager:tabs.schueler")} />

      {hasStudents ? (
        <>
          <div className="flex shrink-0">
            <SearchField
              id="schueler-search"
              value={search}
              onChange={setSearch}
              placeholder={t("manager:schueler.searchPlaceholder")}
              label={t("manager:schueler.search")}
              className="relative w-full"
            />
          </div>

          {/* SDD §3.2 — status filter pills (All / Active / Inactive) + print entry (SDD §9.5) */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <FilterPill
              active={statusFilter === null}
              onClick={() => setStatusFilter(null)}
            >
              {t("manager:schueler.filterAll")}
            </FilterPill>
            <FilterPill
              active={statusFilter === "active"}
              onClick={() => setStatusFilter("active")}
            >
              {t("manager:schueler.filterActive")}
            </FilterPill>
            <FilterPill
              active={statusFilter === "inactive"}
              onClick={() => setStatusFilter("inactive")}
            >
              {t("manager:schueler.filterInactive")}
            </FilterPill>
            <div className="ml-auto">
              <PrintCredentialsTrigger
                students={allStudents}
                classes={classesByRecency}
                selectedIds={selection.selected}
              />
            </div>
          </div>

          {/* One block: the list starts right below the bar. */}
          <div className="flex flex-1 flex-col">
            <SelectionBar
              id="schueler-select-all"
              emptyFocusId="schueler-heading"
              label={t("manager:schueler.title")}
              selectedCount={selection.selected.size}
              hiddenCount={selection.hiddenCount}
              totalCount={filteredStudents.length}
              allSelected={selection.allSelected}
              someSelected={selection.someSelected}
              onToggleAll={selection.toggleAll}
              onClear={() => {
                selection.clear()
                setPendingBulkAction(null)
                setShowAssignDialog(false)
              }}
              actions={[
                {
                  key: "activate",
                  icon: Power,
                  label: t("manager:bulk.activate"),
                  disabled: bulkActionsDisabled,
                  onClick: (event) => {
                    deleteFocus.capture(event)
                    setPendingBulkAction("activate")
                  },
                },
                {
                  key: "deactivate",
                  icon: PowerOff,
                  label: t("manager:bulk.deactivate"),
                  disabled: bulkActionsDisabled,
                  onClick: (event) => {
                    deleteFocus.capture(event)
                    setPendingBulkAction("deactivate")
                  },
                },
                {
                  key: "assign",
                  icon: GraduationCap,
                  label: t("manager:schueler.assignDialogTitle"),
                  disabled: bulkActionsDisabled || filteredActiveClasses.length === 0,
                  onClick: openAssignDialog,
                },
                {
                  key: "delete",
                  icon: Trash2,
                  label: t("manager:bulk.deleteSelected"),
                  destructive: true,
                  disabled: bulkActionsDisabled,
                  onClick: (event) => {
                    deleteFocus.capture(event)
                    setPendingBulkAction("delete")
                  },
                },
              ]}
            />

            <StudentList
              students={filteredStudents}
              classes={classes}
              selectedIds={selection.selected}
              onToggleSelect={selection.toggle}
              onToggleActive={(id, active) => {
                if (statusFilter !== null) queueMicrotask(deleteFocus.focusList)
                handleSetStudentActive(id, active)
              }}
              onShowPin={handleShowPin}
              onDelete={(student, event) => {
                deleteFocus.capture(event)
                setPendingDeleteStudent(student)
              }}
              onRemoveFromClass={(data, event) => {
                deleteFocus.capture(event)
                setPendingRemoveFromClass(data)
              }}
              onAddToClass={handleAddToClass}
            />
          </div>
        </>
      ) : loadState !== "ready" ? (
        <p role={loadState === "error" ? "alert" : "status"} className="py-4">
          {t(loadState === "error" ? "errors:class.listAllStudentsFailed" : "common:loading")}
        </p>
      ) : (
        <div className="flex flex-1 flex-col justify-center">
          <EmptyState
            icon={Users}
            headline={t("manager:schueler.empty")}
            hint={t("manager:schueler.emptyHint")}
          />
        </div>
      )}

      <CreateStudentDialog
        open={isCreateDialogOpen}
        classes={classes}
        saving={createPending}
        isConnected={isConnected}
        firstNameInvalid={firstNameInvalid}
        onEditFirstName={clearFirstNameError}
        onClose={() => {
          dismissCreateForm()
          setIsCreateDialogOpen(false)
        }}
        onCreate={handleCreateStudent}
      />

      <CreateStudentsDialog
        open={isCreateManyOpen}
        classes={filteredActiveClasses}
        students={allStudents}
        disabled={createPending || !isConnected}
        onClose={() => setIsCreateManyOpen(false)}
        onCreate={handleCreateStudents}
        onPrint={(classId, studentIds) => {
          setIsCreateManyOpen(false)
          setPrintBatch({ classId, studentIds: new Set(studentIds) })
        }}
      />

      {printBatch && (
        <PrintCredentialsDialog
          open
          onOpenChange={() => setPrintBatch(null)}
          students={allStudents}
          classes={classes.filter((c) => c.id === printBatch.classId)}
          selectedIds={printBatch.studentIds}
          initialScope="selected"
        />
      )}

      <PinDialog
        data={pinView}
        onClose={clearPinView}
        onRequestRegen={(studentId) => setPendingRegenPin({ studentId })}
      />

      {/* Delete Student Dialog */}
      <AlertDialog
        open={pendingDeleteStudent !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteStudent(null)
          }
        }}
        title={t("manager:schueler.deleteTitle")}
        description={`${t("manager:schueler.deleteConfirm", {
          name: pendingDeleteStudent?.displayName ?? "",
        })}\n${deleteImpact}`}
        confirmLabel={t("common:delete")}
        onConfirm={() => {
          deleteFocus.release()
          handleDeleteStudent()
        }}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />

      {/* Remove-from-class Dialog */}
      <AlertDialog
        open={pendingRemoveFromClass !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingRemoveFromClass(null)
          }
        }}
        title={t("manager:schueler.removeFromClassTitle")}
        description={t("manager:schueler.removeFromClassConfirm", {
          name: pendingRemoveFromClass?.displayName ?? "",
          className: pendingRemoveFromClass?.className ?? "",
        })}
        confirmLabel={t("manager:classes.removeStudent")}
        onConfirm={() => {
          deleteFocus.release()
          handleRemoveFromClass()
        }}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />

      {/* Regenerate PIN confirm */}
      <AlertDialog
        open={pendingRegenPin !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingRegenPin(null)
          }
        }}
        title={t("manager:schueler.regenPin")}
        description={t("manager:schueler.regenConfirm")}
        confirmLabel={t("manager:schueler.regenPin")}
        onConfirm={handleRegenPin}
      />

      {/* Bulk Activate Dialog (SDD §9.3) */}
      <AlertDialog
        open={pendingBulkAction === "activate"}
        onOpenChange={(open) => {
          if (!open) setPendingBulkAction(null)
        }}
        title={t("manager:schueler.bulkConfirmTitleActivate", {
          count: selection.selected.size,
        })}
        description={bulkNameDescription}
        confirmLabel={t("manager:bulk.activate")}
        confirmVariant="primary"
        confirmDisabled={bulkActionsDisabled}
        onConfirm={handleBulkActivate}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />

      {/* Bulk Deactivate Dialog */}
      <AlertDialog
        open={pendingBulkAction === "deactivate"}
        onOpenChange={(open) => {
          if (!open) setPendingBulkAction(null)
        }}
        title={t("manager:schueler.bulkConfirmTitleDeactivate", {
          count: selection.selected.size,
        })}
        description={bulkNameDescription}
        confirmLabel={t("manager:bulk.deactivate")}
        confirmDisabled={bulkActionsDisabled}
        onConfirm={handleBulkDeactivate}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />

      {/* Bulk Delete Dialog */}
      <AlertDialog
        open={pendingBulkAction === "delete"}
        onOpenChange={(open) => {
          if (!open) setPendingBulkAction(null)
        }}
        title={t("manager:schueler.bulkConfirmTitleDelete", {
          count: selection.selected.size,
        })}
        description={[
          namePreview,
          selection.hiddenCount > 0 && t("manager:bulk.hiddenSelected", { count: selection.hiddenCount }),
          deleteImpact,
        ].filter(Boolean).join("\n")}
        confirmLabel={t("common:delete")}
        confirmDisabled={bulkActionsDisabled}
        onConfirm={handleBulkDelete}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />

      {/* WP-F2d: Class assignment dialog — active classes only, tri-state membership */}
      <DialogPanel
        open={showAssignDialog}
        onOpenChange={(open) => {
          if (!open) setShowAssignDialog(false)
        }}
        titleId="schueler-assign-dialog-title"
        title={t("manager:schueler.assignDialogTitle")}
        maxWidth="md"
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      >
        <p className="mt-2 text-sm text-ink-subtle">
          {t("manager:schueler.assignOnlyActive")}
        </p>

        <div className="mt-4 max-h-60 space-y-1 overflow-y-auto rounded-theme border-2 border-hairline p-1.75">
          {filteredActiveClasses.length === 0 ? (
            <p className="px-2 py-2 text-sm text-ink-subtle">
              {t("manager:schueler.noClasses")}
            </p>
          ) : (
            filteredActiveClasses.map((cls) => (
              <label
                key={cls.id}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm text-ink-muted hover:bg-surface-2"
              >
                <Checkbox
                  checked={Boolean(classChecks[cls.id])}
                  indeterminate={Boolean(classIndeterminate[cls.id])}
                  onChange={() => toggleClass(cls.id)}
                  disabled={bulkOperationLoading}
                />
                {cls.name}
              </label>
            ))
          )}
        </div>

        <div className={dialogActions}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setShowAssignDialog(false)}
            disabled={bulkOperationLoading}
          >
            {t("common:cancel")}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleBulkAssign}
            disabled={
              bulkActionsDisabled ||
              targetedClassIds.length === 0 ||
              selection.selected.size === 0
            }
          >
            {t("common:add")}
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={handleBulkRemove}
            disabled={
              bulkActionsDisabled ||
              targetedClassIds.length === 0 ||
              selection.selected.size === 0
            }
          >
            {t("manager:schueler.removeFromClassTitle")}
          </Button>
        </div>
      </DialogPanel>
    </div>

    <ActionFooterCompact
      instanceId="schueler"
      actions={[
        {
          key: "schueler-create-many",
          iconName: "Import",
          intent: "secondary",
          testId: "schueler-create-many-btn",
          label: t("manager:schueler.createMany"),
          onClick: () => setIsCreateManyOpen(true),
          popup: {
            hasPopup: "dialog",
            controls: "create-students-dialog",
            expanded: isCreateManyOpen,
          },
        },
        {
          key: "schueler-create",
          iconName: "Create",
          intent: "primary",
          testId: "schueler-create-btn",
          label: t("manager:schueler.create"),
          onClick: () => setIsCreateDialogOpen(true),
          popup: {
            hasPopup: "dialog",
            controls: "create-student-dialog-title",
            expanded: isCreateDialogOpen,
          },
        },
      ]}
    />
    </>
  )
}

export default ConfigSchueler
