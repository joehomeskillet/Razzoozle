import Button from "@razzoozle/web/components/Button"
import Markdown from "@razzoozle/web/components/Markdown"
import clsx from "clsx"
import { ChevronLeft, ChevronRight, CheckCircle } from "lucide-react"
import { Fragment, useEffect, useRef, useState, type MouseEvent } from "react"
import { useTranslation } from "react-i18next"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"

export interface MicroLessonSlide {
  id: string
  title: string
  content: string
  type: "text" | "image" | "video"
  mediaUrl?: string
}

export interface MicroLessonViewerProps {
  slides: MicroLessonSlide[]
  onComplete?: () => void
  disabled?: boolean
  testIdPrefix?: string
  className?: string
}

export function MicroLessonViewer({
  slides,
  onComplete,
  disabled = false,
  testIdPrefix = "",
  className,
}: MicroLessonViewerProps) {
  const { t } = useTranslation()
  const player = useGameAudience() === "player"
  const [currentIndex, setCurrentIndex] = useState(0)

  const currentSlide = slides[currentIndex]
  const isFirst = currentIndex === 0
  const isLast = currentIndex === slides.length - 1

  // A new slide starts at its top, and the focus makes screen readers read it.
  const headerRef = useRef<HTMLDivElement>(null)
  const slideRef = useRef<HTMLDivElement>(null)
  const shownIndex = useRef(currentIndex)
  useEffect(() => {
    if (shownIndex.current === currentIndex) return
    shownIndex.current = currentIndex
    slideRef.current?.focus({ preventScroll: true })
    headerRef.current?.scrollIntoView?.({ block: "nearest" })
  }, [currentIndex])

  const lastNext = useRef(-Infinity)
  const handleNext = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.timeStamp - lastNext.current < 400) return
    lastNext.current = event.timeStamp
    if (isLast) {
      onComplete?.()
    } else {
      setCurrentIndex((prev) => prev + 1)
    }
  }

  const handlePrev = () => {
    lastNext.current = -Infinity
    if (!isFirst) {
      setCurrentIndex((prev) => prev - 1)
    }
  }

  if (!currentSlide) {
    return null
  }

  return (
    <div
      className={clsx(
        "mx-auto flex w-full max-w-4xl flex-col gap-6 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-[var(--shadow-flat)]",
        className,
      )}
      data-testid={`${testIdPrefix}microlesson-container`}
    >
      {/* Header & Progress Indicator */}
      {player && slides.length > 1 && (
        <div ref={headerRef} className="flex scroll-mt-6 items-center justify-between border-b border-[var(--border-hairline)] pb-4">
          <span className="text-sm font-semibold text-[color:var(--game-fg)]/70">
            {t("game:microLesson.slideCounter", {
              defaultValue: "Folie {{current}} von {{total}}",
              current: currentIndex + 1,
              total: slides.length,
            })}
          </span>

          <div className="flex flex-wrap" data-testid={`${testIdPrefix}microlesson-dots`}>
            {slides.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                disabled={disabled}
                onClick={() => setCurrentIndex(idx)}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg transition-colors duration-150 enabled:hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                aria-label={t("game:microLesson.goToSlide", {
                  defaultValue: "Zu Folie {{index}} wechseln",
                  index: idx + 1,
                })}
              >
                <span
                  className={clsx(
                    "h-2 rounded-full",
                    idx === currentIndex ? "w-6 bg-brand-primary" : "w-2 bg-field-ink opacity-40",
                  )}
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Slide Body */}
      <div
        ref={slideRef}
        tabIndex={-1}
        className="flex flex-col gap-4 py-2 outline-none"
        data-testid={`${testIdPrefix}microlesson-slide-${currentSlide.id}`}
      >
        {currentSlide.title && (
          <h3 className="text-xl font-bold text-field-ink">
            {currentSlide.title}
          </h3>
        )}

        {currentSlide.mediaUrl && (
          <div className="overflow-hidden rounded-lg">
            {currentSlide.type === "image" && (
              <img
                src={currentSlide.mediaUrl}
                alt={currentSlide.title}
                className="max-h-64 w-full object-contain"
              />
            )}
          </div>
        )}

        <p className={clsx("whitespace-pre-line text-field-ink", player ? "text-base" : "text-3xl")}>
          {currentSlide.content.split(/\r?\n/).map((line, index) => (
            <Fragment key={index}>
              {index > 0 && <br />}
              {/* Keep list markers as text while formatting the words after them. */}
              <Markdown>
                {line.trimStart()
                  .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
                  .replace(/^([-+*])(?=\s|$)/, "\\$1")}
              </Markdown>
            </Fragment>
          ))}
        </p>
      </div>

      {/* Controls Footer */}
      <StageAction className="max-w-4xl flex-col px-4">
        <div className="flex items-center justify-end gap-2">
          {slides.length > 1 && (
            <Button
              className="mr-auto"
              type="button"
              variant="secondary"
              disabled={disabled || isFirst}
              onClick={handlePrev}
              data-testid={`${testIdPrefix}microlesson-prev`}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              {t("game:microLesson.prev", { defaultValue: "Zurück" })}
            </Button>
          )}

          <Button
            type="button"
            variant="primary"
            disabled={disabled}
            onClick={handleNext}
            data-testid={`${testIdPrefix}microlesson-next`}
          >
            {isLast ? (
              <>
                <CheckCircle className="mr-1 h-4 w-4" />
                {t("game:microLesson.complete", { defaultValue: "Lektion abschliessen" })}
              </>
            ) : (
              <>
                {t("game:microLesson.next", { defaultValue: "Weiter" })}
                <ChevronRight className="ml-1 h-4 w-4" />
              </>
            )}
          </Button>
        </div>
      </StageAction>
    </div>
  )
}
