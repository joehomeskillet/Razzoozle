import type { PropsWithChildren } from "react"

interface SoloMessageCardProps {
  message: string
  role?: "alert" | "status"
  testId?: string
}

/** One message on the cream field with the ways on below it (solo, practice, study). */
const SoloMessageCard = ({
  message,
  role = "alert",
  testId,
  children,
}: PropsWithChildren<SoloMessageCardProps>) => (
  <section className="flex h-dvh touch-pan-y touch-pinch-zoom flex-col overflow-y-auto bg-field-cream px-4 py-6">
    <div className="m-auto w-full max-w-md shrink-0 rounded-theme border border-hairline bg-surface p-4 text-center wrap-anywhere shadow-[var(--shadow-flat)] sm:p-8">
      <p role={role} data-testid={testId} className="text-xl font-bold text-field-ink">
        {message}
      </p>
      <div className="mt-6 flex flex-col gap-3">{children}</div>
    </div>
  </section>
)

export default SoloMessageCard
