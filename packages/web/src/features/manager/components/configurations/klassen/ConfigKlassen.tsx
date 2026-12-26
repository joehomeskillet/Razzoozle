import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Input from "@razzoozle/web/components/Input"
import Button from "@razzoozle/web/components/Button"
import DateInput from "@razzoozle/web/components/DateInput"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import BulkActionToolbar from "@razzoozle/web/components/manager/BulkActionToolbar"
import SelectAllControl from "@razzoozle/web/components/manager/SelectAllControl"
import { SearchField } from "@razzoozle/web/features/manager/components/console"
import { useTranslation } from "react-i18next"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"

import ClassList from "./ClassList"
import StudentPicker from "./StudentPicker"
import { useClassManager, type Student } from "./useClassManager"

// Matches the server's UTC "not in the future" check (see class:updateStudent).
const todayIso = new Date().toISOString().slice(0, 10)
const BULK_TIMEOUT_MS = 8_000
const FORM_TIMEOUT_MS = 10_000

// A lost session leads to the login and back here. The name of a class that was
// not created yet waits in this tab, one per account, until the class exists or
// the host cancels.
const readClassDraft = (key: string) => {
  try {
    return window.sessionStorage.getItem(key) ?? ""
  } catch {
    return ""
  }
}

const storeClassDraft = (key: string | null, name: string) => {
  if (!key) return
  try {
    if (name) {
      window.sessionStorage.setItem(key, name)
    } else {
      window.sessionStorage.removeItem(key)
    }
  } catch {
    // Storage blocked: the name is only lost together with the session.
  }
}

type ClassForm = "create" | "edit"

// What the server's create and update handlers answer with. class:error carries
// no request id, so every other key belongs to another action.
const FORM_ERRORS: Record<ClassForm, string[]> = {
  create: ["errors:class.invalidName", "errors:class.createFailed"],
  edit: [
    "errors:class.invalidName",
    "errors:class.invalidId",
    "errors:class.classNotOwned",
    "errors:class.updateFailed",
  ],
}

const ConfigKlassen = () => {
  const {
    classes,
    hasClasses,
    allStudents,
    search,
    setSearch,
    pendingDeleteClass,
    setPendingDeleteClass,
    pendingDeleteStudent,
    setPendingDeleteStudent,
    handleCreateClass,
    handleUpdateClass,
    handleDeleteClass,
    handleMoveStudent,
    handleDeleteStudent,
    handleUpdateStudent,
    handleFetchStudents,
    handleAssignLabels,
  } = useClassManager({
    onBulkSettled: (success) => bulkSettleRef.current(success),
    onFormSettled: (saved, error) => formSettleRef.current(saved, error),
  })

  const bulkSettleRef = useRef<(success: boolean) => void>(() => {})
  const formSettleRef = useRef<(saved?: ClassForm, error?: string) => void>(() => {})
  const { socket, isConnected, reconnect } = useSocket()
  const { t } = useTranslation()

  // Status filter
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')

  // Filter classes by status
  const filteredByStatus = useMemo(() => {
    return classes.filter(c => {
      if (statusFilter === 'all') return true
      if (statusFilter === 'active') return c.active !== false
      if (statusFilter === 'inactive') return c.active === false
      return true
    })
  }, [classes, statusFilter])

  // Selection state
  const classIds = useMemo(() => filteredByStatus.map(c => c.id), [filteredByStatus])
  const selection = useEntitySelection(classIds)

  // Bulk operation state
  const [pendingBulkAction, setPendingBulkAction] = useState<'activate' | 'deactivate' | 'delete' | null>(null)
  const [bulkOperationLoading, setBulkOperationLoading] = useState(false)
  const bulkConfirmDisabled = bulkOperationLoading || !isConnected
  // The create or rename request that waits for the server. Replies carry no
  // request id, so only one is in flight. `stale`: a dialog was opened since.
  const pendingForm = useRef<{
    form: ClassForm
    stale?: boolean
  } | null>(null)
  const [pendingFormName, setPendingFormName] = useState<ClassForm | null>(null)
  const formBlocked = pendingFormName !== null || !isConnected
  const setPendingForm = useCallback((form: ClassForm | null) => {
    pendingForm.current = form ? { form } : null
    setPendingFormName(form)
  }, [])

  useEffect(() => {
    const unlockBulkActions = () => {
      setBulkOperationLoading(false)
      setPendingForm(null)
    }
    socket.on("disconnect", unlockBulkActions)
    return () => {
      socket.off("disconnect", unlockBulkActions)
      // An abandoned request may reply after the next tab mount.
      if (pendingForm.current && socket.connected) reconnect()
    }
  }, [socket, reconnect, setPendingForm])

  useEffect(() => {
    if (!bulkOperationLoading) return
    const timeout = setTimeout(() => {
      setBulkOperationLoading(false)
      toast.error(t("errors:connection.timeout"))
      // Bulk replies have no request ID. Reconnect before allowing a retry.
      reconnect()
    }, BULK_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [bulkOperationLoading, reconnect, t])

  useEffect(() => {
    if (!pendingFormName) return
    const timeout = setTimeout(() => {
      if (!pendingForm.current) return
      setPendingForm(null)
      toast.error(t("errors:connection.timeout"))
      // As for bulk replies: reconnect before allowing a retry.
      reconnect()
    }, FORM_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [pendingFormName, reconnect, setPendingForm, t])

  // Keep the selection on error so the action can be retried. Clear it and
  // close the confirm dialog on success (#288).
  bulkSettleRef.current = (success) => {
    setBulkOperationLoading(false)
    if (success) {
      selection.clear()
      setPendingBulkAction(null)
    }
  }

  // Dialog states. createName is kept until the server confirms the class.
  const token = useManagerStore((state) => state.token)
  const [draftKey, setDraftKey] = useState<string | null>(null)
  const [createName, setCreateName] = useState("")
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [editingClass, setEditingClass] = useState<{
    id: number
    name: string
  } | null>(null)

  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const [pickerClassId, setPickerClassId] = useState<number | null>(null)
  const pickerClassName =
    classes.find((c) => c.id === pickerClassId)?.name ?? ""

  const [isEditStudentDialogOpen, setIsEditStudentDialogOpen] = useState(false)
  const [editingStudent, setEditingStudent] = useState<{
    id: number
    firstName: string
    lastName: string
    birthdate: string
  } | null>(null)

  // The dialog closes on the confirmation only: an error keeps the typed name.
  formSettleRef.current = (saved, error = "") => {
    const pending = pendingForm.current
    if (!pending) return
    const answered = saved
      ? saved === pending.form
      : FORM_ERRORS[pending.form].includes(error)
    if (!answered) return
    if (saved && !pending.stale) {
      if (saved === "create") setIsCreateDialogOpen(false)
      else setIsEditDialogOpen(false)
    }
    setPendingForm(null)
  }

  const markPendingFormStale = () => {
    if (pendingForm.current) pendingForm.current.stale = true
  }

  // Form states
  const [editName, setEditName] = useState("")
  const [editStudentFirstName, setEditStudentFirstName] = useState("")
  const [editStudentLastName, setEditStudentLastName] = useState("")
  const [editStudentBirthdate, setEditStudentBirthdate] = useState("")

  useEffect(() => {
    setDraftKey(null)
    setCreateName("")
    setIsCreateDialogOpen(false)
    if (!token) return
    let current = true
    socket.emit(EVENTS.MANAGER.GET_CONFIG, (signedIn, userId) => {
      if (!current || !signedIn || !userId) return
      const key = `razzoozle_class_draft_id:${userId}`
      setDraftKey(key)
      const saved = readClassDraft(key)
      if (saved) {
        setCreateName((name) => name || saved)
        setIsCreateDialogOpen(true)
      }
    })
    return () => { current = false }
  }, [socket, token])

  useEffect(() => storeClassDraft(draftKey, createName), [draftKey, createName])

  useEvent(EVENTS.CLASS.CREATE_SUCCESS, ({ name }) => {
    // A name typed since then is not created yet.
    if (createName !== name) return
    setCreateName("")
  })

  const handleCreateDialogChange = (open: boolean) => {
    if (open) {
      markPendingFormStale()
    } else {
      setCreateName("")
    }
    setIsCreateDialogOpen(open)
  }

  const handleOpenEditDialog = (classObj: { id: number; name: string }) => {
    setEditingClass(classObj)
    setEditName(classObj.name)
    markPendingFormStale()
    setIsEditDialogOpen(true)
  }

  const handleOpenPicker = (classId: number) => {
    setPickerClassId(classId)
    setIsPickerOpen(true)
  }

  const handleOpenEditStudentDialog = (student: Student) => {
    const [legacyFirstName = "", ...legacyLastName] = student.displayName.split(" ")
    const firstName = (student.firstName || legacyFirstName).trim()
    const lastName = (student.lastName ?? (student.firstName ? "" : legacyLastName.join(" "))).trim()
    const birthdate = student.birthdate ?? ""
    setEditingStudent({ id: student.id, firstName, lastName, birthdate })
    setEditStudentFirstName(firstName)
    setEditStudentLastName(lastName)
    setEditStudentBirthdate(birthdate)
    setIsEditStudentDialogOpen(true)
  }

  const handleBulkAction = (action: NonNullable<typeof pendingBulkAction>) => {
    if (bulkConfirmDisabled || !socket.connected) return
    const ids = Array.from(selection.selected)
    setBulkOperationLoading(true)
    if (action === "delete") {
      socket.emit(EVENTS.CLASS.BULK_DELETE, { ids })
    } else {
      socket.emit(EVENTS.CLASS.BULK_SET_ACTIVE, { ids, active: action === "activate" })
    }
    setPendingBulkAction(null)
  }

  // Delete dialog content for bulk delete
  const selectedClassesForDelete = useMemo(() => {
    return filteredByStatus.filter(c => selection.selected.has(c.id))
  }, [filteredByStatus, selection.selected])

  const totalStudents = selectedClassesForDelete.reduce((sum, c) => sum + (c.studentCount ?? 0), 0)
  const totalLabels = selectedClassesForDelete.reduce((sum, c) => sum + (c.labelIds?.length ?? 0), 0)

  const deleteBulkDescription = (
    <div className="space-y-2 text-sm">
      <p>
        {selectedClassesForDelete.slice(0, 5).map(c => c.name).join(", ")}
        {selectedClassesForDelete.length > 5 && ` ${t("manager:bulk.andNMore", { count: selectedClassesForDelete.length - 5 })}`}
      </p>
      <p>{t("manager:classes.deleteImpactStudents", { count: totalStudents })}</p>
      <p>{t("manager:classes.deleteImpactLabels", { count: totalLabels })}</p>
      <p className="text-xs text-[var(--ink-subtle)]">{t("manager:classes.deleteKeepNote")}</p>
    </div>
  )

  const bulkDescriptionWithClassNames = (
    <div className="text-sm">
      {selectedClassesForDelete.slice(0, 5).map(c => c.name).join(", ")}
      {selectedClassesForDelete.length > 5 && ` ${t("manager:bulk.andNMore", { count: selectedClassesForDelete.length - 5 })}`}
    </div>
  )

  return (
    <>
    {/* Compact footer is portal-rendered by the host shell; no bottom
        padding required (AF07 — see ActionFooter.compact.tsx). */}
    <div className="flex flex-1 flex-col">
      <div className="mb-4 flex shrink-0 flex-col gap-3">
        <PageHeader
          title={t("manager:tabs.klassen")}
          subtitle={t("manager:classes.intro")}
        />
      </div>

      {hasClasses && (
        <div className="mb-4 flex shrink-0">
          <SearchField
            id="classes-search"
            value={search}
            onChange={setSearch}
            placeholder={t("manager:classes.searchPlaceholder")}
            label={t("manager:classes.search")}
            className="relative w-full"
          />
        </div>
      )}

      {hasClasses && (
        <div className="mb-4 flex shrink-0 flex-wrap gap-2">
          <FilterPill
            active={statusFilter === 'all'}
            onClick={() => setStatusFilter('all')}
            data-testid="classes-status-filter-all"
          >
            {t("manager:classes.filterAll")}
          </FilterPill>
          <FilterPill
            active={statusFilter === 'active'}
            onClick={() => setStatusFilter('active')}
            data-testid="classes-status-filter-active"
          >
            {t("manager:classes.filterActive")}
          </FilterPill>
          <FilterPill
            active={statusFilter === 'inactive'}
            onClick={() => setStatusFilter('inactive')}
            data-testid="classes-status-filter-inactive"
          >
            {t("manager:classes.filterInactive")}
          </FilterPill>
        </div>
      )}

      {selection.selectionActive && (
        <BulkActionToolbar
          count={selection.selected.size}
          label={t("manager:bulk.selected", { count: selection.selected.size })}
          onClear={selection.clear}
          data-testid="classes-bulk-toolbar"
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setPendingBulkAction('activate')}
          >
            {t("manager:bulk.activate")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setPendingBulkAction('deactivate')}
          >
            {t("manager:bulk.deactivate")}
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={() => setPendingBulkAction('delete')}
          >
            {t("manager:bulk.deleteSelected")}
          </Button>
        </BulkActionToolbar>
      )}

      {filteredByStatus.length > 0 && (
        <SelectAllControl
          id="classes-select-all"
          data-testid="classes-select-all"
          allSelected={selection.allSelected}
          someSelected={selection.someSelected}
          selectedCount={selection.selected.size}
          totalCount={filteredByStatus.length}
          onToggleAll={selection.toggleAll}
        />
      )}

      <ClassList
        classes={filteredByStatus}
        selectedIds={selection.selected}
        onToggleSelect={selection.toggle}
        onToggleSingleAction={(classId, action) => {
          socket.emit(EVENTS.CLASS.SET_ACTIVE, {
            id: classId,
            active: action === 'activate'
          })
        }}
        onResetFilters={hasClasses ? () => {
          setSearch("")
          setStatusFilter("all")
        } : undefined}
        onEditClass={handleOpenEditDialog}
        onDeleteClass={(classObj) => setPendingDeleteClass(classObj)}
        onAddStudent={handleOpenPicker}
        onEditStudent={handleOpenEditStudentDialog}
        onDeleteStudent={(student) =>
          setPendingDeleteStudent({
            studentId: student.id,
            studentName: student.displayName,
            classId: student.classId,
          })
        }
        onFetchStudents={handleFetchStudents}
        onAssignLabels={handleAssignLabels}
      />

      {/* Create Class Dialog */}
      <DialogPanel
        open={isCreateDialogOpen}
        onOpenChange={handleCreateDialogChange}
        titleId="create-class-dialog-title"
        contentId="create-class-dialog"
        contentTestId="create-class-dialog"
        title={t("manager:classes.createTitle")}
      >
        <p className="mt-2 text-sm text-[var(--ink-subtle)]">
          {t("manager:classes.createDescription")}
        </p>
        <form onSubmit={(event) => {
          event.preventDefault()
          if (!createName.trim() || pendingForm.current || !isConnected || !socket.connected) return
          setPendingForm("create")
          handleCreateClass(createName)
        }}>
          <label htmlFor="create-class-name" className="mt-4 block text-sm font-medium text-[var(--ink-muted)]">
            {t("manager:classes.classNamePlaceholder")}
          </label>
          <Input
            id="create-class-name"
            value={createName}
            disabled={pendingFormName !== null}
            onChange={(e) => setCreateName(e.target.value)}
            placeholder={t("manager:classes.classNamePlaceholder")}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-theme)]"
            autoFocus
          />
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => handleCreateDialogChange(false)}>
              {t("common:cancel")}
            </Button>
            <Button type="submit" variant="primary" disabled={!createName.trim() || formBlocked}>
              {t("common:create")}
            </Button>
          </div>
        </form>
      </DialogPanel>

      {/* Edit Class Dialog */}
      <DialogPanel
        open={isEditDialogOpen}
        onOpenChange={setIsEditDialogOpen}
        titleId="edit-class-dialog-title"
        title={t("manager:classes.editTitle")}
      >
        <p className="mt-2 text-sm text-[var(--ink-subtle)]">
          {t("manager:classes.editDescription")}
        </p>
        <form onSubmit={(event) => {
          event.preventDefault()
          if (!editingClass || !editName.trim() || pendingForm.current || !isConnected || !socket.connected) return
          setPendingForm("edit")
          handleUpdateClass(editingClass.id, editName)
        }}>
          <label htmlFor="edit-class-name" className="mt-4 block text-sm font-medium text-[var(--ink-muted)]">
            {t("manager:classes.classNamePlaceholder")}
          </label>
          <Input
            id="edit-class-name"
            value={editName}
            disabled={pendingFormName !== null}
            onChange={(e) => setEditName(e.target.value)}
            placeholder={t("manager:classes.classNamePlaceholder")}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-theme)]"
            autoFocus
          />
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsEditDialogOpen(false)}>
              {t("common:cancel")}
            </Button>
            <Button type="submit" variant="primary" disabled={!editName.trim() || formBlocked}>
              {t("common:save")}
            </Button>
          </div>
        </form>
      </DialogPanel>

      {/* Delete Class Dialog */}
      <AlertDialog
        open={pendingDeleteClass !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteClass(null)
          }
        }}
        title={t("manager:classes.deleteTitle")}
        description={t("manager:classes.deleteConfirm", {
          name: pendingDeleteClass?.name ?? "",
        })}
        confirmLabel={t("common:delete")}
        onConfirm={handleDeleteClass}
      />

      {/* Bulk Activate Dialog */}
      <AlertDialog
        open={pendingBulkAction === 'activate'}
        onOpenChange={(open) => {
          if (!open) setPendingBulkAction(null)
        }}
        title={t("manager:classes.bulkConfirmTitleActivate", { count: selection.selected.size })}
        description={bulkDescriptionWithClassNames}
        confirmLabel={t("manager:bulk.activate")}
        confirmVariant="primary"
        confirmDisabled={bulkConfirmDisabled}
        onConfirm={() => handleBulkAction("activate")}
      />

      {/* Bulk Deactivate Dialog */}
      <AlertDialog
        open={pendingBulkAction === 'deactivate'}
        onOpenChange={(open) => {
          if (!open) setPendingBulkAction(null)
        }}
        title={t("manager:classes.bulkConfirmTitleDeactivate", { count: selection.selected.size })}
        description={bulkDescriptionWithClassNames}
        confirmLabel={t("manager:bulk.deactivate")}
        confirmDisabled={bulkConfirmDisabled}
        onConfirm={() => handleBulkAction("deactivate")}
      />

      {/* Bulk Delete Dialog */}
      <AlertDialog
        open={pendingBulkAction === 'delete'}
        onOpenChange={(open) => {
          if (!open) setPendingBulkAction(null)
        }}
        title={t("manager:classes.bulkConfirmTitleDelete", { count: selection.selected.size })}
        description={deleteBulkDescription}
        confirmLabel={t("common:delete")}
        confirmDisabled={bulkConfirmDisabled}
        onConfirm={() => handleBulkAction("delete")}
      />

      {/* Add Student Picker */}
      <StudentPicker
        open={isPickerOpen}
        classId={pickerClassId}
        className={pickerClassName}
        allStudents={allStudents}
        onClose={() => setIsPickerOpen(false)}
        onSelect={handleMoveStudent}
      />

      {/* Edit Student Dialog */}
      <DialogPanel
        open={isEditStudentDialogOpen}
        onOpenChange={setIsEditStudentDialogOpen}
        titleId="edit-student-dialog-title"
        title={t("manager:classes.editStudentTitle")}
      >
        <p className="mt-2 text-sm text-[var(--ink-subtle)]">
          {t("manager:classes.editStudentDescription")}
        </p>
        <form onSubmit={(event) => {
          event.preventDefault()
          if (!editingStudent) return
          const firstName = editStudentFirstName.trim()
          const lastName = editStudentLastName.trim()
          handleUpdateStudent({
            id: editingStudent.id,
            ...(firstName !== editingStudent.firstName ? { firstName } : {}),
            ...(lastName !== editingStudent.lastName ? { lastName } : {}),
            ...(editStudentBirthdate !== editingStudent.birthdate
              ? { birthdate: editStudentBirthdate || null }
              : {}),
          })
          setIsEditStudentDialogOpen(false)
        }}>
          <label htmlFor="klassen-edit-student-first-name" className="mt-4 block text-sm font-medium text-[var(--ink-muted)]">
            {t("manager:schueler.firstNamePlaceholder")}
          </label>
          <Input
            id="klassen-edit-student-first-name"
            value={editStudentFirstName}
            onChange={(e) => setEditStudentFirstName(e.target.value)}
            placeholder={t("manager:schueler.firstNamePlaceholder")}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-theme)]"
            autoFocus
          />
          <label htmlFor="klassen-edit-student-last-name" className="mt-3 block text-sm font-medium text-[var(--ink-muted)]">
            {t("manager:schueler.lastNamePlaceholder")}
          </label>
          <Input
            id="klassen-edit-student-last-name"
            value={editStudentLastName}
            onChange={(e) => setEditStudentLastName(e.target.value)}
            placeholder={t("manager:schueler.lastNamePlaceholder")}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-theme)]"
          />
          <div>
            <label
              htmlFor="klassen-edit-student-birthdate"
              className="mt-4 block text-sm font-medium text-[var(--ink-muted)]"
            >
              {t("manager:schueler.birthdateLabel")}
            </label>
            <DateInput
              id="klassen-edit-student-birthdate"
              value={editStudentBirthdate}
              max={todayIso}
              onChange={(e) => setEditStudentBirthdate(e.target.value)}
              className="mt-1"
            />
          </div>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setIsEditStudentDialogOpen(false)}>
              {t("common:cancel")}
            </Button>
            <Button type="submit" variant="primary" disabled={!editStudentFirstName.trim()}>
              {t("common:save")}
            </Button>
          </div>
        </form>
      </DialogPanel>

      {/* Delete Student Dialog */}
      <AlertDialog
        open={pendingDeleteStudent !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteStudent(null)
          }
        }}
        title={t("manager:classes.deleteStudentTitle")}
        description={t("manager:classes.deleteStudentConfirm", {
          name: pendingDeleteStudent?.studentName ?? "",
        })}
        confirmLabel={t("manager:classes.removeStudent")}
        onConfirm={handleDeleteStudent}
      />
    </div>

    <ActionFooterCompact
      instanceId="classes"
      actions={[
        {
          key: "classes-create",
          iconName: "Plus",
          intent: "primary",
          testId: "klassen-create-btn",
          label: t("manager:classes.create"),
          onClick: () => handleCreateDialogChange(true),
          popup: {
            hasPopup: "dialog",
            controls: "create-class-dialog",
            expanded: isCreateDialogOpen,
          },
        },
      ]}
    />
    </>
  )
}

export default ConfigKlassen
