import { EVENTS } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { NoLandscape } from "@razzoozle/web/components/landscapeFit"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { StageFigure } from "@razzoozle/web/features/game/components/stage/StageFigure"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { hapticCountdown } from "@razzoozle/web/features/game/utils/haptics"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import clsx from "clsx"
import { motion } from "motion/react"
import { useLayoutEffect, useRef, useState } from "react"

interface Props {
  data: CommonStatusDataMap["SHOW_START"] & { witnessedStart?: boolean }
}

/** Line height of the digit. */
const DIGIT_LINE = .86

const Start = ({ data: { time, subject, witnessedStart } }: Props) => {
  const [showTitle, setShowTitle] = useState(true)
  const [cooldown, setCooldown] = useState(time)
  const [witnessed] = useState(witnessedStart)
  const [digitRoom, setDigitRoom] = useState(0)
  const board = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const figures = useCharactersOn("lobby", "stage")
  const reveal = useReveal()

  const sfxBoump = useSfx(useSoundUrl("boump"), 0.2)

  useEvent(EVENTS.GAME.START_COOLDOWN, () => {
    sfxBoump()
    setShowTitle(false)
  })

  useEvent(EVENTS.GAME.COOLDOWN, (sec) => {
    sfxBoump()
    if (sec <= 3) hapticCountdown()
    // A display joining during the countdown can miss START_COOLDOWN.
    setShowTitle(false)
    setCooldown(sec)
  })

  useLayoutEffect(() => {
    const title = heading.current
    const area = board.current
    if (!title || !area) return
    const fit = () => {
      title.style.fontSize = ""
      const size = parseFloat(getComputedStyle(title).fontSize)
      const lines = () => title.offsetHeight / parseFloat(getComputedStyle(title).lineHeight)
      const maxLines = showTitle ? 3.5 : 2.5
      const minimum = Math.max(26, window.innerWidth * .0191)
      for (let px = size; px > minimum && lines() > maxLines;) {
        px = Math.max(minimum, Math.floor(px * .85))
        title.style.fontSize = `${px}px`
      }
      if (showTitle) return
      // Below the toolbar of the host the board is lower than the window that the token measures.
      const { paddingTop, paddingBottom, rowGap } = getComputedStyle(area)
      const room = [paddingTop, paddingBottom, rowGap].reduce((rest, space) => rest - parseFloat(space), area.clientHeight - title.offsetHeight)
      setDigitRoom(Math.max(26, Math.floor(room / DIGIT_LINE)))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(area)
    void document.fonts.ready.then(() => { if (title.isConnected) fit() })
    return () => observer.disconnect()
  }, [subject, showTitle, figures])

  return (
    <section ref={board} className={clsx(
      "relative -mx-4 -mt-2 -mb-4 flex flex-1 px-(--stage-pad) text-scene-fg",
      showTitle ? "items-end gap-[1vw] overflow-x-clip pt-[3vh] pb-[12vh]" : "min-h-0 flex-col justify-between gap-[1.6vh] pt-[3vh] pb-[6vh]",
    )}>
      <NoLandscape />
      <h2 ref={heading} className={clsx(
        "relative z-1 min-w-0 wrap-anywhere hyphens-auto",
        showTitle ? "flex-1 text-stage-hero leading-[1.05] font-extrabold" : "shrink-0 text-stage-title leading-tight font-bold",
      )}>{subject}</h2>
      {showTitle && figures !== "off" && (
        <StageFigure data-testid="start-figure" pose="start" moves={figures === "full" && witnessed} />
      )}
      {!showTitle && (
        <motion.span
          key={cooldown}
          data-testid="start-countdown"
          variants={reveal.pop(.97)}
          initial={reveal.reduced ? false : "hidden"}
          animate="visible"
          transition={reveal.snap}
          // The line is lower than the letters of the font: without the clip the board could scroll.
          className="self-start overflow-hidden text-stage-number font-extrabold tabular-nums"
          style={{ lineHeight: DIGIT_LINE, fontSize: digitRoom ? `min(var(--text-stage-number), ${digitRoom}px)` : undefined }}
        >
          {cooldown}
        </motion.span>
      )}
    </section>
  )
}

export default Start
