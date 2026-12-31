import { TYPE_ANSWER_MAX_CHARS } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import clsx from "clsx"
import { useId, useLayoutEffect, useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { AnswerBoard, AnswerHint } from "../PhoneQuestionBoard"
import { toPayload } from "../useAnswerDraft"
import { useKeyboard } from "../useKeyboard"
import type { PhoneAnswerProps } from "./types"

interface TypingBoardProps extends PhoneAnswerProps {
  testId: string
  /** Says what to do. */
  hint: string
  placeholder: string
  /** Why the button waits. */
  empty?: string
  inputMode?: "decimal"
  maxLength?: number
  unit?: string
  side?: ReactNode
}

export function TypingBoard(props: TypingBoardProps) {
  const { question, value, locked, offline, sending, verdict, testId, hint, placeholder, inputMode, maxLength, unit, side } = props
  const { t } = useTranslation()
  const { empty = t("game:phone.typing.empty") } = props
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
  const missing = toPayload(question, draft) === null
  const cannotSubmit = locked || tooLong || missing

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
      above={<div className="phone-typing">
        {!verdict && <AnswerHint id={`${id}-hint`}>{hint}</AnswerHint>}
        <div data-field
          className={clsx("flex items-stretch rounded-xl border-2 border-ink p-px focus-within:outline-3 focus-within:outline-offset-2", closed ? "bg-surface-3 text-ink-muted" : "bg-surface text-ink")}
          style={{ outlineColor: "var(--field-fg)" }}>
          <label className="phone-strip flex min-w-0 flex-1 flex-wrap content-center items-center gap-x-2 px-3 py-1">
            <span id={`${id}-label`} className="phone-strip-label w-full text-base/tight font-medium text-ink-muted">{t("game:phone.typing.label")}</span>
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
              placeholder={placeholder}
              aria-labelledby={`${id}-label`}
              aria-invalid={tooLong || undefined}
              aria-describedby={tooLong ? `${id}-error` : clsx(!verdict && `${id}-hint`, unit && `${id}-unit`) || undefined}
              className="phone-strip min-h-11 min-w-11 flex-1 border-0 bg-transparent p-0 placeholder:text-[min(1.5rem,6vw)] placeholder:font-medium placeholder:text-ink-muted placeholder:opacity-100 focus:ring-0 focus-visible:outline-none disabled:text-ink-muted disabled:opacity-100"
            />
            {unit && <span className="phone-text max-w-1/2 text-ink-muted" id={`${id}-unit`} data-testid={`${testId}-unit`}>{unit}</span>}
          </label>
          {side}
        </div>
        {tooLong && <p id={`${id}-error`} role="alert" className="pt-2 text-base">{t("errors:game.answerTextTooLong")}</p>}
      </div>}
      bar={<>
        {missing && !closed && <span>{empty}</span>}
        <Button type="button" className="phone-button grow disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
          data-testid={`${testId}-submit`} disabled={cannotSubmit}
          onMouseDown={event => event.preventDefault()} onClick={submit}>
          {t(sending ? "game:sending" : "game:phone.typing.submit")}
        </Button>
      </>}
    />
  )
}

export function TextField(props: PhoneAnswerProps) {
  const { t } = useTranslation()
  const { question, prefix } = props
  if (question.type === "word-cloud") return <TypingBoard {...props} testId="word-cloud" hint={t("game:phone.typing.hintWord")} placeholder={t("game:wordCloud.inputPlaceholder")} />
  if (question.type === "brainstorm") return <TypingBoard {...props} testId="brainstorm" hint={t("game:phone.typing.hintIdea")} placeholder={t("game:brainstorm.inputPlaceholder")} />
  return <TypingBoard {...props} testId={`${prefix}type-answer`} hint={t("game:phone.typing.hintText")} placeholder={t("game:typeAnswerPlaceholder")} maxLength={TYPE_ANSWER_MAX_CHARS * 2} />
}
