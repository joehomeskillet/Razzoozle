import { EVENTS } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { STAGE_TITLE } from "@razzoozle/web/features/game/utils/answers"
import { hapticCountdown } from "@razzoozle/web/features/game/utils/haptics"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { AnimatePresence, motion } from "motion/react"
import { useState } from "react"

interface Props {
  data: CommonStatusDataMap["SHOW_START"]
}

const Start = ({ data: { time, subject } }: Props) => {
  const [showTitle, setShowTitle] = useState(true)
  const [cooldown, setCooldown] = useState(time)
  const reveal = useReveal()

  const sfxBoump = useSfx(useSoundUrl("boump"), 0.2)

  useEvent(EVENTS.GAME.START_COOLDOWN, () => {
    sfxBoump()
    setShowTitle(false)
  })

  useEvent(EVENTS.GAME.COOLDOWN, (sec) => {
    sfxBoump()
    if (sec <= 3) hapticCountdown()
    setCooldown(sec)
  })

  return (
    <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center">
      {showTitle ? (
        <h2 className={`anim-show ${STAGE_TITLE}`}>
          {subject}
        </h2>
      ) : (
        <div className="anim-show relative flex items-center justify-center">
          <div
            className="aspect-square h-32 rounded-theme bg-brand-primary transition-transform md:h-60 lg:h-[clamp(15rem,30vh,28rem)]"
            style={{
              transform: `rotate(${45 * (time - cooldown)}deg)`,
            }}
          />
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={cooldown}
              variants={reveal.pop()}
              initial="hidden"
              animate="visible"
              transition={reveal.snap}
              className="absolute text-6xl font-bold text-primary-contrast-text tabular-nums md:text-8xl lg:text-[clamp(6rem,15vh,16rem)]"
            >
              {cooldown}
            </motion.span>
          </AnimatePresence>
        </div>
      )}
    </section>
  )
}

export default Start
