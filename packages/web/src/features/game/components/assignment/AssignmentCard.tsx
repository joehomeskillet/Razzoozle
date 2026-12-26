import Card from "@razzoozle/web/components/Card"
import { formatDeadline } from "@razzoozle/web/features/manager/utils/deadline"
import type { PropsWithChildren } from "react"
import { useTranslation } from "react-i18next"

/** The frame of every assignment page outside the questions. */
const AssignmentCard = ({ children }: PropsWithChildren) => (
  // relative keeps the sr-only texts inside the scroller, or the page would scroll as well.
  <section className="relative flex h-dvh touch-pan-y touch-pinch-zoom flex-col overflow-y-auto px-4 py-6">
    <Card className="m-auto max-w-md shrink-0 wrap-anywhere text-field-ink sm:p-6">{children}</Card>
  </section>
)

export const AssignmentDeadline = ({ deadline, closed }: { deadline: number | null; closed: boolean }) => {
  const { t, i18n } = useTranslation()
  return (
    <p>
      {closed
        ? t("game:assignments.pastDeadline")
        : deadline === null
          ? t("game:assignments.noDeadline")
          : t("game:assignments.dueBy", { date: formatDeadline(deadline, i18n.resolvedLanguage ?? i18n.language) })}
    </p>
  )
}

export default AssignmentCard
