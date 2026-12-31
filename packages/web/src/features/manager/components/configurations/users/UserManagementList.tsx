import Loader from "@razzoozle/web/components/Loader"
import { duoPeek } from "@razzoozle/web/features/characters/art/duo"
import { EmptyState, StatusMark, WorkspaceDetail, WorkspaceList, WorkspaceSplit } from "../../console/workspace"
import type { FocusTriggerEvent } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import type { ManagedUser } from "./userManagementApi"
import UserManagementRow from "./UserManagementRow"
import { CircleAlert, Copy, Key, Lock, LockOpen, Trash2, Users as UsersIcon } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface UserManagementListProps {
  loading: boolean
  onRetryLoad?: () => void
  hasAnyUsers: boolean
  filteredUsers: ManagedUser[]
  children: ReactNode
  multiple: boolean
  selectedUsers: ManagedUser[]
  onEndSelection: () => void
  onResetFilters: () => void
  selection: { isSelected: (id: number) => boolean; toggle: (id: number) => void }
  busy: boolean
  currentUsername: string | null
  onToggleActive: (user: ManagedUser, event?: FocusTriggerEvent) => void
  onCopyUser: (user: ManagedUser) => void
  onOpenResetPassword: (user: ManagedUser) => void
  onOpenDelete: (user: ManagedUser, event?: FocusTriggerEvent) => void
}

export default function UserManagementList({
  loading,
  onRetryLoad,
  hasAnyUsers,
  filteredUsers,
  children,
  multiple,
  selectedUsers,
  onEndSelection,
  onResetFilters,
  selection,
  busy,
  currentUsername,
  onToggleActive,
  onCopyUser,
  onOpenResetPassword,
  onOpenDelete,
}: UserManagementListProps) {
  const { t, i18n } = useTranslation()
  const [activeId, setActiveId] = useState<number | null>(null)
  const user = activeId === null ? filteredUsers[0] : filteredUsers.find(item => item.id === activeId)
  // Let the sheet close before the desktop details fall back to another account.
  useEffect(() => {
    if (!user) setActiveId(null)
  }, [user])
  const self = user?.username === currentUsername
  const role = user?.role === "admin" || user?.role === "lehrkraft" ? user.role : "user"

  const detail = loading || onRetryLoad ? null : multiple ? (
    <WorkspaceDetail
      title={t("manager:bulk.selected", { count: selectedUsers.length })}
      meta={t("manager:users.selectionHint")}
      secondary={[{ label: t("manager:users.endSelection"), onClick: onEndSelection }]}
    >
      <ul className="list-inside list-disc">
        {selectedUsers.slice(0, 5).map(item => <li key={item.id}>{item.username}</li>)}
      </ul>
      {selectedUsers.length > 5 && t("manager:bulk.andNMore", { count: selectedUsers.length - 5 })}
    </WorkspaceDetail>
  ) : user ? (
    <WorkspaceDetail
      title={user.username}
      eyebrow={t("manager:users.account")}
      meta={self ? t("manager:users.myAccount") : t(`manager:users.role.${role}`)}
      figure={duoPeek}
      facts={[
        { label: t("manager:users.status"), value: <StatusMark>{user.active ? t("manager:users.active") : t("manager:users.disabledStatus")}</StatusMark> },
        { label: t("manager:users.roleLabel"), value: t(`manager:users.role.${role}`) },
        {
          label: t("manager:users.createdAt"),
          value: new Date(user.created_at).toLocaleDateString(i18n.language, { day: "numeric", month: "short", year: "numeric" }),
        },
      ]}
      secondary={[
        { label: t("manager:users.resetPassword"), icon: Key, disabled: busy, onClick: () => onOpenResetPassword(user) },
        { label: t("manager:users.copyUser"), icon: Copy, disabled: busy || self, onClick: () => onCopyUser(user) },
        {
          label: user.active ? t("manager:users.disable") : t("manager:users.enable"),
          icon: user.active ? Lock : LockOpen,
          disabled: busy || self,
          onClick: currentTarget => onToggleActive(user, { currentTarget }),
        },
      ]}
      danger={{
        label: t("manager:users.delete"), icon: Trash2, disabled: busy || self,
        onClick: currentTarget => onOpenDelete(user, { currentTarget }),
      }}
    >
      {self && <p className="text-ink-subtle">{t("manager:users.cannot_modify_own_account")}</p>}
    </WorkspaceDetail>
  ) : null

  return (
    <WorkspaceSplit
      sheetTitle={t("manager:users.details")}
      detailKey={multiple ? "multiple" : user?.id}
      // The portal moves into the sheet outside Radix's React subtree. A press here is inside.
      detail={detail && <div onPointerDown={event => event.stopPropagation()}>{detail}</div>}
    >
      {openDetail => (
        <>
          {children}
          {loading ? (
            <div className="flex justify-center"><Loader className="h-16" /></div>
          ) : onRetryLoad ? (
            <EmptyState
              className="rounded-theme bg-status-offline-bg"
              icon={CircleAlert}
              headline={t("manager:users.loadFailed")}
              action={{ label: t("common:offlinePage.retry"), onClick: onRetryLoad }}
            />
          ) : !filteredUsers.length ? (
            <EmptyState
              icon={UsersIcon}
              headline={hasAnyUsers ? t("manager:users.noMatchesHeadline") : t("manager:users.emptyHeadline")}
              hint={hasAnyUsers ? t("manager:users.noMatches") : t("manager:users.empty")}
              action={hasAnyUsers ? { label: t("manager:classes.resetFilters"), onClick: onResetFilters } : undefined}
            />
          ) : (
            <WorkspaceList label={t("manager:users.title")}>
              {/* The SelectionBar lives in ConfigUsers (above). */}
              {filteredUsers.map(item => (
                <UserManagementRow
                  key={item.id}
                  user={item}
                  multiple={multiple}
                  isSelf={item.username === currentUsername}
                  isSelected={multiple ? selection.isSelected(item.id) : user?.id === item.id}
                  onSelect={trigger => {
                    if (multiple) {
                      if (item.username !== currentUsername) selection.toggle(item.id)
                      return
                    }
                    setActiveId(item.id)
                    openDetail(trigger)
                  }}
                />
              ))}
            </WorkspaceList>
          )}
        </>
      )}
    </WorkspaceSplit>
  )
}
