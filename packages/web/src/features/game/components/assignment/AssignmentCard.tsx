import { Board, type BoardProps } from "@razzoozle/web/features/game/phone/Board"
import { PhoneSoloFrame } from "@razzoozle/web/features/game/phone/solo/PhoneSoloFrame"
import { formatDeadline } from "@razzoozle/web/features/manager/utils/deadline"
import clsx from "clsx"
import { useTranslation } from "react-i18next"

export const ASSIGNMENT_ACTION = "phone-button w-full rounded-sm focus-visible:outline-ink"

/** The entry, overview and receipt share the same two fields as the questions. */
const AssignmentCard = ({ edge = 50, typing, ...fields }: Pick<BoardProps, "above" | "below" | "bar" | "edge" | "typing" | "figure">) => (
  <PhoneSoloFrame>
    {/* Keep the bar on the lower field even while the shared board is in typing mode. */}
    <div className={clsx("relative flex min-h-0 w-full max-w-3xl flex-1 flex-col self-center wrap-anywhere",
      "[&_.phone-board-above]:relative [&_.phone-board-above]:gap-4! [&_.phone-board-above]:border-b-2 [&_.phone-board-above]:border-ink [&_.phone-board-above]:pb-3",
      typing
        ? "[@media(max-height:599px)]:[&_.phone-board-below]:pt-1! [@media(max-height:599px)]:[&_.phone-board-below]:pb-0!"
        : "[@media(max-height:599px)]:[&_.phone-board-below]:pt-2!",
      "[&_.phone-board-bar]:border-t-0! [&_.phone-board-bar]:bg-surface! [&_.phone-board-bar]:text-ink!",
      typing && [
        "[&_[data-keyboard]_.phone-board-above]:hidden! [&_[data-keyboard]_.phone-board-below]:py-1!",
        "[@media(min-height:480px)]:[&_.phone-board-below]:flex-1! [@media(min-height:480px)]:[&_.phone-board-below]:min-h-0! [@media(min-height:480px)]:[&_.phone-board-below]:overflow-y-auto!",
      ],
    )}>
      <Board tone="empty" edge={edge} typing={typing} {...fields} />
    </div>
  </PhoneSoloFrame>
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
