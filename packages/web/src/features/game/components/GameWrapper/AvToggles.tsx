import Button from "@razzoozle/web/components/Button"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { useHapticsStore } from "@razzoozle/web/features/game/stores/haptics"
import {
  hapticConfirm,
  isHapticsSupported,
} from "@razzoozle/web/features/game/utils/haptics"
import { Vibrate, VibrateOff, Volume2, VolumeX } from "lucide-react"
import { useTranslation } from "react-i18next"

const AvToggles = ({ onMuteChange }: { onMuteChange?: (_muted: boolean) => void }) => {
  const { muted, toggle: toggleMuted } = useSoundStore()
  const { enabled: hapticsEnabled, toggle: toggleHaptics } = useHapticsStore()
  const hapticsSupported = isHapticsSupported()
  const { t } = useTranslation()

  return (
    <>
      {/* Global mute toggle — shown for both player and host chrome so
          anyone can silence the game. Wired to the persisted sound
          store. */}
      <Button
        variant="stage"
        size="icon"
        className="rounded-sm border-0"
        onClick={() => {
          toggleMuted()
          onMuteChange?.(useSoundStore.getState().muted)
        }}
        title={t(muted ? "game:controls.unmute" : "game:controls.mute")}
        aria-label={t(
          muted ? "game:controls.unmute" : "game:controls.mute",
        )}
      >
        {muted ? (
          <VolumeX aria-hidden />
        ) : (
          <Volume2 aria-hidden />
        )}
      </Button>
      {/* Haptics toggle — sits next to the global mute so any player
          (or host) can silence phone vibration. Wired to the persisted
          haptics store. */}
      <Button
        variant="stage"
        size="icon"
        className="rounded-sm border-0"
        disabled={!hapticsSupported}
        onClick={() => {
          const wasEnabled = hapticsEnabled
          toggleHaptics()
          if (!wasEnabled) hapticConfirm()
        }}
        title={
          !hapticsSupported
            ? t("game:controls.hapticsUnsupported", {
                defaultValue:
                  "Vibration auf diesem Gerät nicht unterstützt",
              })
            : t(
                hapticsEnabled
                  ? "game:controls.hapticsOff"
                  : "game:controls.hapticsOn",
              )
        }
        aria-label={t(
          hapticsEnabled
            ? "game:controls.hapticsOff"
            : "game:controls.hapticsOn",
        )}
      >
        {hapticsEnabled ? (
          <Vibrate aria-hidden />
        ) : (
          <VibrateOff aria-hidden />
        )}
      </Button>
    </>
  )
}

export default AvToggles
