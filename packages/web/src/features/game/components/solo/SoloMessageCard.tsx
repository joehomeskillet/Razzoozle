import Button from "@razzoozle/web/components/Button"
import { useEffect, useRef, type ComponentProps } from "react"
import { Board } from "../../phone/Board"
import { PhoneFigure } from "../../phone/PhoneFigure"

interface SoloMessageCardProps {
  message: string
  detail?: string
  role?: "alert" | "status"
  testId?: string
  /** The first one is the way on, any further one a text action. */
  actions: (ComponentProps<"button"> | false)[]
}

/** A solo page that shows nothing but a notice. It looks like PhoneNotice. */
const SoloMessageCard = ({
  message,
  detail,
  role = "alert",
  testId,
  actions,
}: SoloMessageCardProps) => {
  const primary = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    primary.current?.focus({ preventScroll: true })
  }, [message])

  return (
    <section data-solo-notice className="flex h-dvh touch-pan-y touch-pinch-zoom flex-col bg-brand-primary *:mx-auto *:w-full *:max-w-3xl">
      <Board
        tone="main"
        figure={<PhoneFigure name="notice" />}
        above={<div className="md:max-w-sm"><p role={role} data-testid={testId} className="phone-word wrap-anywhere">{message}</p></div>}
        below={
          <>
            {detail && <p className="phone-text md:max-w-sm">{detail}</p>}
            <div className="mt-auto flex flex-col gap-1 pt-4 md:max-w-sm">
              {actions.filter((action) => action !== false).map((action, index) => index === 0 ? (
                <Button key={index} ref={primary} type="button" variant="stage" {...action} className="phone-button border-0 text-ink" />
              ) : (
                <Button key={index} type="button" variant="ghost" {...action} className="text-primary-contrast-text underline underline-offset-4 hover:bg-transparent active:bg-transparent" />
              ))}
            </div>
          </>
        }
      />
    </section>
  )
}

export default SoloMessageCard
