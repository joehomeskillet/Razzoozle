import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react"
import { rowListClass } from "../rowStyles"

export interface WorkspaceListProps {
  label: string
  /** WorkspaceRows keyed by entity ID, in visible order. */
  children: ReactNode
}

const choices = 'button[aria-pressed]:enabled, button[role="checkbox"]:enabled'
const selectedChoice = '[aria-pressed="true"], [aria-checked="true"]'

function updateTabStop(root: HTMLDivElement, keepCurrent: boolean) {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>(choices))
  const current = buttons.find(button => button.tabIndex === 0)
  const selected = buttons.find(button => button.matches(selectedChoice))
  const next = (keepCurrent ? current : undefined) ?? selected ?? current ?? buttons[0]
  for (const button of buttons) button.tabIndex = button === next ? 0 : -1
}

/** One tab stop. Arrow keys move focus only. Enter or Space commits a choice. */
export function WorkspaceList({ label, children }: WorkspaceListProps) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = list.current!
    updateTabStop(root, root.contains(document.activeElement))
  })

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, target, currentTarget } = event
    if (!(target instanceof HTMLButtonElement) || event.defaultPrevented || target.closest('[role="menu"]')) return
    if (!key.startsWith("Arrow") && key !== "Home" && key !== "End") return
    const row = target.closest(".workspace-row")
    if (!row) return
    const horizontal = key === "ArrowLeft" || key === "ArrowRight"
    const buttons = horizontal
      ? Array.from(row.querySelectorAll<HTMLButtonElement>('button:enabled:not([role="menuitem"])')).filter(b => b.getClientRects().length)
      : Array.from(currentTarget.querySelectorAll<HTMLButtonElement>(choices))
    const index = buttons.indexOf(horizontal ? target : row.querySelector<HTMLButtonElement>(choices) ?? target)
    const count = buttons.length
    if (!count) return
    let next: number
    switch (key) {
      case "Home": next = 0; break
      case "End": next = count - 1; break
      case "ArrowLeft":
      case "ArrowUp": next = (index + count - 1) % count; break
      case "ArrowRight":
      case "ArrowDown": next = (index + 1) % count; break
      default: return
    }
    event.preventDefault()
    buttons[next].focus()
  }

  return (
    <div ref={list} role="group" aria-label={label} className={`workspace-list ${rowListClass}`} onKeyDown={navigate}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) updateTabStop(event.currentTarget, false)
      }}
      onFocus={event => {
        if (!event.target.matches(choices)) return
        const previous = event.currentTarget.querySelector<HTMLButtonElement>('button[tabindex="0"]')
        if (previous) previous.tabIndex = -1
        event.target.tabIndex = 0
      }}>
      {children}
    </div>
  )
}
