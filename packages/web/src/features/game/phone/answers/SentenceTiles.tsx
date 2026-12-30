import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { AnswerBoard } from "../PhoneQuestionBoard"
import { BarAction, placesOf, SubmitAnswer, tileEdge, TileGrid } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

const LONG_SENTENCE = 60

/** The draft holds the shown chunks in the order they were tapped. */
export function SentenceTiles({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  const chunks = question.shuffledChunks ?? []
  const placed = placesOf(value)
  const complete = placed.length === chunks.length

  return (
    <AnswerBoard
      edge={tileEdge(chunks)}
      above={(
        <>
          {!placed.length && <p className="phone-text">{t(verdict ? "game:reveal.noAnswer" : "game:phone.steps.buildSentence")}</p>}
          <p className={clsx("pb-4", chunks.join(" ").length > LONG_SENTENCE ? "phone-text" : "phone-word")}>
            <RichText text={placed.map(index => chunks[index]).join(" ")} />
            {/* The place of the next word. */}
            {!complete && !verdict && <> <span aria-hidden="true" className="inline-block w-24 border-b-3 border-current">{"\u00a0"}</span></>}
          </p>
        </>
      )}
      below={(
        <TileGrid
          tiles={chunks.map((text, index) => {
            const used = placed.includes(index)
            return {
              text,
              state: used ? "used" : undefined,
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
          <BarAction disabled={locked || !placed.length} onClick={() => answer.onChange(placed.slice(0, -1))}>
            {t("game:phone.steps.wordBack")}
          </BarAction>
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
