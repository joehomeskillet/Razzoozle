import type { Theme } from "@razzoozle/common/types/theme"
import { Brand } from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import Input from "@razzoozle/web/components/Input"
import { Landscape } from "@razzoozle/web/components/Landscape"
import { landscapeHeight } from "@razzoozle/web/components/landscapeFit"
import { DURATION, reducedVariants, useReveal } from "@razzoozle/web/features/game/animation/presets"
import { primaryContrast, type Scene } from "@razzoozle/web/features/theme/apply"
import { motion } from "motion/react"
import { useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

const SIZES = {
  stage: { width: 1366, height: 768 },
  phone: { width: 390, height: 844 },
} as const

interface ScreenProps {
  surface: keyof typeof SIZES
  scene: Scene
  /** A stored design can have switched it off. */
  landscape: boolean
  children: ReactNode
}

/** A screen in its real size, shrunk to the room there is. Only a picture: nothing in it can be used. */
const Screen = ({ surface, scene, landscape, children }: ScreenProps) => {
  const { t } = useTranslation()
  const { width, height } = SIZES[surface]
  const frame = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setScale(entry!.contentRect.width / width))
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [width])

  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-sm font-medium text-ink-muted">{t(`manager:design.${surface}`)}</figcaption>
      <div
        ref={frame}
        aria-hidden
        className="pointer-events-none relative overflow-hidden rounded-lg outline-1 -outline-offset-1 outline-hairline select-none"
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        <div
          className="scene-preview game-field absolute top-0 left-0 origin-top-left text-scene-fg"
          data-scene={scene}
          style={{ width, height, transform: `scale(${scale})` }}
        >
          {children}
          {landscape && (
            <div className="absolute inset-x-0 bottom-0" style={{ height: landscapeHeight(scene, surface, "full", width, height) }}>
              <Landscape surface={surface} />
            </div>
          )}
        </div>
      </div>
    </figure>
  )
}

interface DesignPreviewProps {
  /** The unsaved design. It stays in here: the console and the page keep theirs. */
  draft: Theme
  /** Plays the movement of the draft again whenever it changes. */
  playKey: number
}

/** The waiting room and joining, drawn with the parts of the game. */
export function DesignPreview({ draft, playKey }: DesignPreviewProps): JSX.Element {
  const { t } = useTranslation()
  const { motionMode } = draft
  const { managerGame, playerGame } = draft.backgrounds.animated
  const reveal = useReveal(draft.animation)
  // What useReveal gives the pages of a game once the draft is saved: "calm" only fades.
  const calm = motionMode === "calm"
  const entrance = {
    variants: calm ? reducedVariants : reveal.item(),
    initial: playKey === 0 || motionMode === "off" ? false : "hidden",
    animate: "visible",
    transition: calm ? { duration: DURATION.instant } : reveal.spring,
  } as const
  const colors = {
    "--color-primary": draft.colorPrimary,
    ...primaryContrast(draft.colorPrimary),
    "--radius-theme": `${draft.radius}px`,
  } as CSSProperties

  return (
    <div style={colors} className="grid grid-cols-[minmax(0,1fr)_21%] items-start gap-3 lg:gap-4">
      <Screen surface="stage" scene="lobby" landscape={managerGame.type !== "none"}>
        <motion.div key={playKey} {...entrance} className="flex flex-col items-center gap-8 pt-14">
          <div className="entry-preview flex h-10 max-w-lg items-center justify-center text-3xl font-extrabold [&>img]:px-4 [&>img]:py-1">
            <Brand theme={draft} />
          </div>
          <div className="rounded-xl bg-surface px-16 py-5 text-center text-field-ink">
            <p className="text-3xl font-bold">{t("game:gamePinLabel")}</p>
            <p className="text-9xl font-extrabold tabular-nums slashed-zero">328 504</p>
          </div>
          <p className="text-4xl font-bold">{t("game:playersJoined")}8</p>
          {/* A dark main colour needs an edge on the dark ground. */}
          <Button tabIndex={-1} className="border-3 border-surface px-10 py-4 text-3xl">{t("game:startGame")}</Button>
        </motion.div>
      </Screen>
      <Screen surface="phone" scene="start" landscape={playerGame.type !== "none"}>
        <motion.div key={playKey} {...entrance} className="flex flex-col items-center pt-36">
          <div className="entry-preview mb-10 flex h-18 w-80 items-center justify-center text-4xl font-extrabold [&>img]:px-3.5 [&>img]:py-2">
            <Brand theme={draft} />
          </div>
          <Card className="max-w-80 gap-0">
            <Input readOnly tabIndex={-1} className="text-center text-lg placeholder:text-field-ink/70" placeholder={t("join:usernamePlaceholder")} />
            <Button tabIndex={-1} className="mt-4">{t("join:classJoin.submit")}</Button>
          </Card>
        </motion.div>
      </Screen>
    </div>
  )
}
