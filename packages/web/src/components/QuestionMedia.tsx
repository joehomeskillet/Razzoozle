import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionMedia as QuestionMediaType } from "@razzoozle/common/types/game"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"

interface Props {
  media?: QuestionMediaType
  alt?: string
}

// Answering handsets. Beamer (/display, /satellite) and the host stage
// (/party/manager) keep the previous autoplay. Anywhere else (editor, study)
// stays on that path too.
const isAnsweringDevicePath = (pathname: string): boolean => {
  if (
    pathname.startsWith("/party/manager") ||
    pathname.startsWith("/display") ||
    pathname.startsWith("/satellite")
  ) {
    return false
  }
  if (pathname.startsWith("/party/")) return true
  return /^\/quizz\/[^/]+\/(?:solo|practice|assignment)(?:\/|$)/.test(pathname)
}

const isAnsweringDevice = (): boolean => {
  if (typeof window === "undefined") return false
  const pathname = window.location?.pathname
  return typeof pathname === "string" && isAnsweringDevicePath(pathname)
}

const QuestionMedia = ({
  media,
  alt = "",
}: Props) => {
  // Global mute gate: when the player has muted in-game sound, autoplaying
  // question media must be silent too. `controls` stays so a user can manually
  // unmute an individual clip.
  const muted = useSoundStore((s) => s.muted)
  const answeringDevice = isAnsweringDevice()

  if (media?.type === MEDIA_TYPES.IMAGE) {
    // Fixed frame so the answers below do not jump when the file decodes.
    if (answeringDevice) {
      return (
        <div className="mx-auto h-60 w-full sm:h-100">
          <img
            alt={alt}
            src={media.url}
            className="h-full w-full rounded-md object-contain"
          />
        </div>
      )
    }
    return (
      <img
        alt={alt}
        src={media.url}
        className="max-h-60 w-auto rounded-md sm:max-h-100"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    if (answeringDevice) {
      return (
        <video
          className="mx-auto aspect-video h-auto w-full max-h-60 rounded-md object-contain sm:max-h-100"
          src={media.url}
          playsInline
          preload="metadata"
          controls
          muted={muted}
        />
      )
    }
    return (
      <video
        className="m-4 mb-2 aspect-video max-h-60 w-auto rounded-md px-4 sm:max-h-100"
        src={media.url}
        autoPlay
        playsInline
        controls
        muted={muted}
      />
    )
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return (
      <audio
        className="m-4 mb-2 w-auto rounded-md"
        src={media.url}
        autoPlay
        controls
        muted={muted}
      />
    )
  }

  return null
}

export default QuestionMedia
