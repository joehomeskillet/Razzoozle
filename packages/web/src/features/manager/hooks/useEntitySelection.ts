import { useEffect, useState } from "react"

/**
 * Generic multi-select state for manager list/grid views, generalized from
 * ConfigMedia's useMediaSelection but decoupled from media/socket concerns.
 *
 * - Selection is a Set of caller-supplied ids (string or number).
 * - `visibleIds` are the selectable rows the filter shows: "select all" only
 *   adds or removes these.
 * - `existingIds` are all selectable ids, filtered or not. Only an id missing
 *   here, e.g. after a delete, leaves the selection.
 * - Anchor/Shift-click range selection is intentionally NOT here — that stays
 *   a per-feature concern (see ConfigMedia's useMediaSelection).
 */
export function useEntitySelection<Id extends string | number>(
  visibleIds: Id[],
  existingIds: Id[],
) {
  const [selected, setSelected] = useState<Set<Id>>(new Set())

  // Drop selected ids that no longer exist (e.g. after a delete or list
  // refresh) so the selection set can't accumulate stale entries.
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) {
        return prev
      }

      const live = new Set(existingIds)
      const next = new Set([...prev].filter((id) => live.has(id)))

      return next.size === prev.size ? prev : next
    })
  }, [existingIds])

  const isSelected = (id: Id) => selected.has(id)

  const toggle = (id: Id) => {
    setSelected((prev) => {
      const next = new Set(prev)

      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }

      return next
    })
  }

  // Every visible id selected → drop these; otherwise add them. Selected ids
  // behind the filter stay either way.
  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      const drop = visibleIds.every((id) => prev.has(id))

      for (const id of visibleIds) {
        if (drop) {
          next.delete(id)
        } else {
          next.add(id)
        }
      }

      return next
    })
  }

  const clear = () => setSelected(new Set())

  const deselect = (ids: readonly Id[]) => {
    if (ids.length === 0) return
    const drop = new Set(ids)
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => !drop.has(id)))
      return next.size === prev.size ? prev : next
    })
  }

  const selectionActive = selected.size > 0
  const visibleCount = selectionActive
    ? visibleIds.reduce<number>((n, id) => n + Number(selected.has(id)), 0)
    : 0
  const allSelected = visibleCount > 0 && visibleCount === visibleIds.length
  const someSelected = selected.size > 0 && !allSelected

  return {
    allSelected,
    clear,
    deselect,
    hiddenCount: selected.size - visibleCount,
    isSelected,
    selected,
    selectionActive,
    someSelected,
    toggle,
    toggleAll,
  }
}

/**
 * What exists as far as this page knows, after a list arrived. The server sends
 * own and shared entries as separate lists; only the complete one proves that
 * an entry is gone.
 */
export const mergeKnown = <T extends { id: string }>(
  known: T[],
  list: T[],
  complete: boolean,
): T[] => {
  if (complete) return list
  const listed = new Set(list.map(({ id }) => id))
  return [...list, ...known.filter(({ id }) => !listed.has(id))]
}
