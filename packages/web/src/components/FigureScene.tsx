import type { JSX } from "react"

interface Props {
  /** Side by side, in the lower corners or peeking from behind the podium steps. */
  figures: "duo" | "pair" | "podium"
  /** The duo wonders about the PIN. */
  question?: boolean
  /** Straight eyes that follow nothing, for the sign-in. */
  neutral?: boolean
}

interface Pose {
  body: string
  eyes: string
  /** Where the pupils rest, seen from the middle of an eye. Without it the eyes are closed and content. */
  gaze?: readonly [x: number, y: number]
}

// The shapes of assets/rz, inline for the colours of index.css and for the gaze. The ground
// is y = 0: there the bodies end and the hands lie on the edge.
const RAZ: Pose = {
  body: "M-91.09 0 L-126.01 -121.78 Q-132.62 -144.85 -109.55 -151.47 L61.55 -200.53 Q84.62 -207.15 91.24 -184.08 L144.02 0Z",
  eyes: "translate(-2.78 -101.98) rotate(-16)",
  gaze: [13.42, -6.7],
}
const RAZ_NEUTRAL: Pose = {
  body: "M-122.03 0 L-134.48 -142.24 Q-136.57 -166.15 -112.66 -168.24 L64.66 -183.76 Q88.57 -185.85 90.66 -161.94 L104.83 0Z",
  eyes: "translate(-17.29 -99.29) rotate(-5)",
  gaze: [0, 0],
}
const ZOO: Pose = {
  body: "M-123 0C-143 -87.72 -92 -172 0 -172C92 -172 143 -87.72 123 0Z",
  eyes: "translate(-4 -99) rotate(14)",
  gaze: [-13.18, -7.16],
}
const ZOO_NEUTRAL: Pose = { ...ZOO, eyes: "translate(-4 -99)", gaze: [0, 0] }
const PODIUM_RAZ: Pose = { ...RAZ, eyes: "translate(-4 -102) rotate(-16) scale(.73)", gaze: [12, -2] }
const PODIUM_ZOO: Pose = { ...ZOO, eyes: "translate(-2 -99) rotate(8) scale(.6)", gaze: [-12, -2] }
const HAND = "M-31 1C-31 -32 30 -32 31 1C32 16 17 24 10 15C7 23 -7 23 -10 15C-18 24 -32 16 -31 1Z"

export const Hand = ({ at, fill }: { at: string; fill: string }) => (
  <path
    transform={at}
    d={HAND}
    fill={fill}
    stroke="var(--figure-line)"
    strokeWidth="3.6"
    strokeLinejoin="round"
  />
)

/** The hands lie on the edge, each at its distance from the middle. */
export const Figure = ({ fill, pose: { body, eyes, gaze }, hands }: { fill: string; pose: Pose; hands: readonly number[] }) => (
  <>
    <path d={body} fill={fill} />
    <g transform={eyes}>
      {[-37, 37].map((eye) => (
        <g key={eye} transform={`translate(${eye} 0)`}>
          <circle r="35" fill="var(--figure-cream)" />
          {gaze ? (
            <g className="figure-gaze">
              <circle cx={gaze[0] * 0.73} cy={gaze[1] * 0.73} r="21.5" fill="var(--figure-gold)" />
              <circle cx={gaze[0]} cy={gaze[1]} r="15.5" fill="var(--figure-line)" />
            </g>
          ) : (
            <path d="M-21 6C-13 -12 13 -12 21 6" fill="none" stroke="var(--figure-line)" strokeWidth="9" strokeLinecap="round" />
          )}
        </g>
      ))}
    </g>
    {hands.map((hand) => <Hand key={hand} at={`translate(${hand} -2)`} fill={fill} />)}
  </>
)
const Raz = ({ pose = RAZ }: { pose?: Pose }) => <Figure fill="var(--raz)" pose={pose} hands={[-73, 91]} />
const Zoo = ({ pose = ZOO }: { pose?: Pose }) => <Figure fill="var(--zoo)" pose={pose} hands={[-83, 85]} />

/** Units below the ground, where the hands hang over the edge. */
const EDGE = 24

/**
 * Raz and Zoo look over the lower edge of the caller's slot without stretching.
 * The podium crops the figures. The caller keeps text clear and decides when there is room.
 */
export function FigureScene({ figures, question, neutral }: Props): JSX.Element {
  if (figures === "podium") return (
    <div aria-hidden="true" data-figures={figures}>
      <svg viewBox="-65 -208 210 208" focusable="false" className="absolute bottom-0 left-0 h-full">
        <Raz pose={PODIUM_RAZ} />
      </svg>
      <svg viewBox="-130 -174 179 174" focusable="false" className="absolute right-0 bottom-0 h-full">
        <Zoo pose={PODIUM_ZOO} />
      </svg>
    </div>
  )

  const duo = figures === "duo"
  const height = duo ? 318 : 232
  return (
    <div aria-hidden="true" data-figures={figures}>
      <div className="absolute inset-x-0 bottom-0 bg-(--ufer)" style={{ height: `${(EDGE / height) * 100}%` }} />
      {duo ? (
        // The room above the heads stays without the question, so that nothing jumps.
        <svg viewBox="-296 -294 578 318" preserveAspectRatio="xMidYMax meet" focusable="false" className="absolute inset-0 size-full">
          <g transform="translate(-147 0)"><Raz /></g>
          <g transform="translate(140 0)"><Zoo /></g>
          {question && (
            <>
              <g transform="translate(-7 -247) scale(0.95)">
                <path d="M-35 -47L32 -44L55 -9L35 31L-6 38L-43 60L-37 32L-56 -6Z" fill="var(--zoo)" />
                <path d="M-19 -13C-19 -36 19 -37 19 -15Q19 -7 10 -1Q5 2 5 8H-8Q-9 -2 -1 -8Q6 -13 5 -16C5 -22 -5 -22 -5 -13Z" fill="var(--figure-line)" />
                <circle cx="-1.6" cy="18" r="7" fill="var(--figure-line)" />
              </g>
              <path
                transform="translate(72 -205) rotate(67) scale(0.58)"
                d="M-5 -6L-9 -42H9L5 -6ZM-25 0L-48 -25L-35 -34L-17 -4ZM25 0L48 -25L35 -34L17 -4Z"
                fill="var(--figure-gold)"
              />
            </>
          )}
        </svg>
      ) : (
        <>
          <svg viewBox="-136 -208 282 232" preserveAspectRatio="xMinYMax meet" focusable="false" className="absolute bottom-0 left-[4%] h-full">
            <Raz pose={neutral ? RAZ_NEUTRAL : RAZ} />
          </svg>
          <svg viewBox="-131 -208 262 232" preserveAspectRatio="xMaxYMax meet" focusable="false" className="absolute right-[4%] bottom-0 h-full">
            <Zoo pose={neutral ? ZOO_NEUTRAL : ZOO} />
          </svg>
        </>
      )}
    </div>
  )
}
