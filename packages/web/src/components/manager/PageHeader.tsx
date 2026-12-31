import type { ReactNode } from "react"

interface PageHeaderProps {
  /** Identifies a heading that can receive focus when its list empties. */
  id?: string
  /** The word of the menu entry that opens the page. */
  title: string
  /** Only where it says something the title does not. */
  note?: string
  action?: ReactNode
}

const PageHeader = ({ id, title, note, action }: PageHeaderProps) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0">
      <h1 id={id} tabIndex={id ? -1 : undefined} className="text-2xl font-bold wrap-anywhere hyphens-auto text-balance text-ink min-[960px]:text-3xl">{title}</h1>
      {note && <p className="mt-1 text-sm leading-6 text-ink-subtle">{note}</p>}
    </div>
    {action}
  </div>
)

export default PageHeader
