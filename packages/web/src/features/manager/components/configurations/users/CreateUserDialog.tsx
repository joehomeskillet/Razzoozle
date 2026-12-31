import { dialogLabel } from "../../console/formStyles"
import { PASSWORD_MIN_LENGTH } from "@razzoozle/common/validators/auth"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import type { SyntheticEvent } from "react"

interface CreateUserDialogProps {
  isOpen: boolean
  onClose: () => void
  username: string
  usernameTaken?: boolean
  onUsernameChange: (value: string) => void
  password: string
  onPasswordChange: (value: string) => void
  role: "user" | "admin" | "lehrkraft"
  onRoleChange: (value: "user" | "admin" | "lehrkraft") => void
  creating: boolean
  copySourceId: number | null
  onSubmit: (e: SyntheticEvent) => void
}

export default function CreateUserDialog({
  isOpen,
  onClose,
  username,
  usernameTaken,
  onUsernameChange,
  password,
  onPasswordChange,
  role,
  onRoleChange,
  creating,
  copySourceId,
  onSubmit,
}: CreateUserDialogProps) {
  const { t } = useTranslation()
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const usernameInput = useRef<HTMLInputElement>(null)
  const title = copySourceId
    ? t("manager:users.copyUser")
    : t("manager:users.createTitle")
  const formId = "create-user-form"

  useEffect(() => {
    if (!isOpen) return

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    return () => {
      const previousFocus = previousFocusRef.current
      previousFocusRef.current = null

      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [isOpen])

  useEffect(() => {
    if (isOpen && usernameTaken && !creating) usernameInput.current?.focus()
  }, [isOpen, usernameTaken, creating])

  return (
    <DialogPanel
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      titleId="create-user-dialog-title"
      title={title}
      size="m"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={creating}>
            {creating
              ? t("common:saving")
              : copySourceId
                ? t("manager:users.copyUser")
                : t("manager:users.create")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} className="mt-2 flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-user-username"
              className={dialogLabel}
            >
              {t("manager:users.usernameLabel")}
            </label>
            <Input
              ref={usernameInput}
              id="create-user-username"
              type="text"
              autoComplete="username"
              value={username}
              aria-invalid={usernameTaken || undefined}
              aria-describedby={usernameTaken ? "create-user-name-error" : undefined}
              disabled={creating}
              onChange={(e) => onUsernameChange(e.target.value)}
              placeholder={t("manager:users.usernamePlaceholder")}
              className="w-full"
              required
            />
            {usernameTaken && (
              <p id="create-user-name-error" role="alert" className="mt-1 text-sm text-status-offline-text">
                {t("manager:users.usernameTaken")}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="create-user-password"
              className={dialogLabel}
            >
              {t("manager:users.passwordLabel")}
            </label>
            <Input
              id="create-user-password"
              type="password"
              autoComplete="new-password"
              value={password}
              disabled={creating}
              onChange={(e) => onPasswordChange(e.target.value)}
              placeholder={t("manager:users.passwordPlaceholder")}
              className="w-full"
              minLength={PASSWORD_MIN_LENGTH}
              required
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="create-user-role"
            className={dialogLabel}
          >
            {t("manager:users.roleLabel")}
          </label>
          <Select
            id="create-user-role"
            disabled={creating}
            className="sm:w-full"
            value={role}
            onChange={(e) =>
              onRoleChange(e.target.value as "user" | "admin" | "lehrkraft")
            }
          >
            <option value="user">{t("manager:users.role.user")}</option>
            <option value="lehrkraft">
              {t("manager:users.role.lehrkraft")}
            </option>
            <option value="admin">{t("manager:users.role.admin")}</option>
          </Select>
        </div>
      </form>
    </DialogPanel>
  )
}
