import { Figure, Hand } from "@razzoozle/web/components/FigureScene"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import clsx from "clsx"
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type JSX, type ReactNode } from "react"

const RAZ = "var(--raz)"
const ZOO = "var(--zoo)"

type Pose = ComponentProps<typeof Figure>["pose"]
type Box = readonly [left: number, top: number, right: number, bottom: number]

interface Drawing {
  /** In px on a phone of 390 × 844. */
  size: readonly [width: number, height: number]
  /** Where it has colour. No letter, tile or picture may be there. */
  ink: readonly Box[]
  /** Hands in front of the edge. They may lie on a coloured row, not on its letters. */
  hands?: readonly Box[]
  art: ReactNode
}

const Raz = ({ body, eyes, gaze }: Pose) => <Figure fill={RAZ} pose={{ body, eyes, gaze }} hands={[]} />
const Zoo = ({ body, eyes, gaze }: Pose) => <Figure fill={ZOO} pose={{ body, eyes, gaze }} hands={[]} />

// Large and cropped by an edge of the board, always at the body and never at the eyes.
const CHEER: Drawing = {
  size: [300, 230],
  ink: [[95, 34, 205, 64], [66, 64, 234, 230], [0, 34, 66, 96], [14, 90, 66, 230], [234, 34, 300, 96], [234, 90, 286, 230]],
  art: (
    <>
      <Hand at="translate(33 62) rotate(164) scale(.92)" fill={ZOO} />
      <Hand at="translate(267 62) rotate(196) scale(.92)" fill={ZOO} />
      <path d="M64 196L38 90M236 196L262 90" fill="none" stroke={ZOO} strokeWidth="34" strokeLinecap="round" />
      <Zoo body="M46 230C33.5 116.3 75.1 34 150 34C224.9 34 266.5 116.3 254 230Z" eyes="translate(150 112)" />
    </>
  ),
}
// The same from below, calm: it looks up at the words.
const CURIOUS: Drawing = {
  size: [220, 196],
  ink: [[56, 0, 164, 30], [22, 30, 198, 96], [2, 96, 218, 196]],
  art: <Zoo body="M6 196C-6.5 82.3 35.1 0 110 0C184.9 0 226.5 82.3 214 196Z" eyes="translate(106 80) rotate(-8)" gaze={[-10, -11.5]} />,
}
const PEEK: Drawing = {
  size: [190, 84],
  // The card leans: at its left end there is room for the end of a word.
  ink: [[16, 18, 60, 66], [60, 13, 110, 66], [110, 7, 150, 66], [150, 0, 182, 66]],
  hands: [[17, 51, 51, 82], [135, 51, 169, 82]],
  art: (
    <>
      <Raz
        body="M20.28 66L16.55 35.63Q14.6 19.75 30.48 17.8L157.52 2.2Q173.4 .25 175.35 16.13L181.48 66Z"
        eyes="translate(95 43) rotate(-7) scale(.62)" gaze={[-9.98, 11.2]}
      />
      <Hand at="translate(34 68) scale(.5)" fill={RAZ} />
      <Hand at="translate(152 68) scale(.5)" fill={RAZ} />
    </>
  ),
}
const AHEAD: Drawing = {
  size: [390, 200],
  ink: [[22, 12, 212, 200], [204, 38, 378, 200]],
  art: (
    <>
      <Zoo body="M176 200C164 106 204 38 276 38C348 38 388 106 376 200Z" eyes="translate(272 112) rotate(5) scale(.98)" gaze={[-1.31, -14.94]} />
      <Raz
        body="M41.22 200L23.07 52.09Q20.63 32.24 40.48 29.8L167.52 14.2Q187.37 11.76 189.81 31.61L210.49 200Z"
        eyes="translate(106 94) rotate(-7) scale(.98)" gaze={[1.83, -14.89]}
      />
    </>
  ),
}
// Closed eyes upside down: asleep instead of glad.
const REST: Drawing = {
  size: [390, 200],
  ink: [[11, 20, 200, 200], [198, 44, 373, 200]],
  art: (
    <>
      <Zoo body="M163 200C150.5 109.5 192.1 44 267 44C341.9 44 383.5 109.5 371 200Z" eyes="translate(261 116) rotate(-9) scale(.98 -.98)" />
      <Raz
        body="M11.5 200L31.18 39.73Q33.62 19.88 53.47 22.32L178.53 37.68Q198.38 40.12 195.94 59.97L178.75 200Z"
        eyes="translate(118 104) rotate(7) scale(.98 -.98)"
      />
    </>
  ),
}
const FROM_ABOVE: Drawing = {
  size: [240, 200],
  ink: [[6, 0, 240, 160], [70, 155, 214, 178]],
  art: (
    <Raz
      body="M26 0L8.91 128.19Q6 150 27.79 153.05L184.21 174.95Q206 178 210.13 156.39L240 0Z"
      eyes="translate(110 96) rotate(8)" gaze={[-6.74, 13.4]}
    />
  ),
}
const fromTheSide = (gaze?: Pose["gaze"]): Drawing => ({
  size: [200, 250],
  ink: [[22, 34, 200, 232], [110, 10, 200, 34]],
  art: (
    <Raz
      body="M200 10L43.73 34.58Q22 38 25.14 59.77L46.86 210.23Q50 232 71.81 229.09L200 212Z"
      eyes="translate(114 116) rotate(-8)" gaze={gaze}
    />
  ),
})
const CROWN: Drawing = {
  size: [224, 224],
  ink: [[0, 0, 224, 224]],
  art: (
    <g transform="scale(.875)">
      {/* The night of the waiting room. */}
      <path className="scene-preview" data-scene="lobby" d="M0 0H256V256H0Z" fill="var(--scene-bg)" />
      <Zoo body="M-4 256C-19.8 172.5 33 112 128 112C223 112 275.8 172.5 260 256Z" eyes="translate(128 194) scale(.98)" gaze={[-10, -11]} />
      <path d="M62 140L46 66L92 98L128 48L164 98L210 66L194 140Z" fill="var(--figure-gold)" />
    </g>
  ),
}
const COUNTS: Drawing = {
  size: [230, 210],
  ink: [[27, 28, 204, 60], [110, 8, 202, 30], [27, 60, 228, 210]],
  art: (
    <Raz
      body="M50.12 210L27.92 52.04Q24.86 30.25 46.65 27.19L177.35 8.81Q199.14 5.75 202.2 27.54L227.85 210Z"
      eyes="translate(110 96) rotate(-8)" gaze={[-14.56, 3]}
    />
  ),
}

/** The board as the figures see it, in px from the top left corner of their layer. */
interface Room { right: number; edge: number; floor: number }

/** The places at which a drawing of this size may stand, the best one first. */
const PLACES = {
  /** On the lower end of the board, at the right. */
  floor: ({ right, floor }: Room, w: number, h: number) => [[right - w * 1.03, floor - h]],
  middle: ({ right, floor }: Room, w: number, h: number) => [[(right - w) / 2, floor - h]],
  /** Behind the edge between the two fields. */
  edge: ({ right, edge }: Room, w: number, h: number) => [[right - w, edge - h]],
  /** The same with the hands on the row below. */
  hands: ({ right, edge }: Room, w: number, h: number) => [[right - w, edge - h * 66 / 84]],
  top: ({ right }: Room, w: number) => [[right - w * 1.05, 0]],
  /** At the right side of the upper field, as low as there is room. */
  side: ({ right, edge }: Room, w: number, h: number) =>
    Array.from({ length: Math.max(0, Math.ceil((edge - h) / 8)) }, (_, step) => [right - w, edge - h - 8 * (step + 1)]),
  beside: ({ right, edge }: Room, w: number, h: number) => [[right - w, edge - h - 16]],
} satisfies Record<string, (room: Room, width: number, height: number) => number[][]>

interface Scene {
  /** Where the setting «Figures» allows it. */
  on: Parameters<typeof useCharactersOn>[0]
  /** Drawing, place and smallest share of the full size. The first that has room is shown. */
  tries: readonly (readonly [Drawing, keyof typeof PLACES, number])[]
  /** Takes the place that the board keeps for Raz and Zoo of the waiting room. */
  covers?: boolean
}

const SCENES = {
  right: { on: "moment", tries: [[CHEER, "floor", 0.6], [CHEER, "edge", 0.5]] },
  partial: { on: "moment", tries: [[CURIOUS, "floor", 0.6], [CURIOUS, "edge", 0.5]] },
  wrong: { on: "moment", tries: [[PEEK, "hands", 0.85], [fromTheSide([-13.4, 6.74]), "side", 0.7]] },
  ahead: { on: "lobby", tries: [[AHEAD, "middle", 0.6]], covers: true },
  rest: { on: "pause", tries: [[REST, "middle", 0.6]], covers: true },
  finish: { on: "moment", tries: [[FROM_ABOVE, "top", 0.8], [fromTheSide([-13.4, 6.74]), "side", 0.6]] },
  first: { on: "moment", tries: [[CROWN, "beside", 0.6]] },
  second: { on: "moment", tries: [[fromTheSide(), "side", 0.6]] },
  trophies: { on: "moment", tries: [[COUNTS, "edge", 0.55]] },
  empty: { on: "empty", tries: [[CURIOUS, "floor", 0.6]] },
  assignment: { on: "notice", tries: [[COUNTS, "edge", 0.55]] },
  submitted: { on: "notice", tries: [[AHEAD, "edge", 0.45]] },
  notice: { on: "notice", tries: [[FROM_ABOVE, "top", 0.6]] },
} satisfies Record<string, Scene>

const GAP = 12
const hits = ([left, top, right, bottom]: Box, others: readonly Box[], gap: number) => others.some((other) =>
  left - gap < other[2] && right + gap > other[0] && top - gap < other[3] && bottom + gap > other[1])

/** Where the letters and signs stand, and what else has a ground of its own. */
function contentOf(fields: Element, origin: DOMRect) {
  const letters: Box[] = []
  const solids: Box[] = []
  const strips: Box[] = []
  const add = (list: Box[], { left, top, right, bottom }: DOMRect, above = 0, below = 0) => {
    if (right > left && bottom > top) list.push([left - origin.left, top - origin.top + above, right - origin.left, bottom - origin.top - below])
  }
  const seen = (element: Element) => !element.closest(".sr-only") && getComputedStyle(element).visibility === "visible"
  const range = document.createRange()
  const walker = document.createTreeWalker(fields, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!node.textContent?.trim() || !seen(node.parentElement!)) continue
    range.selectNodeContents(node)
    // A line is higher than its letters, which matters for the large digits.
    for (const line of range.getClientRects()) add(letters, line, line.height * 0.16, line.height * 0.06)
  }
  for (const element of fields.querySelectorAll("svg, img, video, a, button, input, [data-field], .phone-bleed")) {
    if (seen(element)) add(element.matches("svg") ? letters : solids, element.getBoundingClientRect())
  }
  // The row of a solution: hands may lie on it.
  for (const row of fields.querySelectorAll(".phone-board-below .phone-strip")) add(strips, row.getBoundingClientRect())
  return { letters, solids, strips }
}

interface Spot { art: ReactNode; box: string; place: keyof typeof PLACES; left: number; top: number; width: number; height: number }

/** The first drawing that has room, as large as it can be. Without room there is none. */
function findSpot(layer: HTMLElement, tries: Scene["tries"]): Spot | null {
  const board = layer.closest("[data-phone-board]")
  const fields = board?.querySelector(".phone-board-fields")
  const above = fields?.querySelector(".phone-board-above")
  const below = fields?.querySelector(".phone-board-below")
  if (!fields || !above || window.innerHeight < 480) return null
  const rolls = (element?: Element | null) => Boolean(element && element.scrollHeight > element.clientHeight + 1)
  if (rolls(fields)) return null

  const origin = layer.getBoundingClientRect()
  const bar = fields.querySelector("[data-phone-bar]")
  const room: Room = {
    right: origin.width,
    edge: above.getBoundingClientRect().bottom - origin.top - parseFloat(getComputedStyle(above).borderBottomWidth),
    floor: (bar?.getBoundingClientRect().top ?? origin.bottom) - origin.top,
  }
  const { letters, solids, strips } = contentOf(fields, origin)
  // Two fields of one colour show no edge, unless tiles or rows begin there.
  const ground = (field: Element) => getComputedStyle(field).backgroundColor
  const edgeSeen = Boolean(below && ground(above) !== ground(below)) || solids.some(([, top]) => Math.abs(top - room.edge) < 2)
  const byWidth = Math.min(origin.width / 390, window.innerHeight / 667, 1.25)
  const byWindow = Math.min(byWidth, window.innerHeight / 844)
  for (const [drawing, place, least] of tries) {
    if (place === "floor" ? rolls(below) : (place === "edge" || place === "hands") && !edgeSeen) continue
    const full = place === "floor" || place === "middle" || place === "top" ? byWindow : byWidth
    for (let share = 1; share >= least - 0.001; share -= 0.05) {
      const scale = full * share
      const [width, height] = drawing.size.map((length) => length * scale)
      for (const [left, top] of PLACES[place](room, width, height)) {
        const at = ([l, t, r, b]: Box): Box => [left + l * scale, top + t * scale, left + r * scale, top + b * scale]
        // Who only peeks stands close to the words.
        const gap = drawing.hands ? GAP * 0.75 : GAP
        if (top < 0 || drawing.ink.some((box) => hits(at(box), letters, gap) || hits(at(box), [...solids, ...strips], -0.5))) continue
        if (drawing.hands?.some((box) => hits(at(box), letters, 2) || hits(at(box), solids, -0.5))) continue
        return { art: drawing.art, box: drawing.size.join(" "), place, left, top, width, height }
      }
    }
  }
  return null
}

const same = (a: Spot | null, b: Spot | null) => a === b || Boolean(a && b && a.art === b.art && a.place === b.place &&
  (["left", "top", "width", "height"] as const).every((key) => Math.abs(a[key] - b[key]) < 0.5))

// The end whose figure has come in: the board comes back from the trophies.
let greeted: string | undefined

interface Props {
  name: keyof typeof SCENES
  /** The end of this game or run. Its figure comes in once and then stands still. */
  end?: string | null
}

/**
 * Raz or Zoo looks into a phone board, large and cropped by one of its edges. The last child of the
 * board, over it and out of its flow: no text moves. Where the figure would lie on a word, a
 * button or a picture it gets smaller, then it is gone. Decoration only.
 */
export function PhoneFigure({ name, end }: Props): JSX.Element | null {
  const { on, tries, covers }: Scene = SCENES[name]
  const figures = useCharactersOn(on)
  const reduced = useMotionReduced()
  const [moves] = useState(() => Boolean(end) && greeted !== end)
  useEffect(() => { if (end) greeted = end }, [end])

  const layer = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const shown = figures !== "off"
  useLayoutEffect(() => {
    const fields = layer.current?.closest("[data-phone-board]")?.querySelector(".phone-board-fields")
    if (!fields) return
    const measure = () => {
      if (!layer.current) return
      const next = findSpot(layer.current, tries)
      setSpot((now) => same(now, next) ? now : next)
    }
    // Points count up in every frame: only the last of them measures. Any other change does so at once.
    const counts = ({ target }: { target: Node }) =>
      Boolean((target instanceof Element ? target : target.parentElement)?.closest("[data-counting]"))
    const sizes = new ResizeObserver((entries) => {
      if (!entries.every(counts)) measure()
    })
    const watch = () => {
      sizes.disconnect()
      for (const part of [fields, ...fields.querySelectorAll("*")]) sizes.observe(part)
    }
    // Texts arrive later: names of trophies, the place, points that count up.
    const texts = new MutationObserver((changes) => {
      if (changes.some(({ type }) => type === "childList")) watch()
      if (!changes.every(counts)) measure()
    })
    measure()
    watch()
    texts.observe(fields, { childList: true, characterData: true, subtree: true })
    void document.fonts.ready.then(measure)
    return () => {
      sizes.disconnect()
      texts.disconnect()
    }
  }, [tries, shown])

  if (!shown) return null
  return (
    <div
      ref={layer}
      aria-hidden="true"
      className={clsx("pointer-events-none absolute inset-x-0 top-0 overflow-hidden", covers ? "bottom-[calc(-1*env(safe-area-inset-bottom))]" : "bottom-0")}
    >
      {spot && covers && <div className="absolute inset-x-0 bottom-0 h-[var(--landscape-h,0px)] bg-scene-bg" />}
      {spot && (
        <svg
          data-testid="phone-figure"
          data-figure={name}
          data-place={spot.place}
          viewBox={`0 0 ${spot.box}`}
          focusable="false"
          className={clsx("absolute", moves && !reduced && figures === "full" && (spot.place === "top" ? "phone-figure-top" : "phone-figure-side"))}
          style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height }}
        >
          {spot.art}
        </svg>
      )}
    </div>
  )
}
