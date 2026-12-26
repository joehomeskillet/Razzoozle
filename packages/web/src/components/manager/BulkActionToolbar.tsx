import Button from "@razzoozle/web/components/Button"
import { X } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

export interface BulkActionToolbarProps {
  count: number
  label: string
  onClear: () => void
  children: ReactNode
  "data-testid"?: string
}

/**
 * Shared bulk-action toolbar for manager list/grid views, extracted from
 * ConfigMedia's inline selection bar. Rendered by the caller only while a
 * selection is active.
 *
 * - `label` provides the toolbar's accessible name (aria-label).
 * - The selected-count text comes from manager:bulk.selected.
 * - Action buttons are passed as children and pushed right via ml-auto;
 *   the clear-selection button is always rendered last.
 * - All styling via design tokens (same classes as the ConfigMedia toolbar).
 */
const BulkActionToolbar = ({
  count,
  label,
  onClear,
  children,
  "data-testid": dataTestid,
}: BulkActionToolbarProps) => {
  const { t } = useTranslation()

  return (
    <div
      role="toolbar"
      aria-label={label}
      data-testid={dataTestid}
      className="mb-3 flex w-full flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 outline-1 -outline-offset-1 outline-line"
    >
      <span className="text-sm font-semibold tabular-nums text-ink-muted">
        {t("manager:bulk.selected", { count })}
      </span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {children}
        <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          <X className="size-5" aria-hidden />
          {t("manager:bulk.clearSelection")}
        </Button>
      </div>
    </div>
  )
}

export default BulkActionToolbar
