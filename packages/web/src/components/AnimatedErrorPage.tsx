import Background from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import {
  type ErrorVariant,
  pickQuote,
} from "@razzoozle/web/components/errorQuotes"
import { useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import { ChevronDown, Ghost, ServerCrash, Unplug, Bug } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import {
  type ReactElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"

type Props = {
  variant: ErrorVariant
  // Optional framing overrides. When omitted, both are sourced from i18n via the
  // per-variant framing keys (errors:<variant>.{title,description}). Existing
  // callers that pass explicit strings keep working unchanged.
  title?: string
  description?: string
  // Technical text (e.g. error.message). Rendered DEZENT, behind a collapsible
  // — never as a dominant raw stacktrace.
  detail?: string
  // Custom back handler. When omitted, the button navigates to "/".
  onBack?: () => void
}

/** Three runs, then the page rests. */
const REPEAT = 2

// ─────────────────────────────────────────────────────────────────────────────
// 404 — a ghost that floats. No letters around it: fading, they cannot be read.
// ─────────────────────────────────────────────────────────────────────────────
const NotFoundAnim = ({ reduced }: { reduced: boolean }) => {
  if (reduced) {
    return (
      <div className="relative h-28 w-full" aria-hidden>
        <Ghost className="absolute top-1/2 left-1/2 size-14 -translate-x-1/2 -translate-y-1/2 text-primary-readable opacity-80" />
      </div>
    )
  }

  return (
    <div className="relative h-28 w-full overflow-hidden" aria-hidden>
      <motion.div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        animate={{ y: [0, -8, 0], rotate: [0, -3, 3, 0] }}
        transition={{ duration: 4, repeat: REPEAT, ease: "easeInOut" }}
      >
        <Ghost className="size-14 text-primary-readable" />
      </motion.div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// 4xx — "du hast (sanft) was kaputtgemacht": a wobbling, confused glitch.
// ─────────────────────────────────────────────────────────────────────────────
const ClientAnim = ({ reduced }: { reduced: boolean }) => {
  if (reduced) {
    return (
      <div className="relative h-28 w-full" aria-hidden>
        <Unplug className="absolute top-1/2 left-1/2 size-14 -translate-x-1/2 -translate-y-1/2 text-brand-accent opacity-90" />
      </div>
    )
  }

  return (
    <div className="relative h-28 w-full" aria-hidden>
      <motion.div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        animate={{
          rotate: [0, -8, 8, -5, 6, 0],
          x: [0, -3, 4, -2, 0],
          scale: [1, 1.04, 0.97, 1.02, 1],
        }}
        transition={{
          duration: 2.4,
          repeat: REPEAT,
          ease: "easeInOut",
        }}
      >
        <Unplug className="size-14 text-brand-accent" />
      </motion.div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// 5xx — "Kernel Panic": flicker plus a short shake.
// ─────────────────────────────────────────────────────────────────────────────
const ServerAnim = ({ reduced }: { reduced: boolean }) => {
  if (reduced) {
    return (
      <div className="relative h-28 w-full" aria-hidden>
        <ServerCrash className="absolute top-1/2 left-1/2 size-14 -translate-x-1/2 -translate-y-1/2 text-state-wrong opacity-90" />
      </div>
    )
  }

  return (
    <div className="relative h-28 w-full overflow-hidden" aria-hidden>
      <motion.div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        animate={{
          x: [0, -2, 3, -3, 2, 0],
          y: [0, 1, -2, 2, -1, 0],
          opacity: [1, 0.75, 1, 0.85, 1],
        }}
        transition={{
          duration: 0.35,
          repeat: REPEAT,
          repeatDelay: 1.2,
          ease: "easeInOut",
        }}
      >
        <ServerCrash className="size-14 text-state-wrong" />
      </motion.div>
    </div>
  )
}

const GenericAnim = ({ reduced }: { reduced: boolean }) => {
  if (reduced) {
    return (
      <div className="relative h-28 w-full" aria-hidden>
        <Bug className="absolute top-1/2 left-1/2 size-14 -translate-x-1/2 -translate-y-1/2 text-primary-readable opacity-90" />
      </div>
    )
  }

  return (
    <div className="relative h-28 w-full" aria-hidden>
      <motion.div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        animate={{ rotate: [0, 12, -12, 0], y: [0, -6, 0] }}
        transition={{ duration: 3, repeat: REPEAT, ease: "easeInOut" }}
      >
        <Bug className="size-14 text-primary-readable" />
      </motion.div>
    </div>
  )
}

const ANIMS: Record<
  ErrorVariant,
  (props: { reduced: boolean }) => ReactElement
> = {
  notFound: NotFoundAnim,
  client: ClientAnim,
  server: ServerAnim,
  generic: GenericAnim,
}

const AnimatedErrorPage = ({
  variant,
  title,
  description,
  detail,
  onBack,
}: Props) => {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const reduced = useReducedMotion() ?? false

  const language = i18n.language || i18n.resolvedLanguage
  const baseLanguage = language?.split("-")[0]
  const hasQuotes = Boolean(
    (language && i18n.hasResourceBundle?.(language, "errors")) ||
      (baseLanguage && i18n.hasResourceBundle?.(baseLanguage, "errors")),
  )
  // Pick the quote once per mount (and again if locale/quotes load later).
  // Sourced from i18n (active language) via pickQuote; hidden if missing.
  const quote = useMemo(() => pickQuote(variant), [variant, language, hasQuotes])

  // Framing (title/description): explicit props win; otherwise fall back to the
  // per-variant i18n framing keys and startup `common` fallbacks if `errors` is absent.
  const resolvedTitle = title ?? t([`errors:${variant}.title`, "common:networkError"])
  const resolvedDescription =
    description ?? t([`errors:${variant}.description`, "common:bootFailure"])

  const headingRef = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const detailId = useId()
  const [detailOpen, setDetailOpen] = useState(false)

  // Move focus to the heading on mount so screen-reader / keyboard users land
  // on the error context immediately.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const Anim = ANIMS[variant] ?? GenericAnim

  const handleBack = () => {
    if (onBack) {
      onBack()
      return
    }
    navigate({ to: "/" })
  }

  return (
    <Background scrollable>
      {/* Region semantics live on the inner <section> (Card takes no role
          props); see aria-labelledby below. */}
      <Card className="max-w-md items-center gap-4 text-center">
        <section
          data-testid="error-page"
          aria-labelledby={headingId}
          className="flex w-full flex-col items-center gap-4"
        >
          <Anim reduced={reduced} />

          <div className="flex flex-col gap-1">
            <h1
              id={headingId}
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-bold text-balance text-field-ink outline-none"
            >
              {resolvedTitle}
            </h1>
            {resolvedDescription && (
              <p className="text-base text-field-ink/70">{resolvedDescription}</p>
            )}
          </div>

          {quote && (
            <p className="text-base font-medium text-balance text-field-ink/70">
              {quote}
            </p>
          )}

          {detail && (
            <div className="w-full">
              <button
                type="button"
                onClick={() => setDetailOpen((v) => !v)}
                aria-expanded={detailOpen}
                aria-controls={detailId}
                className="mx-auto flex min-h-11 items-center gap-1 rounded-lg px-3 text-base text-field-ink/70 transition-colors hover:text-field-ink"
              >
                <ChevronDown
                  className={clsx(
                    "size-4 transition-transform",
                    detailOpen && "rotate-180",
                  )}
                />
                {t(detailOpen ? "common:collapse" : "common:expand")}
              </button>
              {detailOpen && (
                <pre
                  id={detailId}
                  className="mt-2 max-h-48 overflow-auto rounded-lg bg-field-cream px-3 py-2 text-left font-mono text-base break-words whitespace-pre-wrap text-field-ink/70"
                >
                  {detail}
                </pre>
              )}
            </div>
          )}

          <Button size="lg" onClick={handleBack}>
            {t(["errors:back", "common:home"])}
          </Button>
        </section>
      </Card>
    </Background>
  )
}

export default AnimatedErrorPage
