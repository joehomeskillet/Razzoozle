/**
 * SDD docs/specs/manager-row-system.md §9 (R15) — geteilte Listen-Entry-Motion
 * Konsumenten: SelectQuizz, Results, QuizzList, Catalog, Submissions, Media, Templates
 */

const visited = new Set<string>()

export function resetListMotion() {
  visited.clear()
}

// Moving a keyed row during sorting would restart its CSS animation.
function clearEntry(this: HTMLElement, event: AnimationEvent) {
  if (event.target !== this || event.animationName !== "console-enter") return
  this.style.animation = ""
  this.style.animationDelay = ""
  this.removeEventListener("animationend", clearEntry)
  this.removeEventListener("animationcancel", clearEntry)
}

// Only the rows mounted with the first non-empty batch get a CSS animation.
// Filter results and rows inserted later never inherit it from the container.
export function listMotion(tab: string, count: number) {
  return (list: HTMLElement | null) => {
    if (!list || !count || visited.has(tab)) return
    visited.add(tab)
    for (let index = 0; index < Math.min(count, list.children.length); index++) {
      const row = list.children[index] as HTMLElement
      row.addEventListener("animationend", clearEntry)
      row.addEventListener("animationcancel", clearEntry)
      row.style.animation = "var(--animate-console-enter)"
      row.style.animationDelay = `${Math.min(index, 4) * 30}ms`
    }
  }
}
