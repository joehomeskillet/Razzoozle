import { useId, type PropsWithChildren } from "react"

type Props = PropsWithChildren<{
  title: string
}>

const ConfigSection = ({ title, children }: Props) => {
  const headingId = useId()

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h3
        id={headingId}
        className="text-sm font-bold tracking-wide text-[var(--ink-subtle)] uppercase"
      >
        {title}
      </h3>
      {children}
    </section>
  )
}

export default ConfigSection
