import Badge from "@razzoozle/web/components/manager/Badge"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import { ListRow } from "@razzoozle/web/features/manager/components/console"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import type { FocusTriggerEvent } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import type { ManagedUser } from "./userManagementApi"
import { Copy, Key, Power, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"

interface UserManagementRowProps {
  user: ManagedUser
  isSelected: boolean
  onToggleSelect: () => void
  isPending: boolean
  busy: boolean
  currentUsername: string | null
  onToggleActive: (user: ManagedUser, event?: FocusTriggerEvent) => void
  onCopyUser: (user: ManagedUser) => void
  onOpenResetPassword: (user: ManagedUser) => void
  onOpenDelete: (user: ManagedUser, event?: FocusTriggerEvent) => void
}

export default function UserManagementRow({
  user,
  isSelected,
  onToggleSelect,
  isPending,
  busy,
  currentUsername,
  onToggleActive,
  onCopyUser,
  onOpenResetPassword,
  onOpenDelete,
}: UserManagementRowProps) {
  const { t } = useTranslation()
  const isSelf = currentUsername != null && user.username === currentUsername
  const isBusy = isPending || busy

  const getRoleLabel = (roleValue: string) => {
    switch (roleValue) {
      case "admin":
        return t("manager:users.role.admin")
      case "lehrkraft":
        return t("manager:users.role.lehrkraft")
      case "user":
      default:
        return t("manager:users.role.user")
    }
  }

  const resetAction: ListRowAction = {
    key: "reset",
    icon: Key,
    label: t("manager:users.resetPassword"),
    disabled: isBusy,
    onClick: () => onOpenResetPassword(user),
  }

  const overflowActions: ListRowAction[] = [
    {
      key: "copy",
      icon: Copy,
      label: t("manager:users.copyUser"),
      disabled: isBusy || isSelf,
      title: isSelf
        ? t("manager:users.cannot_copy_self")
        : t("manager:users.copyUser"),
      onClick: () => onCopyUser(user),
    },
    {
      key: "toggle",
      icon: Power,
      label: user.active ? t("manager:users.disable") : t("manager:users.enable"),
      disabled: isBusy || isSelf,
      title: isSelf
        ? user.active
          ? t("manager:users.cannot_deactivate_self")
          : t("manager:users.cannot_modify_own_account")
        : undefined,
      onClick: (event) => {
        if (isSelf) return
        onToggleActive(user, event)
      },
    },
    {
      key: "delete",
      icon: Trash2,
      label: t("manager:users.delete"),
      destructive: true,
      disabled: isBusy || isSelf,
      title: isSelf ? t("manager:users.cannot_delete_self") : undefined,
      onClick: (event) => {
        if (isSelf) return
        onOpenDelete(user, event)
      },
    },
  ]

  return (
    <ListRow
      className="min-w-0"
      selected={isSelected}
      selection={
        <RowSelectionControl
          checked={isSelected}
          onChange={onToggleSelect}
          ariaLabel={t("manager:users.selectUser", { name: user.username })}
          data-testid={`user-select-${user.id}`}
        />
      }
      title={user.username}
      meta={
        <span className="flex flex-wrap items-center gap-2">
          <Badge>{getRoleLabel(user.role)}</Badge>
          <Badge tone={user.active ? "success" : "danger"}>
            {user.active ? t("manager:users.active") : t("manager:users.disabledStatus")}
          </Badge>
        </span>
      }
      actions={[resetAction]}
      overflow={<OverflowMenu actions={overflowActions} />}
    />
  )
}
