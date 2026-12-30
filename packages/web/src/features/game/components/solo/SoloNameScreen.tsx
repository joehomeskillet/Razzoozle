import { motion, useReducedMotion } from "motion/react"
import { useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { storedNameIssues, trimWhiteSpace, USERNAME_MIN_LENGTH } from "@razzoozle/common/validators/storedName"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import { landscapeHeight, useLandscapeFit } from "@razzoozle/web/components/landscapeFit"

// ---------------------------------------------------------------------------
// Name entry screen
// ---------------------------------------------------------------------------

// The server checks the name only after the quiz, so its rule applies here too.
function parseName(value: string) {
  const name = trimWhiteSpace(value)
  return { name, errorKey: storedNameIssues(name)[0] ?? null }
}

interface NameScreenProps {
  subject: string
  hint?: string
  studyAction?: React.ReactNode
  /** Stored name the server refuses. The quiz is over, only the score waits. */
  invalidName?: string
  onStart: (name: string) => void
}

const NameScreen = ({ subject, hint, studyAction, invalidName, onStart }: NameScreenProps) => {
  const correcting = invalidName !== undefined
  const [name, setName] = useState(invalidName ?? "")
  const [errorKey, setErrorKey] = useState(correcting ? parseName(invalidName).errorKey : null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { t } = useTranslation()
  const reduced = useReducedMotion() ?? false

  // As on the entry, the landscape gives way to a card that needs its place.
  const card = useRef<HTMLDivElement>(null)
  const [hasRoom, setHasRoom] = useState(true)
  useLandscapeFit(hasRoom ? "full" : "none")
  useLayoutEffect(() => {
    const node = card.current
    if (!node) return
    // 48 px: the padding around the card.
    const resize = () => setHasRoom(
      node.offsetHeight + 48 + landscapeHeight("start", "phone", "full", window.innerWidth, window.innerHeight) <= window.innerHeight,
    )
    resize()
    // Without an observer the card is still measured, and again when an error line comes or goes.
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(resize)
    observer?.observe(node)
    window.addEventListener("resize", resize)
    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", resize)
    }
  }, [errorKey])

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const parsed = parseName(name)
    if (parsed.errorKey) {
      setErrorKey(parsed.errorKey)
      inputRef.current?.focus()
      return
    }
    setErrorKey(null)
    onStart(parsed.name)
  }

  const handleBlur = () => {
    const parsed = parseName(name)
    if (parsed.name) setErrorKey(parsed.errorKey)
  }

  const handleInputChange = (value: string) => {
    setName(value)
    if (errorKey) {
      setErrorKey(parseName(value).errorKey)
    }
  }

  // The scrolling part ends above the landscape, so the card never slides over it.
  return (
    <section className="relative flex h-dvh flex-col pb-[var(--landscape-h,0px)]">
      <div className="flex min-h-0 flex-1 touch-pan-y touch-pinch-zoom flex-col overflow-y-auto px-4 py-6">
        <motion.div
          ref={card}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={
            reduced
              ? { duration: 0.3 }
              : { type: "spring", stiffness: 300, damping: 30 }
          }
          className="relative z-10 m-auto w-full max-w-md shrink-0 rounded-theme border border-hairline bg-surface p-4 shadow-flat sm:p-8"
        >
          <h1 className="mb-2 max-w-full text-center text-3xl font-bold text-balance wrap-anywhere hyphens-auto text-field-ink sm:text-4xl">
            {subject}
          </h1>
          <p className="mb-6 text-center text-lg text-field-ink/70">
            {correcting ? t("game:solo.enterName") : hint ?? t("game:solo.play")}
          </p>

          <form
            // Native minLength validation would block onSubmit and our message.
            noValidate
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-2">
              <Input
                minLength={USERNAME_MIN_LENGTH}
                maxLength={40}
                ref={inputRef}
                value={name}
                onChange={(e) => handleInputChange(e.target.value)}
                onBlur={handleBlur}
                aria-label={t("game:solo.enterName")}
                placeholder={t("game:solo.enterName")}
                autoFocus
                autoComplete="off"
                aria-invalid={errorKey !== null}
                aria-describedby={errorKey ? "name-error" : undefined}
                className="w-full py-3 text-center text-lg placeholder:text-field-ink/70"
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
            {studyAction}
          </form>
        </motion.div>
      </div>
    </section>
  )
}

export default NameScreen
