import { useState, type JSX, type ReactNode } from "react"
import { PhoneHead, PhoneTimeTarget } from "../PhoneHead"

interface PhoneSoloFrameProps {
  /** Without a question there is no head. */
  current?: number
  total?: number
  /** Another text for the head. */
  label?: string
  /** Whose turn it is and how to leave, in an assignment. */
  account?: ReactNode
  children: ReactNode
}

/** The frame of everything that is played alone. It owns the height, the head and the safe areas. */
export function PhoneSoloFrame({ current, total, label, account, children }: PhoneSoloFrameProps): JSX.Element {
  const [timerSlot, setTimerSlot] = useState<HTMLDivElement | null>(null)
  return (
    <section className="flex h-dvh touch-pan-y touch-pinch-zoom flex-col pb-[env(safe-area-inset-bottom)]">
      {current !== undefined && <PhoneHead {...{ current, total, label }} timerSlot={setTimerSlot} />}
      {account && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 bg-scene-bg px-5 pb-1 text-base text-scene-fg">
          {account}
        </div>
      )}
      <PhoneTimeTarget value={timerSlot}>{children}</PhoneTimeTarget>
    </section>
  )
}
