import { DoorOpen } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

import Button from "@razzoozle/web/components/Button"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { STAGE_TITLE } from "@razzoozle/web/features/game/utils/answers"

interface Props {
  // The player route forwards the GAME.RESET payload.
  data?: { message?: string }
  // The game goes on in another tab and can be taken back here.
  onResume?: () => void
}

// Give players the same next step whenever the room has closed.
const Ended = ({ onResume }: Props) => {
  const { t } = useTranslation()
  const reveal = useReveal()

  return (
    <motion.section
      className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center px-4"
      variants={reveal.container()}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={reveal.pop()} transition={reveal.spring}>
        <DoorOpen className="h-24 w-24 text-[color:var(--game-fg)]" aria-hidden />
      </motion.div>
      <motion.h2
        className={`mt-5 ${STAGE_TITLE}`}
        variants={reveal.item()}
        transition={reveal.spring}
      >
        {t(onResume ? "errors:game.openedInOtherTab" : "game:ended.byHost.title")}
      </motion.h2>
      {onResume ? (
        <motion.div className="mt-6" variants={reveal.item()} transition={reveal.spring}>
          <Button size="lg" onClick={onResume}>
            {t("game:ended.resumeHere")}
          </Button>
        </motion.div>
      ) : (
        <motion.p
          className="mt-4 text-center text-xl font-semibold text-balance text-game-fg/80 lg:text-stage-value"
          variants={reveal.item()}
          transition={reveal.spring}
        >
          {t("game:ended.byHost.hint")}
        </motion.p>
      )}
    </motion.section>
  )
}

export default Ended
