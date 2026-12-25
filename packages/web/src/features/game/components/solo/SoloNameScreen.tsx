import { motion, useReducedMotion } from "motion/react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { storedNameValidator } from "@razzoozle/common/validators/auth"
import Button from "@razzoozle/web/components/Button"

// ---------------------------------------------------------------------------
// Name entry screen
// ---------------------------------------------------------------------------

const USERNAME_MIN_LENGTH = 4

// The server checks the name only after the quiz, so its rule applies here too.
const nameValidator = storedNameValidator.refine(
  (name) => name.length >= USERNAME_MIN_LENGTH,
  "errors:auth.usernameTooShort",
)

const fieldErrorKey = (value: string): string | null =>
  nameValidator.safeParse(value).error?.issues[0].message ?? null

interface NameScreenProps {
  subject: string
  /** Stored name the server refuses. The quiz is over, only the score waits. */
  invalidName?: string
  onStart: (name: string) => void
}

const NameScreen = ({ subject, invalidName, onStart }: NameScreenProps) => {
  const correcting = invalidName !== undefined
  const [name, setName] = useState(invalidName ?? "")
  const [errorKey, setErrorKey] = useState(correcting ? fieldErrorKey(invalidName) : null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { t } = useTranslation()
  const reduced = useReducedMotion() ?? false

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const parsed = nameValidator.safeParse(name)
    if (!parsed.success) {
      setErrorKey(parsed.error.issues[0].message)
      inputRef.current?.focus()
      return
    }
    setErrorKey(null)
    onStart(parsed.data)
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
          {t(correcting ? "game:solo.enterName" : "game:solo.play")}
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
            {t(correcting ? "common:submit" : "game:startGame")}
          </Button>
        </form>
      </motion.div>
    </section>
  )
}

export default NameScreen
