import Select from "@razzoozle/web/components/Select"
import { SearchField } from "../../console/workspace"
import { useTranslation } from "react-i18next"

interface UserFilterPanelProps {
  searchTerm: string
  onSearchChange: (value: string) => void
  roleFilter: "all" | "user" | "lehrkraft" | "admin"
  onRoleFilterChange: (value: "all" | "user" | "lehrkraft" | "admin") => void
  statusFilter: "all" | "active" | "inactive"
  onStatusFilterChange: (value: "all" | "active" | "inactive") => void
}

export default function UserFilterPanel({
  searchTerm,
  onSearchChange,
  roleFilter,
  onRoleFilterChange,
  statusFilter,
  onStatusFilterChange,
}: UserFilterPanelProps) {
  const { t } = useTranslation()

  return (
    <div className="mb-3 grid grid-cols-2 gap-2 lg:flex lg:gap-3">
      <SearchField
        id="users-search"
        className="relative col-span-2 min-w-0 flex-1"
        placeholder={t("manager:users.searchPlaceholder")}
        value={searchTerm}
        onChange={onSearchChange}
      />
      <Select
        aria-label={t("manager:users.roleFilter")}
        className="min-w-0 border-2 text-sm"
        value={roleFilter}
        onChange={event => onRoleFilterChange(event.target.value as typeof roleFilter)}
      >
        <option value="all">{t("manager:users.roleAll")}</option>
        <option value="user">{t("manager:users.role.user")}</option>
        <option value="lehrkraft">{t("manager:users.role.lehrkraft")}</option>
        <option value="admin">{t("manager:users.role.admin")}</option>
      </Select>
      <Select
        aria-label={t("manager:users.statusFilter")}
        className="min-w-0 border-2 text-sm"
        value={statusFilter}
        onChange={event => onStatusFilterChange(event.target.value as typeof statusFilter)}
      >
        <option value="all">{t("manager:users.statusAll")}</option>
        <option value="active">{t("manager:users.active")}</option>
        <option value="inactive">{t("manager:users.disabledStatus")}</option>
      </Select>
    </div>
  )
}
