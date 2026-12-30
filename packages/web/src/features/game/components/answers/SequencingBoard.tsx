import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { ANSWERS_COLORS, ANSWER_CHIP } from "@razzoozle/web/features/game/utils/answers"

export interface SequencingItem {
  label: string
  id: string
}

export function SequencingBoard({ items }: { items: SequencingItem[] }) {
  // Use the supplied shuffle. Sorting the IDs can reveal the authored order.
  return (
    <ul role="list" className="mx-auto flex w-full max-w-6xl flex-wrap justify-center gap-3 px-4 pb-8">
      {items.map((chip, index) => (
        <li key={chip.id} className={clsx(ANSWER_CHIP, "max-w-full text-center wrap-anywhere", ANSWERS_COLORS[index % ANSWERS_COLORS.length])}>
          <span><RichText text={chip.label} /></span>
        </li>
      ))}
    </ul>
  )
}
