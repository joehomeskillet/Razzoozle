import { EVENTS } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import Input from "@razzoozle/web/components/Input"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { Lock } from "lucide-react"
import { type SyntheticEvent, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface Props {
  onSubmit: (_username: string, _password: string) => void
  /** The stored session is gone: say so instead of the usual greeting. */
  signedOut?: boolean
}

const ManagerPassword = ({ onSubmit, signedOut = false }: Props) => {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [usernameMissing, setUsernameMissing] = useState(false)
  const [passwordMissing, setPasswordMissing] = useState(false)
  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const { t } = useTranslation()
  const { setToken, setRole, setUsername: setStoreUsername } = useManagerStore()

  const handleSubmit = async (event: SyntheticEvent) => {
    event.preventDefault()

    if (!username || !password) {
      setUsernameMissing(!username)
      setPasswordMissing(!password)
      const firstMissing = !username ? usernameRef : passwordRef
      firstMissing.current?.focus()
      return
    }

    setIsLoading(true)
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      })

      if (!response.ok) {
        if (response.status === 401) {
          toast.error(t("manager:auth.invalidCredentials", {
            defaultValue: "Benutzername oder Passwort falsch",
          }))
        } else if (response.status === 409) {
          toast.error(t("manager:auth.sessionsFull"))
        } else {
          toast.error(t("manager:auth.error", {
            defaultValue: "Authentifizierung fehlgeschlagen",
          }))
        }
        setIsLoading(false)
        return
      }

      const data = await response.json() as { token: string; role: "admin" | "user"; username: string }
      setToken(data.token)
      setRole(data.role)
      setStoreUsername(data.username)

      // Call the provided callback for further routing
      onSubmit(username, password)
    } catch (error) {
      console.error("Login error:", error)
      toast.error(t("manager:auth.networkError", {
        defaultValue: "Verbindungsfehler",
      }))
    } finally {
      setIsLoading(false)
    }
  }

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
  })

  return (
    <div className="z-10 w-full max-w-80 animate-console-enter">
      <Card>
        <div className="flex items-center gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-theme)] bg-accent-tint text-[var(--color-primary)]">
            <Lock className="size-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[color:var(--color-field-ink)]">
              {t("manager:auth.title")}
            </h1>
            {signedOut ? (
              <p role="alert" className="text-sm font-semibold text-field-ink">
                {t("manager:auth.signedOut")}
              </p>
            ) : (
              <p className="text-sm text-[color:var(--color-field-ink)]/60">
                {t("manager:auth.subtitle")}
              </p>
            )}
          </div>
        </div>

        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="manager-username" className="sr-only">
              {t("manager:auth.usernameLabel")}
            </label>
            <Input
              ref={usernameRef}
              data-testid="login-username"
              id="manager-username"
              name="username"
              type="text"
              autoComplete="username"
              autoFocus
              className="w-full"
              aria-invalid={usernameMissing || undefined}
              aria-describedby={usernameMissing ? "manager-login-error" : undefined}
              onChange={(e) => {
                setUsername(e.target.value)
                setUsernameMissing(false)
              }}
              placeholder={t("manager:auth.usernamePlaceholder", {
                defaultValue: "Benutzername",
              })}
              disabled={isLoading}
              value={username}
            />
          </div>

          <div>
            <label htmlFor="manager-password" className="sr-only">
              {t("manager:auth.passwordLabel")}
            </label>
            <Input
              ref={passwordRef}
              data-testid="login-password"
              id="manager-password"
              name="password"
              type="password"
              autoComplete="current-password"
              className="w-full"
              aria-invalid={passwordMissing || undefined}
              aria-describedby={passwordMissing ? "manager-login-error" : undefined}
              onChange={(e) => {
                setPassword(e.target.value)
                setPasswordMissing(false)
              }}
              placeholder={t("manager:passwordPlaceholder")}
              disabled={isLoading}
              value={password}
            />
          </div>

          {(usernameMissing || passwordMissing) && (
            <p id="manager-login-error" role="alert" className="text-sm text-status-offline-text">
              {t("manager:auth.invalidInput")}
            </p>
          )}

          <Button
            data-testid="login-submit"
            className="mt-4 w-full"
            type="submit"
            disabled={isLoading}
          >
            {isLoading
              ? t("common:loading", { defaultValue: "Wird geladen…" })
              : t("common:submit")}
          </Button>
        </form>
      </Card>
    </div>
  )
}

export default ManagerPassword
