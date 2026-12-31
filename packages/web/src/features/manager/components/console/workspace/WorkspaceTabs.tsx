import clsx from "clsx"
import { useId, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

export interface WorkspaceTabsProps<Key extends string> {
  label: string
  tabs: readonly { key: Key; label: string; count?: number; disabled?: boolean; testId?: string }[]
  value: Key
  onChange: (key: Key) => void
  /** One shared panel. Keep filters and selection outside it. */
  children: ReactNode
  actions?: ReactNode
}

/** Controlled scope tabs. Focus follows selection within this tablist only. */
export function WorkspaceTabs<Key extends string>({ label, tabs, value, onChange, children, actions }: WorkspaceTabsProps<Key>) {
  const id = useId()
  const { i18n } = useTranslation()
  const enabledTabs = tabs.filter(tab => !tab.disabled)
  const tabStop = enabledTabs.find(tab => tab.key === value) ?? enabledTabs[0]
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-b-2 border-line sm:gap-x-3">
        <div role="tablist" aria-label={label} className="flex min-w-0 flex-wrap gap-x-2 sm:gap-x-3">
          {tabs.map(tab => (
            <button key={tab.key} type="button" id={`${id}-${tab.key}`} role="tab" aria-controls={id}
              disabled={tab.disabled} data-testid={tab.testId}
              aria-selected={tab.key === value} tabIndex={tab === tabStop ? 0 : -1}
              className={clsx(
                "flex min-h-11 min-w-11 items-center gap-2 border-b-2 text-sm wrap-anywhere focus-visible:-outline-offset-2",
                tab.key === value ? "border-ink font-bold text-ink" : "border-transparent font-medium text-ink-subtle enabled:hover:text-ink",
                "disabled:cursor-not-allowed disabled:opacity-60",
              )}
              onClick={() => { if (tab.key !== value) onChange(tab.key) }}
              onKeyDown={event => {
                const index = enabledTabs.indexOf(tab)
                const n = enabledTabs.length
                const next = { ArrowLeft: (index + n - 1) % n, ArrowRight: (index + 1) % n, Home: 0, End: n - 1 }
                if (!Object.hasOwn(next, event.key)) return
                event.preventDefault()
                const target = enabledTabs[next[event.key as keyof typeof next]]
                if (!target) return
                document.getElementById(`${id}-${target.key}`)?.focus()
                if (target.key !== value) onChange(target.key)
              }}>
              {tab.label}
              {tab.count !== undefined && <span className="font-semibold tabular-nums">{tab.count.toLocaleString(i18n.language)}</span>}
            </button>
          ))}
        </div>
        {actions}
      </div>
      <div role="tabpanel" id={id} aria-labelledby={`${id}-${value}`}>{children}</div>
    </>
  )
}
