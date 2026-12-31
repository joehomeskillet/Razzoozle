import Background from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import { FigureScene } from "@razzoozle/web/components/FigureScene"
import type { ErrorVariant } from "@razzoozle/web/components/ErrorPage"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import { ChevronDown } from "lucide-react"
import {
  useEffect,
  useId,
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
  backTo?: "/" | "/manager"
}

const AnimatedErrorPage = ({
  variant,
  title,
  description,
  detail,
  onBack,
  backTo = "/",
}: Props) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const figures = useCharactersOn("notice")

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

  const handleBack = () => {
    if (onBack) {
      onBack()
      return
    }
    navigate({ to: backTo })
  }

  return (
    <Background scrollable>
      {/* Region semantics live on the inner <section>, see aria-labelledby below. */}
      <div className="w-full max-w-md text-scene-fg">
        <section
          data-testid="error-page"
          aria-labelledby={headingId}
          className="flex w-full flex-col gap-4"
        >
          {figures !== "off" && (
            <div className="relative -mt-10 h-48 [@media(height<34rem)]:hidden">
              <FigureScene figures="duo" question={variant === "notFound" || variant === "client"} />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <h1
              id={headingId}
              ref={headingRef}
              tabIndex={-1}
              className="text-3xl font-bold wrap-anywhere outline-none"
            >
              {resolvedTitle}
            </h1>
            {resolvedDescription && (
              <p className="text-lg font-medium">{resolvedDescription}</p>
            )}
          </div>

          {detail && (
            <div className="w-full">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDetailOpen((v) => !v)}
                aria-expanded={detailOpen}
                aria-controls={detailId}
                className="px-0 text-scene-fg hover:bg-transparent active:bg-transparent"
              >
                <ChevronDown
                  aria-hidden
                  className={clsx(
                    "size-4 transition-transform",
                    detailOpen && "rotate-180",
                  )}
                />
                {t(detailOpen ? "common:collapse" : "common:expand")}
              </Button>
              {detailOpen && (
                <pre
                  id={detailId}
                  className="mt-2 max-h-48 overflow-auto rounded-sm border-2 border-ink bg-surface px-3 py-2 font-mono text-base break-words whitespace-pre-wrap text-ink"
                >
                  {detail}
                </pre>
              )}
            </div>
          )}

          <Button size="lg" onClick={handleBack}>
            {backTo === "/manager" ? t("common:entry.teachers") : t(["errors:back", "common:home"])}
          </Button>
        </section>
      </div>
    </Background>
  )
}

export default AnimatedErrorPage
