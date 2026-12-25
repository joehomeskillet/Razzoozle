// Wave C step 2 (PLAYBACK) — resolve SFX URLs from the active theme with a
// fallback to the bundled defaults. A theme may override a slot with a served
// asset ref; a null override (or an absent/old theme.json) falls back to the
// bundled /sounds/x.mp3, keeping playback a no-op until a sound pack is set.
import {
  SOUND_DEFAULTS,
  type SoundSlot,
} from "@razzoozle/common/constants"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { loadClip } from "@razzoozle/web/features/game/utils/useSfx"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useEffect } from "react"

// Subscribes to the active theme, so a caller gets the new sound when the slot's
// resolved url changes.
export const useSoundUrl = (slot: SoundSlot): string =>
  useThemeStore((s) => s.theme.sounds?.[slot]) ?? SOUND_DEFAULTS[slot]

/** The podium's cues, one per reveal step. */
export const PODIUM_SLOTS = [
  "podiumThree",
  "podiumSecond",
  "podiumSnearRoll",
  "podiumFirst",
] as const satisfies readonly SoundSlot[]

/**
 * Loads the podium's cues ahead, so each one starts on its step together with
 * confetti and haptics. Clips are cached, so calling this twice costs nothing.
 */
export const usePodiumSoundPreload = (active = true) => {
  const sounds = useThemeStore((s) => s.theme.sounds)
  const muted = useSoundStore((s) => s.muted)

  useEffect(() => {
    if (!active || muted) return
    for (const slot of PODIUM_SLOTS) {
      loadClip(sounds?.[slot] ?? SOUND_DEFAULTS[slot]).catch(() => {})
    }
  }, [active, muted, sounds])
}
