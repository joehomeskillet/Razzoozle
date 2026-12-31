import type { MediaMeta } from "@razzoozle/common/types/media"
import { type MouseEvent, useEffect, useState } from "react"

export const useMediaSelection = ({
  filtered,
  known,
  deleteMedia,
}: {
  /** The visible cards. */
  filtered: MediaMeta[]
  /** Every picture known to exist, filtered or not. */
  known: MediaMeta[]
  deleteMedia: (ids: string[], onSettled?: (summary: { failed: number }) => void) => void
}) => {
  // Multi-select state keyed by media id. `anchor` is the pivot for Shift+click
  // range selection (set on the last plain/ctrl click). Pattern mirrors
  // QuizzEditorSidebar, but indexed by stable ids since `filtered` reorders.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)

  // A filter only hides a selected picture. Drop it once it no longer exists.
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) {
        return prev
      }

      const live = new Set(known.filter(item => item.canDelete !== false).map(item => item.id))
      const next = new Set([...prev].filter((id) => live.has(id)))

      return next.size === prev.size ? prev : next
    })
  }, [known])

  const clearSelection = () => {
    setSelected(new Set())
    setAnchor(null)
  }

  const allSelected = filtered.length > 0 && filtered.every((item) => selected.has(item.id))

  // Like useEntitySelection: only the visible cards join or leave.
  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev)

      for (const { id } of filtered) {
        if (allSelected) {
          next.delete(id)
        } else {
          next.add(id)
        }
      }

      return next
    })
    setAnchor(null)
  }

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)

      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }

      return next
    })
    setAnchor(id)
  }

  const selectedItems = known.filter(item => selected.has(item.id) && item.canDelete !== false)
  const handleBulkDelete = (event?: MouseEvent) => {
    event?.preventDefault()
    const ids = selectedItems.map(item => item.id)
    if (ids.length === 0) return
    deleteMedia(ids, (summary) => {
      // Each acknowledged deletion already prunes its id via known.
      if (summary.failed === 0) setBulkDeleteOpen(false)
    })
  }

  // Card click → toggle membership. Plain click toggles a single card; Shift
  // selects the contiguous range from the anchor; Ctrl/Cmd toggles too. Range
  // operates over the currently filtered order so it matches what the user sees.
  const handleCardSelect =
    (id: string) => (event: MouseEvent<HTMLButtonElement>) => {
      if (event.shiftKey && anchor) {
        const order = filtered.map((item) => item.id)
        const from = order.indexOf(anchor)
        const to = order.indexOf(id)

        if (from !== -1 && to !== -1) {
          const lo = Math.min(from, to)
          const hi = Math.max(from, to)
          // Union the range with the existing selection so shift-click extends
          // rather than replaces what the user already picked.
          setSelected((prev) => {
            const next = new Set(prev)
            for (const rangeId of order.slice(lo, hi + 1)) {
              next.add(rangeId)
            }

            return next
          })

          return
        }
      }

      toggleSelect(id)
    }

  const selectionActive = selected.size > 0

  return {
    allSelected,
    bulkDeleteOpen,
    clearSelection,
    handleBulkDelete,
    handleCardSelect,
    selected,
    selectedItems,
    selectionActive,
    setBulkDeleteOpen,
    toggleAll,
  }
}
