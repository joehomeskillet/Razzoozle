const isVisible = (element: HTMLElement) =>
  element.getClientRects().length > 0 &&
  element.ownerDocument.defaultView?.getComputedStyle(element).visibility === "visible"

const canFocus = (element: HTMLElement) =>
  !element.matches(':disabled, input[type="file"], input[type="hidden"]') &&
  !element.closest("[hidden], [inert]")

/** Find the control for a validator path, falling back within the same row first. */
export function issueTarget(frame: ParentNode, path: readonly PropertyKey[]): HTMLElement | undefined {
  const controls = Array.from(frame.querySelectorAll<HTMLElement>("[data-issue-path]"))
    .filter((element) => canFocus(element) && (isVisible(element) || element.closest("details:not([open])")))
  const atPath = (key: string) => controls.find((element) => element.getAttribute("data-issue-path") === key) ??
    controls.find((element) => element.getAttribute("data-issue-path")?.startsWith(`${key}.`))

  if (path.length > 0) {
    const exact = atPath(path.map(String).join("."))
    if (exact) return exact

    // A removed option has no control. Stay in its row before trying the whole field.
    if (path.length > 2 && typeof path[1] === "number") {
      const row = atPath(path.slice(0, 2).map(String).join("."))
      if (row) return row
    }
    if (path.length > 1) {
      const field = atPath(String(path[0]))
      if (field) return field
    }
  }

  return Array.from(frame.querySelectorAll<HTMLElement>("input"))
    .find((element) => canFocus(element) && !element.closest("details:not([open])") && isVisible(element))
}
