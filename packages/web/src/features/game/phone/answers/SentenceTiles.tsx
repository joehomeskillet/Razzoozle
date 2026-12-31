import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { AnswerBoard, AnswerHint, AnswerPlace } from "../PhoneQuestionBoard"
import { BarAction, Missing, placesOf, stepMark, SubmitAnswer, tileEdge, TileGrid } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

const LONG_SENTENCE = 60

/** The draft holds the shown chunks in the order they were tapped. */
export function SentenceTiles({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  const chunks = question.shuffledChunks ?? []
  const placed = placesOf(value)
  const left = chunks.length - placed.length
  const complete = left === 0

  return (
    <AnswerBoard
      edge={tileEdge(chunks)}
      above={(
        <>
          {verdict && !placed.length && <p className="phone-text">{t("game:reveal.noAnswer")}</p>}
          <p className={clsx(verdict && "pb-4", chunks.join(" ").length > LONG_SENTENCE ? "phone-text" : "phone-word")}>
            <RichText text={placed.map(index => chunks[index]).join(" ")} />
            {/* The place of the next word. */}
            {!complete && !verdict && <> <AnswerPlace className="my-1 inline-block min-w-24 [@media(max-height:479.9px)]:my-0" /></>}
          </p>
          {!verdict && <AnswerHint>{t(complete ? "game:phone.steps.sentenceDone" : "game:phone.steps.buildSentence")}</AnswerHint>}
        </>
      )}
      below={(
        <TileGrid
          tiles={chunks.map((text, index) => {
            const used = placed.includes(index)
            const mark = used ? stepMark(verdict, index) : undefined
            return {
              text,
              mark,
              // With the verdict there is nothing left to tap.
              state: !mark && (used || verdict) ? "used" : undefined,
              "aria-pressed": used,
              // Stays focusable: the keyboard goes on from here.
              "aria-disabled": used,
              "data-testid": prefix ? `solo-sentence-builder-bank-${index}` : `sentence-chunk-${index}`,
              disabled: locked,
              onClick: () => { if (!used) answer.onChange([...placed, index]) },
            }
          })}
        />
      )}
      bar={!verdict && (
        <>
          <Missing
            left={!complete && t("game:phone.steps.wordsLeft", { count: left })}
            done={t("game:phone.steps.done", { n: placed.length, total: chunks.length })}
          >
            <BarAction disabled={locked || !placed.length} onClick={() => answer.onChange(placed.slice(0, -1))}>
              {t("game:phone.steps.wordBack")}
            </BarAction>
          </Missing>
          <SubmitAnswer
            testId={prefix ? "solo-sentence-builder-submit" : "sentence-submit"}
            disabled={locked || !chunks.length || !complete}
            onClick={() => answer.onSubmit(placed)}
          />
        </>
      )}
    />
  )
}
