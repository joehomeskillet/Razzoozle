import { mathToPlain } from "@razzoozle/common/utils/mathText"
import Markdown from "@razzoozle/web/components/Markdown"
import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { Fragment } from "react"
import { ANSWER_TILE_SURFACE, stageReadingSize } from "@razzoozle/web/features/game/utils/answers"

export interface MicroLessonSlide {
  id: string
  title: string
  content: string
  type: "text" | "image" | "video"
  mediaUrl?: string
}

export interface MicroLessonViewerProps {
  slides: MicroLessonSlide[]
  testIdPrefix?: string
  className?: string
  stage?: boolean
}

export function MicroLessonViewer({
  slides,
  testIdPrefix = "",
  className,
  stage,
}: MicroLessonViewerProps) {
  const currentSlide = slides[0]
  if (!currentSlide) {
    return null
  }

  return (
    <div
      className={clsx(
        "flex w-full flex-col gap-6",
        !stage && [ANSWER_TILE_SURFACE, "mx-auto max-w-6xl p-6"],
        className,
      )}
      data-testid={`${testIdPrefix}microlesson-container`}
    >
      {/* Slide Body */}
      <div
        className="flex flex-col gap-4 py-2 outline-none"
        data-testid={`${testIdPrefix}microlesson-slide-${currentSlide.id}`}
      >
        {currentSlide.title && (
          <h3 className="font-bold text-field-ink text-stage-value">
            <RichText text={currentSlide.title} />
          </h3>
        )}

        {currentSlide.mediaUrl && (
          <div className="overflow-hidden rounded-lg">
            {currentSlide.type === "image" && (
              <img
                src={currentSlide.mediaUrl}
                alt={mathToPlain(currentSlide.title)}
                className="max-h-64 w-full object-contain"
              />
            )}
          </div>
        )}

        {/* On the stage, QuestionStage measures the text and gives it columns when it is long. */}
        <p
          data-stage-lesson={stage || undefined}
          className={clsx("whitespace-pre-line text-field-ink", "wrap-anywhere", stage && "gap-x-(--stage-pad)", stageReadingSize(currentSlide.content))}
        >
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

    </div>
  )
}
