import Button from "@razzoozle/web/components/Button"
import { useTranslation } from "react-i18next"
import { TypingBoard } from "./TextField"
import type { PhoneAnswerProps } from "./types"

export function NumberField(props: PhoneAnswerProps) {
  const { t } = useTranslation()
  const { locked, question, value } = props
  const draft = typeof value === "string" ? value.trim() : ""

  return <TypingBoard {...props} testId="mathematik" label={t("game:mathematik.inputAria")} inputMode="decimal" unit={question.unit}
    side={<Button type="button" variant="stage" className="phone-button min-w-11 shrink-0 self-stretch disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
      aria-label={t("game:mathematik.toggleSign")} disabled={locked} data-testid="mathematik-sign"
      onMouseDown={event => event.preventDefault()}
      onClick={() => props.onChange(draft.startsWith("-") ? draft.slice(1) : `-${draft.replace(/^\+/, "")}`)}>
      ±
    </Button>}
  />
}
