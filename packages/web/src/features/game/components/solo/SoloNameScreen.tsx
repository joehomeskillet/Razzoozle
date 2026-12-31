import { useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { storedNameIssues, trimWhiteSpace, USERNAME_MIN_LENGTH } from "@razzoozle/common/validators/storedName"
import Button from "@razzoozle/web/components/Button"
import { figuresFor, landscapeHeight } from "@razzoozle/web/components/landscapeFit"
import { Board } from "../../phone/Board"
import { PhoneSoloFrame } from "../../phone/solo/PhoneSoloFrame"
import { useKeyboard } from "../../phone/useKeyboard"

// ---------------------------------------------------------------------------
// Name entry screen
// ---------------------------------------------------------------------------

// The server checks the name only after the quiz, so its rule applies here too.
function parseName(value: string) {
  const name = trimWhiteSpace(value)
  return { name, errorKey: storedNameIssues(name)[0] ?? null }
}

/** What the parts of a field need, without the room the field spreads them over. */
function neededHeight(field: Element) {
  const { minHeight, paddingTop, paddingBottom, rowGap } = getComputedStyle(field)
  const parts = [...field.children] as HTMLElement[]
  return Math.max(parseFloat(minHeight) || 0, parts.reduce((sum, part) => sum + part.offsetHeight, 0) +
    Math.max(0, parts.length - 1) * (parseFloat(rowGap) || 0) + parseFloat(paddingTop) + parseFloat(paddingBottom))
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

  // As on the entry, the landscape gives way to a subject or an error that needs its place.
  const form = useRef<HTMLFormElement>(null)
  const [hasRoom, setHasRoom] = useState(true)
  // Renders again when the window or the keyboard changes the height.
  useKeyboard()
  useLayoutEffect(() => {
    const fields = form.current?.querySelector(".phone-board-fields")
    if (!fields) return
    const content = [...fields.children].reduce((sum, field) => sum + neededHeight(field), 0)
    const { innerWidth: width, innerHeight: height } = window
    // On an upright tablet the figures would push the edge of this board up.
    const tablet = width < height && figuresFor("phone", width, height) === "pair"
    setHasRoom(!tablet && content + landscapeHeight("start", "phone", "full", width, height) <= fields.clientHeight)
  })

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

  return (
    <PhoneSoloFrame>
      <form
        ref={form}
        // Native minLength validation would block onSubmit and our message.
        noValidate
        onSubmit={handleSubmit}
        className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col"
      >
        <Board
          tone="scene"
          landscape={hasRoom}
          typing
          above={
            <>
              <h1 className="phone-question mb-auto wrap-anywhere hyphens-auto">{subject}</h1>
              <p className="phone-text">
                {correcting ? t("game:solo.enterName") : hint ?? t("game:solo.play")}
              </p>
              <div className="-mx-5">
                <input
                  type="text"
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
                  enterKeyHint="go"
                  aria-invalid={errorKey !== null}
                  aria-describedby={errorKey ? "name-error" : undefined}
                  className="phone-strip w-full rounded-none border-0 border-y-2 border-ink bg-surface px-5 text-ink placeholder:text-ink-muted focus:ring-0 focus-visible:outline-3 focus-visible:-outline-offset-3"
                  style={{ outlineColor: "var(--sonne)" }}
                />
              </div>
              {errorKey && <p id="name-error" role="alert" className="pb-2 text-base font-semibold">{t(errorKey)}</p>}
            </>
          }
          below={studyAction}
          bar={
            <Button
              type="submit"
              variant={correcting ? "primary" : "stage"}
              className={correcting ? "phone-button w-full" : "phone-button w-full rounded-sm border-0 text-ink"}
            >
              {t(correcting ? "common:submit" : "game:startGame")}
            </Button>
          }
        />
      </form>
    </PhoneSoloFrame>
  )
}

export default NameScreen
