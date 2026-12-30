const hostPopoverBase =
  "absolute right-0 z-30 mt-2 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-8rem)] overflow-y-auto " +
  "rounded-theme border border-hairline bg-surface p-4 text-left text-field-ink shadow-flat " +
  "max-sm:inset-x-0 max-sm:top-full max-sm:mx-auto supports-[height:100dvh]:max-h-[calc(100dvh-8rem)]"

export const hostPopover = `${hostPopoverBase} w-80`
export const hostPopoverWide = `${hostPopoverBase} w-112`

// The panel is anchored to the toolbar button (`right-0`). Chrome 100 has no
// anchor positioning, so this shift keeps the 1rem side clearance from design.md.
export function placeHostPopover(panel: HTMLElement): void {
  if (typeof panel.getBoundingClientRect !== "function") return
  const root = globalThis.document?.documentElement
  const measure = globalThis.getComputedStyle
  const viewport = globalThis.window?.innerWidth ?? 0
  if (!root || typeof measure !== "function" || !(viewport > 0)) return

  const font = Number.parseFloat(measure(root).fontSize)
  const margin = Number.isFinite(font) && font > 0 ? font : 16

  panel.style.transform = ""
  panel.style.width = ""
  panel.style.maxWidth = ""

  let box = panel.getBoundingClientRect()
  if (!(box.width > 0)) return

  const available = viewport - margin * 2
  if (box.width > available && available > 0) {
    const width = `${available}px`
    panel.style.width = width
    panel.style.maxWidth = width
    box = panel.getBoundingClientRect()
  }

  const shift =
    box.left < margin
      ? margin - box.left
      : box.right > viewport - margin
        ? viewport - margin - box.right
        : 0
  if (shift !== 0) panel.style.transform = `translateX(${shift}px)`
}
