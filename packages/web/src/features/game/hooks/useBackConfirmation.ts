import { useBlocker, type ShouldBlockFn } from "@tanstack/react-router"

// Only the browser's Back button asks. In-app navigations (reset, exit button)
// must go through, and TanStack rolls a blocked history step back with a fixed
// `history.go(1)`, which is only correct for a single step back.
const shouldBlock: ShouldBlockFn = ({ action }) => action === "BACK"

/**
 * Holds a browser Back on a running game until the user decides. While
 * `status === "blocked"`, call `proceed()` to leave or `reset()` to stay.
 */
export const useBackConfirmation = (active: boolean) =>
  useBlocker({
    shouldBlockFn: shouldBlock,
    disabled: !active,
    // Reload/close is safe: both routes reconnect to the game on load.
    enableBeforeUnload: false,
    withResolver: true,
  })
