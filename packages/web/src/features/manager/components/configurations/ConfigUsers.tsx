import { hasMinPasswordLength } from "@razzoozle/common/validators/auth"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  type FocusTriggerEvent,
  useDeleteFocus,
} from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { wordMatcher } from "@razzoozle/web/utils/searchWords"
import { SelectionBar, useEntitySelection, WorkspacePage } from "../console/workspace"
import { Plus, Power, PowerOff, SquareCheck, Trash2, X } from "lucide-react"
import { type SyntheticEvent, useCallback, useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import {
  type ManagedUser,
  bulkUserActionApi,
  createUserApi,
  deleteUserApi,
  fetchUsers,
  resetUserPasswordApi,
  toggleUserActiveApi,
} from "./users/userManagementApi"
import UserFilterPanel from "./users/UserFilterPanel"
import UserManagementList from "./users/UserManagementList"
import CreateUserDialog from "./users/CreateUserDialog"
import ResetPasswordDialog from "./users/ResetPasswordDialog"

const emptyUsers: ManagedUser[] = []

const ConfigUsers = () => {
  const { t } = useTranslation()
  const currentUsername = useManagerStore((s) => s.username)
  const [loadedUsers, setUsers] = useState<ManagedUser[] | null>(null)
  const users = loadedUsers ?? emptyUsers
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  // Filters
  const [searchTerm, setSearchTerm] = useState("")
  const [roleFilter, setRoleFilter] = useState<"all" | "user" | "lehrkraft" | "admin">("all")
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all")

  // Create/Copy dialog
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [username, setUsername] = useState("")
  const [usernameTaken, setUsernameTaken] = useState(false)
  const [password, setPassword] = useState("")
  const [role, setRole] = useState<"user" | "admin" | "lehrkraft">("user")
  const [creating, setCreating] = useState(false)
  const [copySourceId, setCopySourceId] = useState<number | null>(null)

  // Single Actions
  const [pendingId, setPendingId] = useState<number | null>(null)
  const [resetId, setResetId] = useState<number | null>(null)
  const [resetNewPassword, setResetNewPassword] = useState("")
  const [resettingPassword, setResettingPassword] = useState(false)
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const deleteFocus = useDeleteFocus("users-select-all", "users-heading")

  // Bulk actions
  const [multiple, setMultiple] = useState(false)
  const [bulk, setBulk] = useState<{
    action: "activate" | "deactivate" | "delete"
    ids: Set<number>
  } | null>(null)
  const bulkAction = bulk?.action
  const [bulkProcessing, setBulkProcessing] = useState(false)
  const busy = creating || resettingPassword || deleting || bulkProcessing || pendingId !== null

  // Filtered list & selection hook
  const filteredUsers = useMemo(() => {
    const matches = wordMatcher(searchTerm)
    return users.filter((user) => {
      const matchesSearch = !matches || matches(user.username)
      const matchesRole =
        roleFilter === "all" || user.role === roleFilter
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && user.active) ||
        (statusFilter === "inactive" && !user.active)
      return matchesSearch && matchesRole && matchesStatus
    })
  }, [users, searchTerm, roleFilter, statusFilter])

  const resetUser = filteredUsers.find(user => user.id === resetId) ?? null
  const pendingDelete = filteredUsers.find(user => user.id === deleteId && user.username !== currentUsername)
  const eligible = (user: ManagedUser) => user.username !== currentUsername
  const visibleIds = filteredUsers.filter(eligible).map(user => user.id)
  const eligibleUsers = users.filter(eligible)
  const selection = useEntitySelection(visibleIds, eligibleUsers.map(user => user.id))
  const selectedUsers = eligibleUsers.filter(user => selection.selected.has(user.id))
  const targets = bulk ? eligibleUsers.filter(user => bulk.ids.has(user.id)) : []
  const canConfirm = bulk && !busy && !loading && !loadError && targets.length > 0 && targets.length === bulk.ids.size

  const endSelection = () => {
    setMultiple(false)
    selection.clear()
    document.getElementById("users-heading")?.focus()
  }

  // Bulk confirm dialog: first five affected usernames + "and N more"
  const bulkNamePreview = targets.slice(0, 5).map(user => user.username).join(", ")
  const hidden = bulk ? targets.length - visibleIds.filter(id => bulk.ids.has(id)).length : 0
  const cascadeWarning = (
    <span className="mt-3 block rounded-sm bg-status-pending-bg p-3 text-status-pending-text">
      {t("manager:users.deleteConfirmCascade")}
    </span>
  )

  const loadUsersData = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const data = await fetchUsers()
      setUsers(data)
    } catch {
      setLoadError(true)
      toast.error(t("manager:users.loadFailed"))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void loadUsersData()
  }, [loadUsersData])

  const handleCreate = async (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy || (copySourceId !== null && !filteredUsers.some(user => user.id === copySourceId && eligible(user)))) return

    if (!username || !password) {
      toast.error(t("manager:users.invalidInput"))
      return
    }
    if (!hasMinPasswordLength(password)) {
      toast.error(t("manager:users.passwordTooShort"))
      return
    }

    setCreating(true)
    try {
      const response = await createUserApi({ username, password, role })

      if (!response.ok) {
        if (response.status === 409) {
          setUsernameTaken(true)
        } else {
          toast.error(t("manager:users.createFailed"))
        }
        return
      }

      toast.success(t("manager:users.created"))
      setUsername("")
      setPassword("")
      setRole("user")
      setCopySourceId(null)
      setIsCreateDialogOpen(false)
      await loadUsersData()
    } catch {
      toast.error(t("manager:users.networkError"))
    } finally {
      setCreating(false)
    }
  }

  const handleToggleActive = async (user: ManagedUser, event?: FocusTriggerEvent) => {
    if (busy || !eligible(user)) return
    const trigger = event?.currentTarget
    setPendingId(user.id)
    try {
      const response = await toggleUserActiveApi(user.id, user.active)
      if (!response.ok) {
        throw new Error(`status ${response.status}`)
      }

      toast.success(user.active ? t("manager:users.disabled") : t("manager:users.enabled"))
      // Disabling the trigger can move focus to the body. Keep any new focus the user chose.
      if (trigger && (document.activeElement === trigger || document.activeElement === document.body)) {
        deleteFocus.focusList()
      }
      await loadUsersData()
    } catch {
      toast.error(t("manager:users.toggleFailed"))
    } finally {
      setPendingId(null)
    }
  }

  const handleResetPassword = async (targetUser: ManagedUser) => {
    if (busy || targetUser.id !== resetUser?.id) return
    if (!resetNewPassword) {
      toast.error(t("manager:users.passwordRequired"))
      return
    }
    if (!hasMinPasswordLength(resetNewPassword)) {
      toast.error(t("manager:users.passwordTooShort"))
      return
    }

    setResettingPassword(true)
    try {
      const response = await resetUserPasswordApi(targetUser.id, resetNewPassword)
      if (!response.ok) {
        toast.error(t(response.status === 400 ? "manager:users.passwordTooShort" : "manager:users.resetFailed"))
        return
      }

      toast.success(t("manager:users.passwordReset"))
      setResetId(null)
      setResetNewPassword("")
      await loadUsersData()
    } catch {
      toast.error(t("manager:users.resetFailed"))
    } finally {
      setResettingPassword(false)
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete || busy || loading || loadError) return

    deleteFocus.release()
    setDeleting(true)
    try {
      const response = await deleteUserApi(pendingDelete.id)
      if (!response.ok) {
        toast.error(t("manager:users.deleteFailed"))
        return
      }

      toast.success(t("manager:users.deleted", { name: pendingDelete.username }))
      setDeleteId(null)
      await loadUsersData()
    } catch {
      toast.error(t("manager:users.deleteFailed"))
    } finally {
      setDeleting(false)
    }
  }

  const handleBulkAction = async () => {
    if (!canConfirm) return

    deleteFocus.release()
    setBulkProcessing(true)
    try {
      const result = await bulkUserActionApi(bulk.action, [...bulk.ids])

      const parts: string[] = []
      if (result.succeeded.length > 0) {
        parts.push(t("manager:bulk.resultSucceeded", { count: result.succeeded.length }))
      }
      if (result.skipped.length > 0) {
        parts.push(t("manager:bulk.resultSkipped", { count: result.skipped.length }))
      }
      if (result.failed.length > 0) {
        parts.push(t("manager:bulk.resultFailed", { count: result.failed.length }))
      }

      const message = parts.length > 0 ? parts.join(", ") : t("manager:bulk.resultCompleted")
      const incomplete = result.skipped.length > 0 || result.failed.length > 0
      if (incomplete) toast.error(message)
      else toast.success(message)
      selection.deselect(result.succeeded)
      setBulk(null)
      await loadUsersData()
    } catch {
      toast.error(t("manager:users.bulkFailed"))
    } finally {
      setBulkProcessing(false)
    }
  }

  const handleCopyUser = (sourceUser: ManagedUser) => {
    if (currentUsername != null && sourceUser.username === currentUsername) {
      toast.error(
        t("manager:users.cannot_copy_self"),
      )
      return
    }

    setCopySourceId(sourceUser.id)
    setUsernameTaken(false)
    setUsername(`${sourceUser.username}-kopie`)
    setPassword("")
    setRole(sourceUser.role as "user" | "admin" | "lehrkraft")
    setIsCreateDialogOpen(true)
  }

  const handleOpenCreateDialog = () => {
    setUsernameTaken(false)
    setCopySourceId(null)
    setUsername("")
    setPassword("")
    setRole("user")
    setIsCreateDialogOpen(true)
  }

  return (
    <WorkspacePage id="users-heading" title={t("manager:tabs.users")} action={{
      label: t("manager:users.create"), icon: Plus, testId: "users-create-btn", disabled: busy,
      onClick: handleOpenCreateDialog,
    }}>
      <UserManagementList
        loading={loadedUsers === null && loading}
        onRetryLoad={loadError ? loadUsersData : undefined}
        hasAnyUsers={users.length > 0}
        filteredUsers={filteredUsers}
        selection={selection}
        multiple={multiple}
        selectedUsers={selectedUsers}
        onEndSelection={endSelection}
        onResetFilters={() => {
          setSearchTerm("")
          setRoleFilter("all")
          setStatusFilter("all")
          document.getElementById("users-search")?.focus()
        }}
        busy={busy}
        currentUsername={currentUsername}
        onToggleActive={handleToggleActive}
        onCopyUser={handleCopyUser}
        onOpenResetPassword={user => {
          setResetId(user.id)
          setResetNewPassword("")
        }}
        onOpenDelete={(user, event) => {
          deleteFocus.capture(event)
          setDeleteId(user.id)
        }}
      >
        <UserFilterPanel
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          roleFilter={roleFilter}
          onRoleFilterChange={setRoleFilter}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
        />

        {/* One block: the list starts right below the bar. */}
        {loadedUsers !== null && !loadError && (
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 text-sm">
            <span aria-live="polite" className="font-semibold tabular-nums">
              {t("manager:users.count", { count: filteredUsers.length })}
            </span>
            {(multiple || visibleIds.length > 0) && (
              <Button
                type="button" variant="ghost" size="sm" disabled={busy}
                className="underline decoration-2 underline-offset-4"
                onClick={multiple ? endSelection : () => setMultiple(true)}
              >
                {multiple ? <X aria-hidden /> : <SquareCheck aria-hidden />}
                {multiple ? t("common:cancel") : t("manager:users.select")}
              </Button>
            )}
          </div>
        )}
        {multiple && !loadError && (
          <SelectionBar
            id="users-select-all"
            emptyFocusId="users-heading"
            label={t("manager:users.title")}
            selectedCount={selectedUsers.length}
            hiddenCount={selection.hiddenCount}
            totalCount={visibleIds.length}
            allSelected={selection.allSelected}
            someSelected={selection.someSelected}
            onToggleAll={selection.toggleAll}
            onClear={selection.clear}
            actions={([
              ["activate", Power, t("manager:bulk.activate")],
              ["deactivate", PowerOff, t("manager:bulk.deactivate")],
              ["delete", Trash2, t("manager:bulk.deleteSelected")],
            ] as const).map(([key, icon, label]) => ({
              key,
              icon,
              label,
              destructive: key === "delete",
              disabled: busy || loading,
              onClick: (event?: FocusTriggerEvent) => {
                deleteFocus.capture(event)
                setBulk({ action: key, ids: new Set(selectedUsers.map(user => user.id)) })
              },
            }))}
          />
        )}
      </UserManagementList>

      <CreateUserDialog
        isOpen={isCreateDialogOpen}
        onClose={() => {
          if (creating) return
          setPassword("")
          setIsCreateDialogOpen(false)
        }}
        username={username}
        usernameTaken={usernameTaken}
        onUsernameChange={value => {
          setUsername(value)
          setUsernameTaken(false)
        }}
        password={password}
        onPasswordChange={setPassword}
        role={role}
        onRoleChange={setRole}
        creating={creating}
        copySourceId={copySourceId}
        onSubmit={handleCreate}
      />

      <ResetPasswordDialog
        user={resetUser}
        isOpen={Boolean(resetUser)}
        onClose={() => {
          if (resettingPassword) return
          setResetNewPassword("")
          setResetId(null)
        }}
        newPassword={resetNewPassword}
        onPasswordChange={setResetNewPassword}
        resetting={resettingPassword}
        onSubmit={handleResetPassword}
      />

      {/* Delete Confirmation Alert */}
      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={open => !open && setDeleteId(null)}
        title={t("manager:users.deleteConfirmTitle")}
        description={
          pendingDelete && (
            <>
              {t("manager:users.deleteConfirmDescription", { name: pendingDelete.username })}
              {cascadeWarning}
            </>
          )
        }
        confirmLabel={t("manager:users.delete")}
        confirmDisabled={deleting}
        onConfirm={handleDelete}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />

      {/* Bulk Action Confirmation Alert */}
      <AlertDialog
        open={Boolean(bulk)}
        onOpenChange={open => !open && setBulk(null)}
        title={
          bulkAction === "activate"
            ? t("manager:users.bulkConfirmTitleActivate", { count: targets.length })
            : bulkAction === "deactivate"
              ? t("manager:users.bulkConfirmTitleDeactivate", { count: targets.length })
              : t("manager:users.bulkConfirmTitleDelete", { count: targets.length })
        }
        description={
          <>
            {bulkNamePreview}
            {targets.length > 5 && <> {t("manager:bulk.andNMore", { count: targets.length - 5 })}</>}
            {hidden > 0 && <span className="mt-2 block">{t("manager:bulk.hiddenSelected", { count: hidden })}</span>}
            {bulkAction === "delete" && targets.length > 0 && cascadeWarning}
          </>
        }
        confirmLabel={
          bulkAction === "activate"
            ? t("manager:bulk.activate")
            : bulkAction === "deactivate"
              ? t("manager:bulk.deactivate")
              : bulkAction === "delete"
                ? t("manager:bulk.deleteSelected")
                : undefined
        }
        confirmVariant={bulkAction === "delete" ? "danger" : "primary"}
        confirmDisabled={!canConfirm}
        onConfirm={handleBulkAction}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />
    </WorkspacePage>
  )
}

export default ConfigUsers
