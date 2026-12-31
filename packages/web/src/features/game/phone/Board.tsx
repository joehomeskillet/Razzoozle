import "./phone.css"
import type { Team } from "@razzoozle/common/constants"
import { useLandscapeFit, useLandscapeHeight } from "@razzoozle/web/components/landscapeFit"
import { TeamHead } from "@razzoozle/web/features/game/utils/teams"
import clsx from "clsx"
import { useContext, useLayoutEffect, useRef, type CSSProperties, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ConnectionLost, LostNotice } from "./ConnectionNotice"
import { FitText } from "./FitText"
import { TeamEmblem } from "./TeamEmblem"
import { useKeyboard } from "./useKeyboard"

export type BoardTone = "scene" | "main" | "accent" | "right" | "half" | "empty" | "team"

export interface BoardProps {
  /** Colour of the two fields. right, half and empty: how much is filled tells the verdict. */
  tone: BoardTone
  /** The team behind tone "team". */
  team?: Team
  /** Names the player's own team above the board. */
  band?: Team
  /** Shows the animal of that team in the band. "grows": once, when it appears. */
  bandHead?: "still" | "grows"
  /** Where the fields meet, in percent of the height without the band. */
  edge?: 33 | 50 | 56 | 60 | 62
  /** Stands on the edge. `mb-auto` on a child moves it to the top. */
  above: ReactNode
  below?: ReactNode
  /** Last row, always in view. */
  bar?: ReactNode
  /** Leaves the bottom free for the landscape. Any other board sends it away. */
  landscape?: boolean
  /** Raz or Zoo looking over one of its edges (PhoneFigure). They give way to a lost connection. */
  figure?: ReactNode
  /** Has a text field: the board ends at the keyboard, the edge moves onto the bar. */
  typing?: boolean
  testId?: string
}

const field = (background: string, foreground: string) =>
  ({ "--field-bg": background, "--field-fg": foreground }) as CSSProperties

const SCENE = field("var(--scene-bg)", "var(--scene-fg)")
const RIGHT = field("var(--board-right)", "var(--board-right-fg)")
const SURFACE = field("var(--surface)", "var(--ink)")
const MAIN = field("var(--color-primary)", "var(--primary-contrast-text)")
const ACCENT = field("var(--color-accent)", "var(--accent-contrast-text)")
const teamField = (team: Team) => field(`var(--team-${team})`, `var(--team-${team}-contrast)`)

const TONES: Record<Exclude<BoardTone, "team">, [above: CSSProperties, below: CSSProperties]> = {
  scene: [SCENE, SCENE],
  main: [MAIN, MAIN],
  accent: [ACCENT, ACCENT],
  right: [RIGHT, RIGHT],
  half: [SCENE, RIGHT],
  empty: [SCENE, SURFACE],
}

// Every phone view: two fields that meet at one edge. It fills its frame, which owns the
// height (`h-dvh`), the head and the safe areas and paints no ground of its own.
export function Board({
  tone, team, band, bandHead, edge = 62, above, below, bar, landscape, figure, typing, testId,
}: BoardProps): JSX.Element {
  const { t } = useTranslation()
  const board = useRef<HTMLDivElement>(null)
  // The fields only hide, so a text that was begun is still there afterwards.
  const lost = useContext(ConnectionLost)
  const { height, open } = useKeyboard()
  const keyboard = Boolean(typing && open)
  useLandscapeFit(landscape && !keyboard ? "full" : "none")
  // A low window has no room for Raz and Zoo. Where they fit, their place stays without them too.
  const reserved = useLandscapeHeight("phone") > 0 && landscape

  // The picture stands on the last row, as on the entry (__root.tsx).
  const last = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!reserved || !last.current) return
    const { style } = document.documentElement
    style.setProperty("--landscape-bottom", `${window.innerHeight - last.current.getBoundingClientRect().top}px`)
    return () => { style.removeProperty("--landscape-bottom") }
  })

  // iOS keeps the frame tall when its keyboard covers it. The lower end of the board stays
  // where it is when something above it changes its height.
  useLayoutEffect(() => {
    if (!typing) return
    const { style } = board.current!
    // A layout resize can update the viewport before the board's dynamic height.
    const bottom = Math.min(window.innerHeight, board.current!.getBoundingClientRect().bottom + window.scrollY)
    style.paddingBottom = `${Math.max(0, bottom - height)}px`
    return () => { style.paddingBottom = "" }
  }, [typing, height])

  const [upper, lower] = tone === "team"
    ? team ? [teamField(team), teamField(team)] : TONES.scene
    : TONES[tone]

  return (
    <div
      ref={board}
      className={clsx("phone-board", figure && "relative")}
      style={{ "--phone-edge": `${edge}%` } as CSSProperties}
      data-phone-board
      data-testid={testId}
      data-keyboard={keyboard || undefined}
      data-landscape={reserved || undefined}
    >
      {band && (
        <div className="phone-board-band relative" style={teamField(band)}>
          <FitText as="p" text={t("game:phone.board.team", { team: t(`game:teams.${band}`) })} max={22} min={17} />
          {bandHead && (
            <TeamEmblem grows={bandHead === "grows"} className="inset-y-0 right-5 my-auto size-12">
              <TeamHead team={band} className="size-full" />
            </TeamEmblem>
          )}
        </div>
      )}
      <div className="phone-board-fields">
        <div className="phone-board-above" style={upper}>{above}</div>
        {(below || !keyboard) && <div className="phone-board-below" style={lower} hidden={lost}>{below}</div>}
        {lost && <div className="phone-board-below" style={MAIN}><LostNotice /></div>}
        {bar && (
          <div ref={last} className="phone-board-bar" style={typing ? upper : SURFACE} hidden={lost} data-typing={typing || undefined} data-phone-bar>
            {bar}
          </div>
        )}
      </div>
      {!lost && figure}
    </div>
  )
}
