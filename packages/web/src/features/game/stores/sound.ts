import { create } from "zustand"

// Global mute toggle for all in-game sound. Persisted to localStorage so the
// player's preference survives reloads. Kept as a plain zustand store (mirrors
// the other game stores) with a tiny manual localStorage read/write rather than
// pulling in the persist middleware for a single boolean.
const LS_KEY = "rahoot_muted"

function readMuted(): boolean {
  try {
    return localStorage.getItem(LS_KEY) === "true"
  } catch {
    return false
  }
}

function writeMuted(muted: boolean): void {
  try {
    localStorage.setItem(LS_KEY, muted ? "true" : "false")
  } catch {
    // localStorage unavailable — silently skip
  }
}

interface SoundStore {
  muted: boolean
  localMuted: boolean
  displayMuted: boolean | null
  setDisplayMuted: (_muted: boolean | null) => void
  /** Follow the server without changing the preference stored on this device. */
  setLocalMuted: (_muted: boolean) => void
  /** Back to the preference of this device once the game is over. */
  restoreLocalMuted: () => void
  toggle: () => void
}

export const useSoundStore = create<SoundStore>((set) => {
  const localMuted = readMuted()
  return {
    muted: localMuted,
    localMuted,
    displayMuted: null,
    setDisplayMuted: (displayMuted) => set((state) => ({
      displayMuted,
      muted: displayMuted ?? state.localMuted,
    })),
    setLocalMuted: (localMuted) =>
      set((state) => ({ localMuted, muted: state.displayMuted ?? localMuted })),
    restoreLocalMuted: () =>
      set((state) => {
        const localMuted = readMuted()
        return { localMuted, muted: state.displayMuted ?? localMuted }
      }),
    toggle: () =>
      set((state) => {
        const localMuted = !state.localMuted
        writeMuted(localMuted)
        return { localMuted, muted: state.displayMuted ?? localMuted }
      }),
  }
})

// A second window of the same browser, such as the beamer, switches along. Without
// a key the whole storage was cleared.
if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key }) => {
    if (key === LS_KEY || key === null) {
      const localMuted = readMuted()
      useSoundStore.setState((state) => ({ localMuted, muted: state.displayMuted ?? localMuted }))
    }
  })
}
