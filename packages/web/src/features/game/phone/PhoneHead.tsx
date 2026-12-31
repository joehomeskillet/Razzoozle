import { createContext, useContext, type JSX } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { TimeBar, type TimeBarClock } from "../components/display/TimeBar"
import { SoundSheet } from "./SoundSheet"

export const PhoneTimeTarget = createContext<HTMLDivElement | null>(null)

export function PhoneTime({ clock }: { clock: TimeBarClock }) {
  const target = useContext(PhoneTimeTarget)
  return target
    ? createPortal(<TimeBar {...clock} placement="phone-head" />, target)
    : null
}

/** Stands above the board: which question it is, if there is one, and the sound. */
export function PhoneHead({ current, total, label = "game:hud.questionOf", clock, timerSlot, sound = true, announced }: {
  current?: number
  total?: number
  /** Another text for the place, such as «Üben, Frage 5 von 10». */
  label?: string
  clock?: TimeBarClock | null
  timerSlot?: (_slot: HTMLDivElement | null) => void
  sound?: boolean
  /** Reads the next number out, where no other view comes between two questions. */
  announced?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <header className="relative flex min-h-14 shrink-0 items-center gap-3 bg-scene-bg px-5 text-lg/tight font-medium text-scene-fg">
      <span className="mr-auto" aria-live={announced ? "polite" : undefined}>{current !== undefined && total !== undefined && t(label, { current, total })}</span>
      {clock && <TimeBar {...clock} placement="phone-head" />}
      {timerSlot && <div ref={timerSlot} className="empty:hidden" />}
      {sound && <SoundSheet />}
    </header>
  )
}
