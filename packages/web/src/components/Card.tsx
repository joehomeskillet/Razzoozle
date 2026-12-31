import clsx from "clsx"
import { type PropsWithChildren } from "react"
import { twMerge } from "@razzoozle/web/utils/twMerge"

type Props = {
  className?: string
} & PropsWithChildren

const Card = ({ children, className }: Props) => (
  <div
    className={twMerge(
      clsx(
        "z-10 flex w-full flex-col gap-4 rounded-theme border-2 border-ink bg-surface p-3.75",
        className,
      ),
    )}
  >
    {children}
  </div>
)

export default Card
