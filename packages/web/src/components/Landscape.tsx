import type { JSX } from "react"

interface Props {
  surface: "stage" | "phone"
}

/**
 * The Tagwerk mountain lake: only the drawing, filling the slot its caller provides.
 * The caller decides whether there is room for it and never puts text on top. A lower slot
 * squeezes the picture; index.css hides or moves the ship per scene.
 *
 * On a lit flank the light reaches one unit past the edge it shares with ridge and rock.
 * Edge on edge, the dark rock shines through as a hairline.
 */
export function Landscape({ surface }: Props): JSX.Element {
  const stage = surface === "stage"
  return (
    <svg
      viewBox={stage ? "0 0 1366 176" : "0 0 390 214"}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {stage ? <Stage /> : <Phone />}
    </svg>
  )
}

const Stage = () => (
  <>
    <path fill="var(--licht)" d="M0 96 1366 20V119H0Z" />
    <path fill="var(--saum)" d="M0 103 1366 76V119H0Z" />
    <path fill="var(--fern)" d="M310 116 548 64 638 95 835 51 913 83 1083 48 1192 116Z" />
    <path fill="var(--fels)" d="M0 116V61L162 86 278 42 309 2 392 81 460 87 646 116ZM795 116 978 82 1044 84 1174 21 1264 74 1366 41V116Z" />
    <path fill="var(--grat)" d="M0 116V61L162 86 278 42 309 2 275 79 321 64 291 89 460 116ZM917 116 1106 95 1174 21 1264 74 1366 41V116Z" />
    <path fill="var(--schnee)" d="M220 64 278 42 309 2 352 43 320 26 321 64 293 39 260 72 269 48ZM978 82 1044 84 1174 21 1106 79 1090 72 1051 93Z" />
    <path fill="var(--licht)" d="M309 2 310 1 393 80 392 81 320 26ZM1174 21 1175 20 1265 73 1264 74 1200 53Z" />
    <path fill="var(--see)" d="M0 115H1366V176H0Z" />
    <path fill="var(--spiegel)" d="M270 115H1110L814 126 498 120ZM173 153H495L323 157ZM879 164H1228L1027 169Z" />
    <path fill="var(--ufer)" d="M0 68 373 116 0 136ZM1366 72 1194 101 984 116 1366 139Z" />
    <path fill="var(--saum)" d="M609 115H839L785 122H674ZM644 129H849L699 134ZM572 144H799L712 150ZM646 164H903L780 172Z" />
    <g className="landscape-ship" transform="translate(1042 150)">
      <path fill="var(--schnee)" d="M-70 5 0 1H58L48 5ZM0 0V-7H12V-12H35V-7H46V0Z" />
      <path fill="var(--ink)" d="M-6-1H55L49 4H0ZM4-5H42V-3H4ZM18-12V-19H23V-12Z" />
    </g>
  </>
)

const Phone = () => (
  <>
    <path fill="var(--licht)" d="M0 107 390 25V158H0Z" />
    <path fill="var(--saum)" d="M0 125 390 94V158H0Z" />
    <path fill="var(--fern)" d="M51 159 180 94 214 120 262 95 316 158Z" />
    <path fill="var(--fels)" d="M0 158V103L66 57 104 4 154 100 180 108 229 158ZM239 158 297 114 312 115 364 66 390 86V158Z" />
    <path fill="var(--grat)" d="M0 158V103L66 57 104 4 81 99 117 86 83 117 178 158ZM282 158 338 122 364 66 390 86V158Z" />
    <path fill="var(--schnee)" d="M39 76 66 57 104 4 130 54 109 39 117 86 91 52 72 83 76 59ZM297 114 312 115 364 66 338 110 333 101 315 124Z" />
    <path fill="var(--licht)" d="M104 4 105 4 155 100 154 100 109 39ZM364 66 365 65 391 85 390 86 374 84Z" />
    <path fill="var(--see)" d="M0 157H390V214H0Z" />
    <path fill="var(--spiegel)" d="M50 157H331L216 169 133 162ZM10 193H130L69 197ZM254 204H389L303 208Z" />
    <path fill="var(--ufer)" d="M0 107 121 158 0 179ZM390 113 333 143 289 158 390 176Z" />
    <path fill="var(--saum)" d="M180 157H252L233 165H200ZM191 172H251L206 177ZM152 187H230L203 193ZM174 204H262L216 211Z" />
    <g className="landscape-ship" transform="translate(284 189)">
      <path fill="var(--schnee)" d="M-47 4 0 1H42L34 4ZM0 0V-5H9V-9H25V-5H33V0Z" />
      <path fill="var(--ink)" d="M-5-1H40L35 3H0ZM3-4H30V-2H3ZM13-9V-14H17V-9Z" />
    </g>
  </>
)
