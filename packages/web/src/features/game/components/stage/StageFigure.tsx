import { Figure, Hand } from "@razzoozle/web/components/FigureScene"
import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import clsx from "clsx"
import type { JSX, ReactNode } from "react"

const GOLD = "var(--figure-gold)"
const CREAM = "var(--figure-cream)"
const LINE = "var(--figure-line)"
const RAZ = "var(--raz)"
const ZOO = "var(--zoo)"
const STAR = "M-7 -40Q0 -53 7 -40L17 -20L39 -17Q53 -15 43 -5L27 10L31 33Q33 46 20 40L0 30L-20 40Q-33 46 -31 33L-27 10L-43 -5Q-53 -15 -39 -17L-17 -20Z"
/** Zoo and Raz as in FigureScene, only drawn up further. */
const ZOO_BODY = "M-136 0C-158 -110 -102 -215 0 -215C102 -215 158 -110 136 0Z"
const RAZ_BODY = "M-96.6 0L-133.6 -129Q-140.6 -153.5 -116.1 -160.6L65.2 -212.6Q89.7 -219.6 96.7 -195.1L152.7 0Z"

interface Scene {
  viewBox: string
  /** About half the board: at 4:3 the words need their width, and below a tall toolbar the body stays under 60 %. */
  size: string
  art: ReactNode
}

// In the units of FigureScene: the edge is y = 0, and the right side of the window cuts the body.
const SCENES = {
  start: {
    viewBox: "-180 -262 290 262",
    size: "aspect-[290/262] h-[min(58vh,46vw)] max-h-[88%]",
    art: (
      <>
        <Figure fill={ZOO} pose={{ body: ZOO_BODY, eyes: "translate(-6 -124) rotate(-6) scale(1.12)", gaze: [-14, 5] }} hands={[60]} />
        <g transform="translate(-146 -62) rotate(-6)">
          <g className="figure-flag" strokeLinecap="round" strokeLinejoin="round">
            <path d="M0 -175V44" stroke={LINE} strokeWidth="18" />
            <path d="M0 -175V44" stroke={GOLD} strokeWidth="10" />
            <circle cy="-182" r="13" fill={GOLD} />
            <path d="M7 -168C54 -204 78 -137 145 -159Q109 -95 66 -112Q38 -131 7 -107Z" fill={RAZ} stroke={LINE} strokeWidth="4" />
            <path transform="translate(50 -145) rotate(12) scale(.32)" d={STAR} fill={GOLD} />
          </g>
        </g>
        <Hand at="translate(-146 -62)" fill={ZOO} />
      </>
    ),
  },
  pause: {
    viewBox: "-228 -215 322 215",
    size: "aspect-[322/215] h-[min(52vh,34vw)] max-h-[74%]",
    art: (
      <>
        <Figure fill={ZOO} pose={{ body: ZOO_BODY, eyes: "translate(8 -142) rotate(6) scale(1.12)" }} hands={[52]} />
        <g transform="translate(-121 -66) scale(1.2)" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-41 -10C-95 -22 -78 37 -40 28" stroke={LINE} strokeWidth="21" />
          <path d="M-41 -10C-95 -22 -78 37 -40 28" stroke={CREAM} strokeWidth="12" />
          <path d="M-54 -32H54L48 32Q46 55 22 55H-22Q-46 55 -48 32Z" fill={CREAM} stroke={LINE} strokeWidth="4" />
          <ellipse cy="-27" rx="41" ry="6" fill={LINE} />
          <path className="figure-steam" d="M-14 -50C-27 -65 -2 -67 -16 -85M12 -51C-1 -65 25 -67 10 -85" stroke="var(--sonne)" strokeWidth="7" />
          <path transform="translate(0 15) scale(.34)" d={STAR} fill={GOLD} />
        </g>
        <Hand at="translate(-62 -22)" fill={ZOO} />
      </>
    ),
  },
  wait: {
    viewBox: "-222 -214 314 214",
    size: "aspect-[314/214] h-[min(52vh,34vw)] max-h-[74%]",
    art: (
      <>
        <Figure fill={RAZ} pose={{ body: RAZ_BODY, eyes: "translate(8 -112) rotate(-16) scale(1.08)", gaze: [-14.5, 3] }} hands={[52]} />
        <g transform="translate(-148 -83) scale(1.1)">
          <g className="figure-glass">
            <path d="M-50 -64H50Q52 -24 10 0Q52 24 50 64H-50Q-52 24 -10 0Q-52 -24 -50 -64Z" fill="var(--schaum)" stroke={LINE} strokeWidth="4" />
            <path d="M-38 -32H38Q29 -15 0 -3Q-29 -15 -38 -32ZM-43 60Q-35 42 0 28Q35 42 43 60ZM-2 -8H2V35H-2Z" fill={GOLD} />
            <path d="M-60 -76H60V-58H-60ZM-60 58H60V76H-60Z" fill={LINE} />
          </g>
        </g>
        <Hand at="translate(-84 -52) rotate(-12)" fill={RAZ} />
      </>
    ),
  },
} satisfies Record<string, Scene>

interface Props {
  pose: keyof typeof SCENES
  /** Somebody saw the change of state: the figure looks in and moves what it holds, once. */
  moves?: boolean
  "data-testid"?: string
}

/**
 * Raz or Zoo looks in from the right over the lower edge of a Beamertafel. The last child of a
 * section that ends its words at 12vh in a row, so they end where the figure begins. Decoration only.
 */
export function StageFigure({ pose, moves = false, ...rest }: Props): JSX.Element {
  const plays = !useMotionReduced() && moves
  const { viewBox, size, art } = SCENES[pose]
  return (
    <>
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 hidden h-[7vh] border-t-(length:--stage-line) border-ink bg-(--ufer) md:block" />
      <svg
        {...rest}
        viewBox={viewBox}
        aria-hidden="true"
        focusable="false"
        className={clsx("pointer-events-none relative -mr-(--stage-pad) -mb-[5vh] hidden shrink-0 overflow-visible md:block", size, plays && "figure-plays")}
      >
        {art}
      </svg>
    </>
  )
}
