import Button from "@razzoozle/web/components/Button"
import Markdown from "@razzoozle/web/components/Markdown"
import { Fragment, useEffect, useRef, useState, type JSX, type MouseEvent } from "react"
import { useTranslation } from "react-i18next"
import { AnswerBoard } from "../PhoneQuestionBoard"
import type { PhoneAnswerProps, PhoneQuestion } from "./types"

function lessonQuestionId(question: PhoneQuestion): string {
  return JSON.stringify([
    question.questionStartAtServerMs ?? null,
    question.slotSeed ?? null,
    question.type ?? null,
    question.question,
    question.media?.url ?? null,
    question.answers ?? null,
  ])
}

/**
 * Phone micro-lesson reading board: shows section progress ("Study note, 1 of 3")
 * and navigation without a clock or answer counter, calling `onSubmit(0)` once
 * when finishing the final section.
 */
export function MicroLesson(props: PhoneAnswerProps): JSX.Element {
  const { question, locked, prefix } = props
  const { t } = useTranslation()
  const slides = question.answers?.length ? question.answers : [""]
  const single = slides.length <= 1
  const questionId = lessonQuestionId(question)

  const [prevQuestionId, setPrevQuestionId] = useState(questionId)
  const [currentIndex, setCurrentIndex] = useState(0)
  const lastNextRef = useRef(-Infinity)
  const slideRef = useRef<HTMLDivElement>(null)
  const counterRef = useRef<HTMLParagraphElement>(null)
  const shownIndex = useRef(0)

  if (prevQuestionId !== questionId) {
    setPrevQuestionId(questionId)
    setCurrentIndex(0)
    lastNextRef.current = -Infinity
    shownIndex.current = 0
  }

  const safeIndex = Math.min(currentIndex, slides.length - 1)
  const isLast = safeIndex >= slides.length - 1
  const content = slides[safeIndex] ?? ""

  useEffect(() => {
    if (shownIndex.current === safeIndex) return
    shownIndex.current = safeIndex
    slideRef.current?.focus({ preventScroll: true })
    slideRef.current?.closest?.(".phone-board-below")?.scrollTo?.({ top: 0 })
    // Under 480px of height the whole board scrolls: bring the counter, and the text under it, to the top.
    counterRef.current?.scrollIntoView?.({ block: "start" })
  }, [safeIndex])

  const handlePrev = () => {
    if (locked || safeIndex <= 0) return
    lastNextRef.current = -Infinity
    setCurrentIndex((index) => Math.max(0, index - 1))
  }

  // The answer state locks the button once sent and reopens it after a rejection. The spacing
  // keeps a double tap on "Next" from also pressing "Done", as in MicroLessonViewer.
  const handleNext = (event: MouseEvent<HTMLButtonElement>) => {
    if (locked || event.timeStamp - lastNextRef.current < 400) return
    lastNextRef.current = event.timeStamp
    if (isLast) props.onSubmit(0)
    else setCurrentIndex((index) => Math.min(slides.length - 1, index + 1))
  }

  return (
    <AnswerBoard
      edge={50}
      above={
        <p ref={counterRef} className="phone-text">
          {single
            ? t("game:phone.microLesson.title")
            : t("game:phone.microLesson.counter", { current: safeIndex + 1, total: slides.length })}
        </p>
      }
      below={
        <div
          ref={slideRef}
          tabIndex={-1}
          data-testid={`${prefix}microlesson-container`}
          className="flex flex-col gap-4 outline-none"
        >
          <div
            data-testid={`${prefix}microlesson-slide-s${safeIndex + 1}`}
            className="flex flex-col gap-4"
          >
            <div className="phone-text font-normal leading-relaxed">
              {content.split(/\r?\n/).map((line, index) => (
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
            </div>
          </div>
        </div>
      }
      bar={
        <>
          {!single && safeIndex > 0 ? (
            <Button
              type="button"
              variant="stage"
              disabled={locked}
              onClick={handlePrev}
              data-testid={`${prefix}microlesson-prev`}
              className="phone-button max-w-full"
            >
              {t("game:phone.microLesson.prev")}
            </Button>
          ) : (
            <span />
          )}
          <Button
            type="button"
            variant="primary"
            disabled={locked}
            onClick={handleNext}
            data-testid={`${prefix}microlesson-next`}
            className="phone-button ml-auto max-w-full disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
          >
            {isLast ? t("game:phone.microLesson.done") : t("game:phone.microLesson.next")}
          </Button>
        </>
      }
    />
  )
}

export default MicroLesson
