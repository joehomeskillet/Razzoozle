import Button from "@razzoozle/web/components/Button"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { AnswerBoard, AnswerHint } from "../PhoneQuestionBoard"
import { AnswerTiles, useStacked } from "./ChoiceTiles"
import type { PhoneAnswerProps } from "./types"

/** Several answers, sent with the button. */
export function MultiTiles(props: PhoneAnswerProps): JSX.Element {
  const { question, value, locked, verdict, prefix } = props
  const { t } = useTranslation()
  const tiles = useStacked(question.answers)
  const picked = Array.isArray(value) ? value as number[] : []
  return (
    <AnswerBoard
      edge={tiles.stacked ? 33 : undefined}
      above={!verdict && <AnswerHint>{t("game:phone.question.several")}</AnswerHint>}
      below={
        <AnswerTiles
          {...tiles}
          multi
          question={question}
          picked={picked}
          locked={locked}
          verdict={verdict}
          testId={prefix ? "solo-multiple-select-tile-" : "answer-btn-"}
          onTap={key => props.onChange(picked.includes(key) ? picked.filter(other => other !== key) : [...picked, key])}
        />
      }
      bar={!verdict && (
        <>
          <span aria-live="polite">{t("game:phone.question.chosen", { count: picked.length })}</span>
          <Button
            data-testid={prefix ? "solo-multiple-select-submit" : "multi-select-submit"}
            className="phone-button disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
            disabled={locked || picked.length === 0}
            onClick={() => props.onSubmit(picked)}
          >
            {t("game:phone.question.submit")}
          </Button>
        </>
      )}
    />
  )
}
