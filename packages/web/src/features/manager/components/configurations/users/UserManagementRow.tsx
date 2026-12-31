import { StatusMark, WorkspaceRow } from "../../console/workspace"
import type { ManagedUser } from "./userManagementApi"
import { useTranslation } from "react-i18next"

interface UserManagementRowProps {
  user: ManagedUser
  isSelected: boolean
  isSelf: boolean
  multiple: boolean
  onSelect: (trigger: HTMLButtonElement) => void
}

export default function UserManagementRow({
  user,
  isSelected,
  isSelf,
  multiple,
  onSelect,
}: UserManagementRowProps) {
  const { t } = useTranslation()
  const initials = user.username.split(/[-_.\s]+/).filter(Boolean).slice(0, 2)
    .map(part => Array.from(part)[0]).join("").toUpperCase()
  const role = user.role === "admin" || user.role === "lehrkraft" ? user.role : "user"

  return (
    <WorkspaceRow
      person
      title={user.username}
      cover={
        <span
          data-testid={`user-select-${user.id}`}
          aria-hidden
          className="flex size-10 items-center justify-center overflow-hidden rounded-full bg-surface-3 text-sm font-semibold text-ink"
        >
          {initials}
        </span>
      }
      meta={
        <>
          {t(`manager:users.role.${role}`)}
          {isSelf && <> · {t("manager:users.myAccount")}</>}
        </>
      }
      mark={<StatusMark>{user.active ? t("manager:users.active") : t("manager:users.disabledStatus")}</StatusMark>}
      selected={isSelected}
      multiple={multiple}
      disabled={multiple && isSelf}
      onSelect={onSelect}
    />
  )
}
