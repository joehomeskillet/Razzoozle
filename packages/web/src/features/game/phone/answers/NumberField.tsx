import Button from "@razzoozle/web/components/Button"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { ANSWER_CONTROL } from "../../utils/answers"
import { TypingBoard } from "./TextField"
import type { PhoneAnswerProps } from "./types"

export function NumberField(props: PhoneAnswerProps) {
  const { t } = useTranslation()
  const { locked, question, value } = props
  const draft = typeof value === "string" ? value.trim() : ""

  return <TypingBoard {...props} testId="mathematik" hint={t("game:phone.typing.hintNumber")} placeholder={t("game:mathematik.inputPlaceholder")} empty={t("game:phone.typing.emptyNumber")} inputMode="decimal" unit={question.unit}
    side={<Button type="button" variant="stage" className={clsx(ANSWER_CONTROL, "-my-px -mr-px min-w-11 shrink-0 self-stretch rounded-l-none border-0 border-l-2 px-3.25 text-3xl")}
      aria-label={t("game:mathematik.toggleSign")} disabled={locked} data-testid="mathematik-sign"
      onMouseDown={event => event.preventDefault()}
      onClick={() => props.onChange(draft.startsWith("-") ? draft.slice(1) : `-${draft.replace(/^\+/, "")}`)}>
      ±
    </Button>}
  />
}
