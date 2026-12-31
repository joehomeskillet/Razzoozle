import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import ActionFooter, { type ActionFooterProps } from "@razzoozle/web/components/ui/ActionFooter"
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import "./workspace.css"

type OpenDetail = (trigger: HTMLElement) => void

export interface WorkspaceSplitProps {
  /** The left side owns selection. Call openDetail only on explicit activation. */
  children: (openDetail: OpenDetail) => ReactNode
  sheetTitle: string
  /** ID of the shown entry. A new one starts at the top again. */
  detailKey: string | number | null | undefined
  /** One instance, shared by the desktop column and the mobile dialog. */
  detail: ReactNode
  /** A portalled dialog opened from the detail owns dismissal until it closes. */
  overlayOpen?: boolean
  /** Quiz only. The shell owns the single footer, including its safe area. */
  mobileFooter?: (openDetail: OpenDetail, sheetOpen: boolean) => Pick<ActionFooterProps, "context" | "secondaryActions" | "primaryAction">
}

const desktop = "(min-width: 961px)"

export function WorkspaceSplit({ children, sheetTitle, detailKey, detail, overlayOpen, mobileFooter }: WorkspaceSplitProps) {
  const titleId = useId()
  const [wide, setWide] = useState(() => globalThis.matchMedia?.(desktop).matches ?? true)
  const [open, setOpen] = useState(false)
  const [visited, setVisited] = useState(wide)
  const [host] = useState(() => globalThis.document?.createElement("div"))
  const column = useRef<HTMLElement>(null)
  const opener = useRef<HTMLElement>(null)
  const hasDetail = detail != null
  const showSheet = !wide && open && hasDetail

  useLayoutEffect(() => {
    const media = window.matchMedia(desktop)
    const resize = () => {
      const panel = column.current
      if (!media.matches && panel?.contains(document.activeElement)) {
        panel.parentElement?.querySelector<HTMLElement>('.workspace-row button[tabindex="0"]')?.focus()
      }
      setWide(media.matches)
      if (media.matches) {
        setVisited(true)
        setOpen(false)
      }
    }
    resize()
    media.addEventListener("change", resize)
    return () => media.removeEventListener("change", resize)
  }, [])

  // Keep the column beside the list and let tall details scroll within it.
  useLayoutEffect(() => {
    const detail = column.current!
    const panel = detail.closest(".console-scroll")
    if (!wide || !hasDetail || !panel) return
    const fit = () => {
      const top = Math.max(0, Math.ceil(detail.getBoundingClientRect().top - panel.getBoundingClientRect().top))
      detail.style.maxHeight = Math.max(0, panel.clientHeight - top) + "px"
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(panel)
    panel.addEventListener("scroll", fit, { passive: true })
    return () => {
      observer.disconnect()
      panel.removeEventListener("scroll", fit)
      detail.style.removeProperty("max-height")
    }
  }, [wide, hasDetail])

  useLayoutEffect(() => {
    if (!hasDetail) setOpen(false)
    if (!showSheet && host) column.current?.appendChild(host)
  }, [host, showSheet, hasDetail])


  useLayoutEffect(() => {
    column.current!.scrollTop = 0
    const body = host?.closest("[data-dialog-body]")
    if (body) body.scrollTop = 0
  }, [host, detailKey])

  // A portal keeps state only while its target stays the same. Move the target,
  // including uncontrolled fields, instead of swapping two React subtrees.
  const attach = useCallback((sheet: HTMLDivElement | null) => {
    if (host && sheet) sheet.appendChild(host)
  }, [host])

  const openDetail: OpenDetail = trigger => {
    if (wide) return
    opener.current = trigger
    setVisited(true)
    setOpen(true)
  }

  return (
    <div className="workspace-split flex min-w-0 items-start gap-6">
      <div className="min-w-0 flex-1">{children(openDetail)}</div>
      <aside ref={column} aria-label={sheetTitle} hidden={!wide || !hasDetail} tabIndex={0}
        className="workspace-split-column sticky top-0 w-1/3 min-w-90 overflow-y-auto" />
      {visited && host && (!mobileFooter || wide || showSheet) && createPortal(detail, host)}
      <DialogPanel
        open={showSheet} onOpenChange={next => { if (next || !overlayOpen) setOpen(next) }}
        size="sheet" titleId={titleId} title={sheetTitle}
        onInteractOutside={(event) => {
          // The confirmation may close on click before Radix delivers the outside interaction.
          const target = event.detail.originalEvent.target
          if (overlayOpen || (target instanceof Element && target.closest('[role="alertdialog"], [role="dialog"], [role="menu"]'))) {
            event.preventDefault()
          }
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          const page = column.current?.closest(".workspace")
          const target = opener.current?.isConnected ? opener.current
            : page?.querySelector<HTMLElement>('.workspace-row button[tabindex="0"]') ?? page?.querySelector("h1")
          target?.focus({ preventScroll: true })
        }}
      >
        <div ref={attach} />
      </DialogPanel>
      {!wide && mobileFooter && <ActionFooter {...mobileFooter(openDetail, showSheet)} className="workspace workspace-footer" />}
    </div>
  )
}
