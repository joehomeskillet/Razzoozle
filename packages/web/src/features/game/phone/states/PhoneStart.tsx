import { EVENTS } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { RichText } from "@razzoozle/web/components/RichText"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { hapticCountdown } from "@razzoozle/web/features/game/utils/haptics"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { useState, type JSX } from "react"
import { useTranslation } from "react-i18next"
import { Board } from "../Board"
import { FitText } from "../FitText"

/** Countdown. The subject stays beside the number. No landscape (board 47). */
export function PhoneStart({ data }: { data: CommonStatusDataMap["SHOW_START"] }): JSX.Element {
  const { t } = useTranslation()
  const [seconds, setSeconds] = useState(data.time)
  const beat = useSfx(useSoundUrl("boump"), 0.2)
  useEvent(EVENTS.GAME.START_COOLDOWN, () => { beat() })
  useEvent(EVENTS.GAME.COOLDOWN, (sec: number) => {
    beat()
    if (sec <= 3) hapticCountdown()
    setSeconds(sec)
  })

  return (
    <Board
      tone="scene"
      edge={60}
      landscape={false}
      above={
        <>
          <h1 data-testid="start-subject" className="phone-word mb-auto">
            <RichText text={data.subject} />
          </h1>
          <FitText text={String(seconds)} max={160} min={48} className="font-extrabold leading-none" />
        </>
      }
      below={
        <>
          {data.questionCount != null && (
            <p className="phone-word">{t("game:phone.start.questions", { count: data.questionCount })}</p>
          )}
          <p className="phone-text">{t("game:phone.start.look")}</p>
        </>
      }
    />
  )
}
