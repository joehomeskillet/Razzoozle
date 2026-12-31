import type { Team } from "@razzoozle/common/constants"
import Button from "@razzoozle/web/components/Button"
import { teamColor } from "@razzoozle/web/features/game/utils/teams"
import clsx from "clsx"
import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react"
import { monoNow } from "../../utils/monoNow"
import type { TimeBarClock } from "../../components/display/TimeBar"
import { useQuestionStore } from "../../stores/question"
import { Board } from "../Board"
import { FitText } from "../FitText"
import { PhoneHead } from "../PhoneHead"

interface VoteOption<Id extends string> {
  id: Id
  name: string
  note?: string
  disabledReason?: string
  testId?: string
  team?: string
  /** A drawing beside the name, from a window height of 480 px on. Decoration: name and note say what it is. */
  art?: ReactNode
}

export interface VoteBoardProps<Id extends string> {
  title: string
  note?: string
  clock?: TimeBarClock | null
  band?: Team
  options: readonly VoteOption<Id>[]
  onPick: (_id: Id) => void
  status?: { selected?: Id | null; locked?: boolean; message?: string; error?: string }
  testId?: string
  bar?: ReactNode
  onDismiss?: () => void
  returnFocusTo?: RefObject<HTMLElement | null>
}

/**
 * VoteBoard — Mobile Phone Player Client component (Portrait Viewports).
 * Scaffolded via `pnpm g:player VoteBoard`.
 */
export function VoteBoard<Id extends string>({
  title, note, clock, band, options, onPick, status, testId, bar, onDismiss, returnFocusTo,
}: VoteBoardProps<Id>) {
  const titleId = useId()
  const region = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const picksStartAt = useRef(0)
  const progress = useQuestionStore((state) => state.questionStates)

  useLayoutEffect(() => {
    picksStartAt.current = monoNow() + 300
  }, [])

  useLayoutEffect(() => {
    const board = region.current
    const opener = returnFocusTo?.current
    heading.current?.focus()
    return () => {
      if (!board?.contains(document.activeElement)) return
      queueMicrotask(() => {
        if (opener?.isConnected && !opener.matches(":disabled")) {
          opener.focus({ preventScroll: true })
        } else {
          document.querySelector<HTMLElement>('[data-audience="player"]')?.focus({ preventScroll: true })
        }
      })
    }
  }, [returnFocusTo])

  return (
    <section
      ref={region}
      aria-labelledby={titleId}
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={event => {
        if (event.key === "Escape" && onDismiss) {
          event.stopPropagation()
          onDismiss()
        }
      }}
    >
      <PhoneHead current={progress?.current} total={progress?.total} clock={clock} />
      <Board
        tone="empty"
        band={band}
        edge={33}
        testId={testId}
        above={
          <div className="mb-auto flex flex-wrap items-center gap-3">
            <h2 id={titleId} ref={heading} tabIndex={-1} className="min-w-0 flex-1 font-bold leading-tight">
              <FitText text={title} min={24} max={40} />
            </h2>
            {note && <p className="phone-text w-full">{note}</p>}
          </div>
        }
        below={
          <div className={clsx(
            "grid grid-cols-1 gap-2",
            options.length > 1 && "[@media(max-height:479px)_and_(min-width:640px)]:grid-cols-3",
          )}>
            {options.map(option => {
              const color = option.team ? teamColor(option.team) : undefined
              return (
                <Button
                  key={option.id}
                  type="button"
                  variant="stage"
                  size="lg"
                  data-testid={option.testId}
                  disabled={Boolean(option.disabledReason)}
                  aria-disabled={status?.locked || undefined}
                  className={clsx(
                    "relative w-full min-w-0 rounded-theme border-0 px-3 disabled:opacity-100",
                    option.disabledReason ? "bg-surface-3 text-ink-muted" :
                      color ? [color.bar, color.badgeText] : "bg-field-cream text-field-ink",
                    status?.selected === option.id && "ring-2 ring-inset ring-ink",
                  )}
                  classNameContent="w-full flex-col items-start text-left"
                  onClick={() => {
                    if (monoNow() < picksStartAt.current || status?.locked || option.disabledReason) return
                    onPick(option.id)
                  }}
                >
                  <FitText
                    text={option.name}
                    min={17}
                    max={27}
                    className={clsx("font-bold leading-tight", option.art && "[@media(min-height:480px)]:pr-14")}
                  />
                  {option.note && <span className="text-base leading-tight">{option.note}</span>}
                  {option.disabledReason && <span className="text-base leading-tight">{option.disabledReason}</span>}
                  {/* Out of the flow, above the note: no word and no tile moves. */}
                  {option.art && (
                    <span
                      aria-hidden="true"
                      className={clsx(
                        "absolute top-px right-2 size-12 [@media(max-height:479px)]:hidden",
                        option.disabledReason && "grayscale",
                      )}
                    >
                      {option.art}
                    </span>
                  )}
                </Button>
              )
            })}
            <p role="status" className={status?.message ? "col-span-full text-base font-semibold" : "sr-only"}>{status?.message}</p>
            {status?.error && <p role="alert" className="col-span-full text-base font-semibold">{status.error}</p>}
          </div>
        }
        bar={bar}
      />
    </section>
  )
}

export default VoteBoard
