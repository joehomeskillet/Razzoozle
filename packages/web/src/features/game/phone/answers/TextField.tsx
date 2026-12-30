import { TYPE_ANSWER_MAX_CHARS } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import { useId, useLayoutEffect, useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { AnswerBoard } from "../PhoneQuestionBoard"
import { toPayload } from "../useAnswerDraft"
import { useKeyboard } from "../useKeyboard"
import type { PhoneAnswerProps } from "./types"

interface TypingBoardProps extends PhoneAnswerProps {
  testId: string
  label: string
  inputMode?: "decimal"
  maxLength?: number
  unit?: string
  side?: ReactNode
}

export function TypingBoard(props: TypingBoardProps) {
  const { question, value, locked, offline, testId, label, inputMode, maxLength, unit, side } = props
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const { height, open } = useKeyboard()
  const id = useId()
  const draft = typeof value === "string" ? value : ""
  const trimmed = draft.trim()
  const tooLong = question.type === "type-answer"
    ? Array.from(trimmed).length > TYPE_ANSWER_MAX_CHARS
    : new TextEncoder().encode(trimmed).byteLength > 400
  // A field that closes takes the keyboard with it, also for a drop too short to be told.
  const closed = locked && !offline
  const cannotSubmit = locked || tooLong || toPayload(question, draft) === null

  useLayoutEffect(() => {
    const field = input.current
    if (!field || document.activeElement !== field) return
    // A shorter viewport or a new error can leave the field under the sticky bar.
    const scroller = field.closest<HTMLElement>(".phone-board-fields")
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  }, [height, open, tooLong])

  const submit = () => {
    if (cannotSubmit) return
    props.onSubmit(draft)
    if (document.activeElement === input.current) input.current?.blur()
  }

  return (
    <AnswerBoard typing
      above={<>
        <div className="-mx-5 flex items-stretch gap-1">
          <label className={`phone-strip flex min-w-0 flex-1 items-stretch border-y-2 border-ink focus-within:outline-3 focus-within:-outline-offset-3 ${closed ? "bg-surface-3 text-ink-muted" : "bg-surface text-ink"}`}
            style={{ outlineColor: "var(--sonne)" }}>
            <input
              ref={input}
              data-testid={`${testId}-input`}
              type="text"
              inputMode={inputMode}
              enterKeyHint="send"
              maxLength={maxLength}
              value={draft}
              onChange={event => props.onChange((event.currentTarget ?? event.target).value)}
              onKeyDown={event => {
                if (event.key !== "Enter" || isComposingKey(event)) return
                event.preventDefault()
                submit()
              }}
              disabled={closed}
              autoComplete="off"
              autoCorrect="off"
              aria-label={label}
              aria-invalid={tooLong || undefined}
              aria-describedby={tooLong ? `${id}-error` : unit ? `${id}-unit` : undefined}
              className="phone-strip min-w-0 flex-1 border-0 bg-transparent px-5 focus:ring-0 focus-visible:outline-none disabled:text-ink-muted disabled:opacity-100"
            />
            {unit && <span className="phone-text max-w-1/2 self-center pe-5 text-ink-muted" id={`${id}-unit`} data-testid={`${testId}-unit`}>{unit}</span>}
          </label>
          {side}
        </div>
        {tooLong && <p id={`${id}-error`} role="alert" className="text-base">{t("errors:game.answerTextTooLong")}</p>}
      </>}
      bar={<Button type="button" className="phone-button w-full disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
        data-testid={`${testId}-submit`} disabled={cannotSubmit}
        onMouseDown={event => event.preventDefault()} onClick={submit}>
        {t("game:phone.typing.submit")}
      </Button>}
    />
  )
}

export function TextField(props: PhoneAnswerProps) {
  const { t } = useTranslation()
  const { question, prefix } = props
  if (question.type === "word-cloud") return <TypingBoard {...props} testId="word-cloud" label={t("game:wordCloud.inputPlaceholder")} />
  if (question.type === "brainstorm") return <TypingBoard {...props} testId="brainstorm" label={t("game:brainstorm.inputPlaceholder")} />
  return <TypingBoard {...props} testId={`${prefix}type-answer`} label={t("game:typeAnswerPlaceholder")} maxLength={TYPE_ANSWER_MAX_CHARS * 2} />
}
