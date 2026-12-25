import { playerNameScalarLength } from "@razzoozle/common/validators/auth"
import { motion, useReducedMotion } from "motion/react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"

// ---------------------------------------------------------------------------
// Name entry screen
// ---------------------------------------------------------------------------

const USERNAME_MIN_LENGTH = 2

function fieldErrorKey(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed.length === 0) return "game:usernameRequired"
  if (playerNameScalarLength(trimmed) < USERNAME_MIN_LENGTH) {
    return "errors:auth.usernameTooShort"
  }
  return null
}

interface NameScreenProps {
  subject: string
  onStart: (name: string) => void
}

const NameScreen = ({ subject, onStart }: NameScreenProps) => {
  const [name, setName] = useState("")
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { t } = useTranslation()
  const reduced = useReducedMotion() ?? false

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const validationError = fieldErrorKey(name)
    if (validationError) {
      setErrorKey(validationError)
      inputRef.current?.focus()
      return
    }
    setErrorKey(null)
    onStart(name.trim() || "Anonym")
  }

  const handleBlur = () => {
    const validationError = fieldErrorKey(name)
    if (validationError) {
      setErrorKey(validationError)
    }
  }

  const handleInputChange = (value: string) => {
    setName(value)
    if (errorKey) {
      setErrorKey(fieldErrorKey(value))
    }
  }

  return (
    <section className="relative flex min-h-dvh flex-col items-center justify-center">
      <motion.div
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={
          reduced
            ? { duration: 0.3 }
            : { type: "spring", stiffness: 300, damping: 30 }
        }
        className="relative z-10 mx-auto w-full max-w-md rounded-3xl border border-[var(--border-hairline)] bg-white p-10 shadow-lg"
      >
        <h1 className="mb-2 text-center text-4xl font-bold text-[color:var(--color-field-ink)]">
          {subject}
        </h1>
        <p className="mb-6 text-center text-lg text-[color:var(--color-field-ink)]/70">
          {t("game:solo.play")}
        </p>

        <form
          // Native minLength validation would block onSubmit and our message.
          noValidate
          onSubmit={handleSubmit}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-2">
            <input
              type="text"
              minLength={USERNAME_MIN_LENGTH}
              maxLength={40}
              ref={inputRef}
              value={name}
              onChange={(e) => handleInputChange(e.target.value)}
              onBlur={handleBlur}
              placeholder={t("game:solo.enterName")}
              autoFocus
              autoComplete="off"
              aria-invalid={errorKey !== null}
              aria-describedby={errorKey ? "name-error" : undefined}
              className="w-full bg-gray-50 border-2 border-[var(--border-hairline)] text-[color:var(--color-field-ink)] placeholder-gray-500 focus:bg-white focus:border-primary focus:ring-4 focus:ring-primary/30 transition-all duration-300 rounded-2xl px-6 py-4 text-2xl text-center font-bold outline-none"
            />
            {errorKey && (
              <p id="name-error" className="text-sm font-medium text-status-offline-text">
                {t(errorKey)}
              </p>
            )}
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
          >
            {t("game:startGame")}
          </Button>
        </form>
      </motion.div>
    </section>
  )
}

export default NameScreen
