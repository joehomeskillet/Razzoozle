import { hexToRgb } from "../manager/components/console/contrast"
import { avatarArt } from "./art/avatar"
import { parseFigureAvatar } from "./avatarId"

type Portrait = NonNullable<ReturnType<typeof parseFigureAvatar>>

// Saved results only hold the identifier, so these colours are copies of the design
// tokens and must not move with them. Keep the slots stable.
const raz = "#2AB6B1"
const zoo = "#FF9A49"
const gold = "#FFCA3D"
const line = "#0D3046"
const teal = "#00696C"
const teamBlue = "#2858A7"
const pink = "#EC4899"
const purple = "#A855F7"
const blue = "#3B82F6"
const green = "#22C55E"
const cool = [pink, purple, "#6366F1", blue, raz, green]
const warm = [gold, zoo, "#EF4444", "#FACC15", teal, "#18445F"]
// b4 and b10 are teal, too close to the body of Raz: light ground, dark ground.
const razGrounds: Record<number, [string, string]> = {
  4: ["rgb(238,221,253)", "rgb(103,47,57)"],
  10: ["rgb(255,213,100)", "rgb(12,49,73)"],
}
const night = ["space", "robot", "snorkel", "sleepy", "magic"]
function backdrop({ figure: character, costume }: Portrait, slot: number) {
  const dark = night.includes(costume)
  const own = character === "raz" ? razGrounds[slot] : undefined
  if (own) return own[dark ? 1 : 0]
  const warmGround = !dark && character === "raz" && slot >= cool.length
  const base = hexToRgb(dark ? "#0C3149" : "#FFFFFF")!
  const tint = hexToRgb((warmGround ? warm : cool)[slot % cool.length]!)!
  const strength = warmGround || slot < cool.length ? 0.42 : 0.6
  const blend = (channel: "r" | "g" | "b") =>
    Math.round(base[channel] + (tint[channel] - base[channel]) * strength)
  return `rgb(${blend("r")},${blend("g")},${blend("b")})`
}

// Each part names the swatch in its own drawing (distinct paints, in order).
// Only these accents may change. Never recolour the whole SVG.
const accents: Record<Portrait["costume"], Record<string, number>> = {
  beanie: { beanie: 0 },
  bunny: { bow: 0 },
  cat: { bell: 0 },
  chef: { scarf: 0 },
  dragon: { hood: 1, scales: 0, horns: 3 },
  headphones: { headphones: 1 },
  pirate: { knot: 0, tricorn: 0 },
  punk: { mohawk: 1 },
  robot: { antenna: 2, shell: 1, panel: 0 },
  snorkel: { tube: 2, mask: 1 },
  space: { suit: 2, helmet: 1 },
  sport: { "band-ends": 0, headband: 1 },
  bee: { hive: 1, stripes: 1, feelers: 1 },
  crown: { crown: 2 },
  explorer: { safari: 2 },
  flowers: { wreath: 2 },
  hero: { mask: 0 },
  magic: { "wizard-hat": 2 },
  mushroom: { cap: 1 },
  pilot: { goggles: 0, scarf: 0 },
  ramen: { bowl: 2 },
  shark: { fins: 0, hood: 0 },
  sleepy: { cap: 0 },
  viking: { helmet: 0 },
}
const jewel = [teamBlue, purple, teal]
const bright = [blue, pink, gold]
const ribbon = [raz, pink, green]
const trims: Partial<Record<Portrait["costume"], typeof bright>> = {
  bee: ribbon, magic: ribbon,
  punk: [blue, green, gold],
  dragon: bright, robot: bright, headphones: bright, snorkel: bright,
  sleepy: bright, space: bright, ramen: bright,
}

// The two eye shapes from the supplied portraits, inside their existing
// cream circles. Keep the direction relative to the viewer after reflection.
function expression(svg: string, look: number, mirror: boolean) {
  const x = (look === 1 ? -13 : look === 2 ? 13 : 0) * (mirror ? -1 : 1)
  const y = look === 3 ? -13 : 0
  const open = `<g data-rz-gaze="" data-rest-x="${x}" data-rest-y="${y}"><g data-rz-iris=""><circle cx="${x * 0.73}" cy="${y * 0.73}" r="21.5" fill="${gold}"/></g><circle cx="${x}" cy="${y}" r="15.5" fill="${line}"/></g>`
  const closed = `<path d="M-21 6C-13 -12 13 -12 21 6" fill="none" stroke="${line}" style="stroke-width:9;stroke-linecap:round;stroke-linejoin:round"/>`
  let eye = 0
  return svg.replace(/(data-rz-eye=""><circle [^>]+\/>)(?:<path [^>]+\/>|<g data-rz-gaze=""[^]*?<\/g>\s*<circle [^>]+\/><\/g>)/gu,
    (_, circle) => circle + (look === 5 || (look === 4 && eye++ === 1) ? closed : open))
}

export function renderFigureAvatar(svg: string, portrait: Portrait) {
  const { costume, variant } = portrait
  if (!variant || !svg.includes('data-rz-character="avatar"') ||
    /<(?!\/?(?:svg|g|path|circle|rect)[\s/>])|\s(?:on\w+|(?:xlink:)?href|style)\s*=|url\s*\(/iu.test(svg)) {
    throw new Error("Invalid avatar drawing")
  }
  const { background, look, color, mirror } = variant
  const palette = trims[costume] ?? jewel
  const accent = palette[color - 1]
  let image = svg.split(/(?=<g data-rz-part=")/u).map(group => {
    const part = /^<g data-rz-part="([^"]+)"/u.exec(group)?.[1]
    if (!part) return group
    if (part === "backdrop") return group.replace(/fill="[^"]+"/u, `fill="${backdrop(portrait, background)}"`)
    if (part === "eyes") return expression(group, look, mirror)
    const index = accents[costume][part]
    if (!accent || index === undefined) return group
    const paint = [...new Set(group.match(/#[0-9A-F]{6}/gu))][index]
    return paint ? group.replaceAll(paint, accent) : group
  }).join("")
  if (mirror) {
    image = image.replace(/<svg [^>]+>/u, '$&<g transform="translate(256 0) scale(-1 1)">').replace("</svg>", "</g></svg>")
  }
  return "data:image/svg+xml," + encodeURIComponent(image)
}

const drawings = new Map<string, Promise<string>>()
const portraits = new Map<string, string>()

export async function figureAvatarUrl(id: string) {
  const cached = portraits.get(id)
  if (cached) return cached
  const portrait = parseFigureAvatar(id)
  if (!portrait) return
  const src = avatarArt.find(a => a.figure === portrait.figure && a.costume === portrait.costume)?.src
  if (!src || !portrait.variant) return src

  let drawing = drawings.get(src)
  if (!drawing) {
    drawing = fetch(src, { mode: "same-origin" }).then(response => {
      if (!response.ok) throw new Error("Avatar unavailable")
      return response.text()
    }).catch(error => {
      drawings.delete(src)
      throw error
    })
    drawings.set(src, drawing)
  }
  const url = renderFigureAvatar(await drawing, portrait)
  if (portraits.size >= 160) portraits.delete(portraits.keys().next().value!)
  portraits.set(id, url)
  return url
}
