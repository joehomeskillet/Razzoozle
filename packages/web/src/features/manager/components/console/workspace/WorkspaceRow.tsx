import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import clsx from "clsx"
import { ChevronRight } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import ListRow, { type ListRowAction } from "../ListRow"

export interface WorkspaceRowProps {
  id?: string
  testId?: string
  ariaLabel?: string
  title: string
  /** Names the menu when several rows can share a title. */
  menuName?: string
  footer?: ReactNode
  meta?: ReactNode
  cover?: ReactNode
  mark?: ReactNode
  selected: boolean
  /** An avatar as cover, with the mark beside the name at every width. */
  person?: boolean
  disabled?: boolean
  /** Bulk mode uses checkbox semantics. The caller toggles the stable ID. */
  multiple?: boolean
  onSelect: (trigger: HTMLButtonElement) => void
  /** Labelled menu at every width. Optionally expose the first action from 640 px. */
  actions?: readonly ListRowAction[]
  shortcut?: boolean
}

/** Place inside WorkspaceList. Neither menu nor shortcut changes the choice. */
export function WorkspaceRow({ id, testId, ariaLabel, title, menuName = title, footer, meta, cover, mark, multiple, person, selected, disabled, onSelect, actions, shortcut }: WorkspaceRowProps) {
  const { t } = useTranslation()
  const first = shortcut && actions?.[0]
  return (
    <ListRow
      title={title}
      meta={meta}
      footer={footer}
      selected={selected}
      className="workspace-row"
      choice={{
        id, "data-testid": testId, "aria-label": ariaLabel,
        person, disabled, tabIndex: -1,
        // The arrow says that details open. A row with a menu has its sign there already.
        workspace: { cover, mark, multiple, unselectedMark: !multiple && !actions?.length && <ChevronRight className="size-4" /> },
        onClick: event => onSelect(event.currentTarget),
      }}
      actions={first ? [{ ...first, testId: undefined, className: clsx("max-sm:hidden", first.className) }] : undefined}
      overflow={actions?.length ? (
        <OverflowMenu actions={actions} label={`${t("manager:quizz.moreActions")} · ${menuName}`} tabIndex={-1} />
      ) : undefined}
    />
  )
}
