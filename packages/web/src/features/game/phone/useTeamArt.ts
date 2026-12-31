import { useCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import { useKeyboard } from "./useKeyboard"

/** Which team animals a phone shows: heads from a height of 480 px on, crests from 700 px on. */
export function useTeamArt(place: "lobby" | "moment") {
  const mode = useCharacters(place)
  const still = useMotionReduced()
  const { height } = useKeyboard()
  // Large type leaves less room, as in FitText.
  const type = parseFloat(globalThis.getComputedStyle?.(document.documentElement).fontSize ?? "16") / 16
  const shown = mode !== "off"
  return { heads: shown && height >= 480 * type, crests: shown && height >= 700 * type, moves: mode === "full" && !still }
}
