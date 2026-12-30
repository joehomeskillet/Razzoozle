import Button from "@razzoozle/web/components/Button"
import clsx from "clsx"
import { Pause, Play } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  /** Host only. Displays show the notice without a button. */
  onResume?: () => Promise<unknown>
  /** The notice is the whole screen: in the flow it ends above the landscape and can scroll. */
  inline?: boolean
}

/**
 * The pause over a running experience scene, and the paused screen of a classic
 * game (states/Paused.tsx for phones and displays). The scene stays mounted below
 * it, and the host toolbar stays within reach.
 */
export function ExperiencePauseNotice({ onResume, inline = false }: Props) {
  const { t } = useTranslation()
  const [pending, setPending] = useState(false)

  const resume = async () => {
    if (pending) return
    setPending(true)
    try {
      await onResume?.()
    } finally {
      setPending(false)
    }
  }

  return (
    <div
      className={clsx(
        "flex items-center justify-center",
        inline ? "flex-1 sm:p-4" : "pointer-events-none absolute inset-0 z-20 p-4",
      )}
    >
      <div className="pointer-events-auto flex max-w-4xl flex-col items-center gap-5 rounded-theme border border-hairline bg-surface p-6 text-center text-field-ink shadow-flat [@media(height<34rem)]:p-4 md:p-10">
        {/* A phone announces its screens itself (pages/party/$gameId.tsx). */}
        <div role={inline ? undefined : "status"} className="flex flex-col items-center gap-4">
          <Pause className="size-14 [@media(height<34rem)]:hidden md:size-20" aria-hidden />
          <h2 className="text-3xl font-bold wrap-anywhere md:text-4xl lg:text-5xl">
            {t("game:pause.paused")}
          </h2>
          {!onResume && (
            <p className="text-xl font-semibold lg:text-3xl">
              {t("game:pause.resumeHint")}
            </p>
          )}
        </div>
        {onResume && (
          <Button
            data-testid="resume-game"
            variant="primary"
            size="lg"
            className="text-stage-label"
            classNameContent="[&>svg]:size-[1em]"
            aria-disabled={pending}
            onClick={resume}
          >
            <Play className="size-5" aria-hidden />
            {t("game:pause.resumeGame")}
          </Button>
        )}
      </div>
    </div>
  )
}
