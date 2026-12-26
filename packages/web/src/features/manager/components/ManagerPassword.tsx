import { EVENTS } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { CircleAlert, Eye, EyeOff } from "lucide-react"
import { type SyntheticEvent, useEffect, useRef, useState } from "react"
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
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState("")
  const invalidCredentials = error === "manager:auth.invalidCredentials"
  const [usernameMissing, setUsernameMissing] = useState(false)
  const [passwordMissing, setPasswordMissing] = useState(false)
  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const { t } = useTranslation()
  const { setToken, setRole, setUsername: setStoreUsername } = useManagerStore()

  useEffect(() => {
    // In a shorter window, a focused field hides header and footer (data-compact).
    if (window.matchMedia?.("(pointer: fine) and (min-height: 525px)").matches) usernameRef.current?.focus()
  }, [])

  const handleSubmit = async (event: SyntheticEvent) => {
    event.preventDefault()
    if (isLoading) return
    setError("")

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
        if (response.status === 409) {
          setError("manager:auth.sessionsFull")
        } else {
          setError(response.status === 401 ? "manager:auth.invalidCredentials" : "manager:auth.error")
        }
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
      setError("manager:auth.networkError")
    } finally {
      setIsLoading(false)
    }
  }

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
  })

  return (
    <form className="entry-login" onSubmit={handleSubmit}>
      <h1 className="entry-heading">{t("common:entry.teachers")}</h1>
      {signedOut && (
        <p role="alert" className="text-sm font-semibold">
          {t("manager:auth.signedOut")}
        </p>
      )}
      <label htmlFor="manager-username">{t("manager:auth.usernameLabel")}</label>
      <Input
        className="text-lg"
        ref={usernameRef}
        data-testid="login-username"
        id="manager-username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        aria-invalid={usernameMissing || invalidCredentials || undefined}
        aria-describedby={usernameMissing || invalidCredentials ? "manager-login-error" : undefined}
        onChange={(e) => {
          setUsername(e.target.value)
          setUsernameMissing(false)
          setError("")
        }}
        disabled={isLoading}
        value={username}
      />
      <label htmlFor="manager-password">{t("manager:auth.passwordLabel")}</label>
      <div className="relative">
        <Input
          className="text-lg"
          ref={passwordRef}
          data-testid="login-password"
          id="manager-password"
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={passwordMissing || invalidCredentials || undefined}
          aria-describedby={passwordMissing || invalidCredentials ? "manager-login-error" : undefined}
          onChange={(e) => {
            setPassword(e.target.value)
            setPasswordMissing(false)
            setError("")
          }}
          disabled={isLoading}
          value={password}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="entry-reveal"
          aria-label={t(showPassword ? "manager:auth.hidePassword" : "manager:auth.showPassword")}
          disabled={isLoading}
          onClick={() => setShowPassword(!showPassword)}
        >
          {showPassword ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
      </div>

      {(usernameMissing || passwordMissing || error) && (
        <p id="manager-login-error" role="alert" className="entry-error">
          <CircleAlert aria-hidden />{t(error || "manager:auth.invalidInput")}
        </p>
      )}

      <Button
        data-testid="login-submit"
        className="entry-send"
        type="submit"
        disabled={isLoading}
        aria-busy={isLoading}
      >
        {isLoading ? t("common:loading") : t("manager:auth.signIn")}
      </Button>
    </form>
  )
}

export default ManagerPassword
