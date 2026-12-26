import { useId, type PropsWithChildren } from "react"

type Props = PropsWithChildren<{
  title: string
  labelFor?: string
}>

const ConfigSection = ({ title, labelFor, children }: Props) => {
  const headingId = useId()

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <h2 id={headingId} className="text-base font-semibold text-ink">
        {labelFor ? <label htmlFor={labelFor}>{title}</label> : title}
      </h2>
      {children}
    </section>
  )
}

export default ConfigSection
