import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionMedia as QuestionMediaType } from "@razzoozle/common/types/game"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import type { CSSProperties } from "react"

interface Props {
  media?: QuestionMediaType
  alt?: string
  reserveImageSpace?: boolean
  /** Limits images and videos where they stand beside other controls. */
  maxHeight?: string
  /** Off where several questions stand below each other. */
  autoPlayAudio?: boolean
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

// The ratio holds the place, so the answers do not jump when the file loads.
// On phones the width follows the viewport height, which leaves room for the
// answers. Inside a `fitContent` stage, QuestionStage overrides these sizes, so
// the media must stay its direct child.
const ANSWERING_MEDIA_CLASS =
  "mx-auto aspect-video max-h-60 w-full max-w-stage-media rounded-md object-contain sm:max-h-100 sm:[@media(min-height:40rem)]:max-w-none"

const QuestionMedia = ({
  media,
  alt = "",
  reserveImageSpace = false,
  maxHeight,
  autoPlayAudio = true,
}: Props) => {
  // Global mute gate: when the player has muted in-game sound, autoplaying
  // question media must be silent too. `controls` stays so a user can manually
  // unmute an individual clip.
  const muted = useSoundStore((s) => s.muted)
  const answeringDevice = isAnsweringDevice()

  if (media?.type === MEDIA_TYPES.IMAGE) {
    const imageAlt = mathToPlain(alt)
    if (reserveImageSpace) {
      return (
        <img
          alt={imageAlt}
          src={media.url}
          className={`mx-auto w-full rounded-md object-contain lg:h-(--question-preview-height-lg) ${
            answeringDevice
              ? "aspect-video max-h-60 max-w-stage-media sm:h-(--question-preview-height) sm:max-h-none sm:max-w-none"
              : "h-(--question-preview-height)"
          }`}
          style={{
            "--question-preview-height": "28vh",
            // The header, two question lines, timer and name bar need room on short laptops.
            "--question-preview-height-lg": answeringDevice ? "clamp(28vh, 100vh - 25rem, 42vh)" : "42vh",
          } as CSSProperties}
        />
      )
    }
    if (answeringDevice) {
      return <img alt={imageAlt} src={media.url} className={ANSWERING_MEDIA_CLASS} />
    }
    return (
      <img
        alt={imageAlt}
        src={media.url}
        className="max-h-60 w-auto rounded-md sm:max-h-100"
        style={{ maxHeight }}
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    if (answeringDevice) {
      return (
        <video
          className={ANSWERING_MEDIA_CLASS}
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
        className={maxHeight
          ? "aspect-video w-auto max-w-full rounded-md"
          : "m-4 mb-2 aspect-video max-h-60 w-auto rounded-md px-4 sm:max-h-100"}
        style={{ maxHeight }}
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
        // No w-auto: it drops the browser's default width and hides the controls.
        className="mx-auto my-2 w-full max-w-md rounded-md"
        src={media.url}
        autoPlay={autoPlayAudio}
        controls
        muted={muted}
      />
    )
  }

  return null
}

export default QuestionMedia
