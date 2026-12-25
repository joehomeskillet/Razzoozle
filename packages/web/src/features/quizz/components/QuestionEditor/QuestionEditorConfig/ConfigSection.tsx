import { useId, type PropsWithChildren } from "react"

type Props = PropsWithChildren<{
  title: string
}>

const ConfigSection = ({ title, children }: Props) => {
  const headingId = useId()

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-base font-semibold text-ink">
        {title}
      </h2>
      {children}
    </section>
  )
}

export default ConfigSection
