import { useLayoutEffect, useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

interface BulkNamePreviewProps<T> {
  items: readonly T[]
  showAll?: boolean
  getName: (item: T) => ReactNode
  children: ReactNode
}

export default function BulkNamePreview<T>({ items, showAll, getName, children }: BulkNamePreviewProps<T>) {
  const { t } = useTranslation()
  const preview = useRef<HTMLSpanElement>(null)
  const names = (showAll ? items : items.slice(0, 5)).map(getName)
  const hasNames = names.length > 0
  const remaining = items.length - names.length

  // Five allowed titles (255 characters) wrap onto many lines. The preview is
  // its own keyboard scrollport (D28). AlertDialog has no max height, so the
  // open dialog is capped to the viewport; otherwise the actions sit outside
  // a short screen with nothing to scroll.
  useLayoutEffect(() => {
    const dialog = preview.current?.closest("[role='alertdialog']")
    if (!dialog) return
    dialog.classList.add("console-scroll", "max-h-dvh", "overflow-y-auto")
    return () => {
      dialog.classList.remove("console-scroll", "max-h-dvh", "overflow-y-auto")
    }
  }, [hasNames])

  if (!hasNames) return children
  return (
    <>
      <span
        ref={preview}
        tabIndex={0}
        data-bulk-preview="true"
        className="console-scroll block max-h-40 overflow-y-auto break-words text-ink-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
      >
        {names.map((name, index) => <span key={index} className="block">{name}</span>)}
        {remaining > 0 && <span className="block">{t("manager:bulk.andNMore", { count: remaining })}</span>}
      </span>
      <span className="mt-4 block">{children}</span>
    </>
  )
}
