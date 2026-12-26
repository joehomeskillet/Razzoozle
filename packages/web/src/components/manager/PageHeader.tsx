import type { ReactNode } from "react"

interface PageHeaderProps {
  title: string
  subtitle?: string
  action?: ReactNode
}

const PageHeader = ({ title, subtitle, action }: PageHeaderProps) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0">
      <h1 className="text-xl leading-7 font-bold wrap-anywhere hyphens-auto text-balance text-ink">{title}</h1>
      {subtitle && (
        <p className="mt-1 text-sm leading-6 text-ink-subtle">
          {subtitle}
        </p>
      )}
    </div>
    {action}
  </div>
)

export default PageHeader
