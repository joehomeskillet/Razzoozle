import Button from "@razzoozle/web/components/Button"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import { useId, type ReactNode } from "react"
import type { ListRowAction } from "../ListRow"
import "./workspace.css"

/** Labels are localised by the caller. Handlers capture the permitted target ID. */
export interface WorkspaceAction {
  label: string
  icon?: LucideIcon
  disabled?: boolean
  testId?: string
  onClick: (trigger: HTMLButtonElement) => void
}

export interface WorkspacePageProps {
  id?: string
  title: string
  /** One create action, optionally split into a button and a separately named menu. */
  action?: WorkspaceAction & {
    /** Part of the label. Shown below 640 px, where the whole would push the button under the title. */
    shortLabel?: string
    /** For pages whose main action stands in the details. */
    secondary?: boolean
    menu?: { label: string; actions: readonly ListRowAction[]; testId?: string }
  }
  children: ReactNode
}

export function WorkspacePage({ id, title, action, children }: WorkspacePageProps) {
  const Icon = action?.icon
  const headingId = useId()
  const menu = action?.menu?.actions.length ? action.menu : null
  return (
    <div className="workspace flex min-w-0 flex-col gap-5 text-ink">
      <PageHeader id={id ?? headingId} title={title} action={action && (
        <div className="flex min-w-0 max-w-full items-stretch">
          <Button type="button" variant={action.secondary ? "secondary" : "primary"}
            className={clsx("min-w-0 text-sm max-sm:px-3", menu ? "rounded-l-sm rounded-r-none" : "rounded-sm")}
            aria-label={action.shortLabel && action.label}
            disabled={action.disabled} data-testid={action.testId} onClick={event => action.onClick(event.currentTarget)}>
            {Icon && <Icon aria-hidden />}
            {action.shortLabel ? <>
              <span className="sm:hidden">{action.shortLabel}</span>
              <span className="max-sm:hidden">{action.label}</span>
            </> : action.label}
          </Button>
          {menu && <OverflowMenu split label={menu.label} actions={menu.actions} disabled={action.disabled} testId={menu.testId} />}
        </div>
      )} />
      {children}
    </div>
  )
}
