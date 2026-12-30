import type { PropsWithChildren } from "react"
import { Board } from "../../phone/Board"

interface SoloMessageCardProps {
  message: string
  role?: "alert" | "status"
  testId?: string
}

/** A solo message keeps its own copy and actions on the shared board. */
const SoloMessageCard = ({
  message,
  role = "alert",
  testId,
  children,
}: PropsWithChildren<SoloMessageCardProps>) => {
  return (
    <section className="flex h-dvh touch-pan-y touch-pinch-zoom flex-col">
      <Board
        tone="empty"
        above={<div><p role={role} data-testid={testId} className="phone-word wrap-anywhere">{message}</p></div>}
        below={children && <div className="mt-auto flex flex-col gap-2">{children}</div>}
      />
    </section>
  )
}

export default SoloMessageCard
