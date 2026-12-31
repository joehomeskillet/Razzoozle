import { createMulberry32 } from "@razzoozle/common/utils/seededShuffle"
import { expect, it, vi } from "vitest"
import { avatarArt } from "./art/avatar"
import { parseFigureAvatar, randomFigureAvatar } from "./avatarId"
import { figureAvatarUrl, renderFigureAvatar } from "./figureAvatar"

const source = import.meta.glob<string>("../../assets/rz/avatar/*.svg", { eager: true, import: "default", query: "?raw" })
const cat = source["../../assets/rz/avatar/rz-avatar-raz-cat.svg"]!

it("round trips the wire parts without using a seed or mirroring directional symbols", () => {
  expect(parseFigureAvatar("dicebear:raz:cat.b3.l2.c1.m")).toEqual({
    figure: "raz", costume: "cat", variant: { background: 3, look: 2, color: 1, mirror: true },
  })
  for (const { figure, costume } of avatarArt) {
    const id = randomFigureAvatar(figure, costume)
    expect(id.length).toBeLessThanOrEqual(60)
    expect(id).toMatch(/^dicebear:(raz|zoo):[a-z0-9.-]+$/u)
    const parsed = parseFigureAvatar(id)!
    expect(parsed).toMatchObject({ figure, costume })
    const { background, look, color, mirror } = parsed.variant!
    expect(id).toBe(`dicebear:${figure}:${costume}.b${background}.l${look}.c${color}${mirror ? ".m" : ""}`)
    if (["headphones", "pirate", "punk", "sport", "hero"].includes(costume)) {
      expect(mirror).toBe(false)
      expect(parseFigureAvatar(id + ".m")?.variant).toBeUndefined()
    }
  }
})

it("rarely repeats a portrait in 1000 classes of 40", () => {
  const random = vi.spyOn(Math, "random").mockImplementation(createMulberry32(12012))
  try {
    let repeats = 0
    const costumes = new Set<string>()
    for (let i = 0; i < 1000; i++) {
      const ids = new Set<string>()
      for (let player = 0; player < 40; player++) {
        const id = randomFigureAvatar()
        ids.add(id)
        costumes.add(id.split(".")[0]!)
      }
      repeats += 40 - ids.size
    }
    expect(costumes.size).toBe(24)
    expect(repeats).toBeLessThan(100)
  } finally {
    random.mockRestore()
  }
})

it("returns the base image for missing or unknown parts and nothing for an unknown costume", async () => {
  const base = avatarArt.find(a => a.costume === "cat")!.src
  for (const suffix of ["", ".b3", ".b12.l0.c0", ".b0.l6.c0", ".b0.l0.c4", ".l1.b2.c3", ".b0.l0.c0.x", "." + "m".repeat(60), ".<script>"]) {
    expect(await figureAvatarUrl("dicebear:raz:cat" + suffix)).toBe(base)
  }
  expect(await figureAvatarUrl("dicebear:zoo:cat.b1.l0.c1")).toBeUndefined()
})

it("keeps all 24 bodies intact, changes the costume accents and uses the six supplied expressions", () => {
  for (const { figure, costume } of avatarArt) {
    const svg = source[`../../assets/rz/avatar/rz-avatar-${figure}-${costume}.svg`]!
    const draw = (look: number, color: number) => decodeURIComponent(renderFigureAvatar(svg,
      parseFigureAvatar(`dicebear:${figure}:${costume}.b11.l${look}.c${color}`)!))
    const body = /<g data-rz-part="body">.*?<\/g>/u.exec(svg)![0]
    const colors = new Set([0, 1, 2, 3].map(c => draw(0, c)))
    expect(colors.size, costume).toBe(4)
    for (let look = 0; look < 6; look++) {
      const image = draw(look, 2)
      expect(image).toContain(body)
      expect(image).not.toMatch(/<(?:script|image|use|foreignObject)|\bon\w+=|href=|url\(|https?:\/\/(?!www\.w3\.org\/2000\/svg)/iu)
      const eyes = [...image.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="(21\.5|15\.5)"/gu)]
      expect(eyes.length).toBe(look === 5 ? 0 : look === 4 ? 2 : 4)
      for (let i = 0; i < eyes.length; i += 2) {
        const [, , , radius] = eyes[i]!
        const [, x, y] = eyes[i + 1]!
        expect(radius).toBe("21.5")
        expect(Math.hypot(Number(x), Number(y))).toBeLessThanOrEqual(15)
        expect(Number(eyes[i]![1])).toBeCloseTo(Number(x) * 0.73)
        expect(Number(eyes[i]![2])).toBeCloseTo(Number(y) * 0.73)
      }
    }
  }
})

// Saved results only hold the identifier: these colours must never move with the theme tokens.
it("pins every background and accent colour", () => {
  const grounds = (id: string) => {
    const [figure, costume] = id.split(":") as [string, string]
    const svg = source[`../../assets/rz/avatar/rz-avatar-${figure}-${costume}.svg`]!
    return Array.from({ length: 12 }, (_, b) => /data-rz-part="backdrop"[^]*?fill="([^"]+)"/u.exec(
      decodeURIComponent(renderFigureAvatar(svg, parseFigureAvatar(`dicebear:${id}.b${b}.l0.c0`)!)))![1])
  }
  // Raz sits on b4 and b10 in colours far from the own teal.
  expect(grounds("raz:cat")).toEqual(["rgb(247,178,212)", "rgb(218,184,252)", "rgb(189,191,249)", "rgb(173,203,251)", "rgb(238,221,253)", "rgb(162,231,187)",
    "rgb(255,233,174)", "rgb(255,213,179)", "rgb(248,176,176)", "rgb(253,234,157)", "rgb(255,213,100)", "rgb(158,176,188)"])
  expect(grounds("zoo:crown")).toEqual(["rgb(247,178,212)", "rgb(218,184,252)", "rgb(189,191,249)", "rgb(173,203,251)", "rgb(166,224,222)", "rgb(162,231,187)",
    "rgb(244,145,194)", "rgb(203,153,250)", "rgb(161,163,247)", "rgb(137,180,250)", "rgb(127,211,208)", "rgb(122,220,158)"])
  const night = ["rgb(106,59,107)", "rgb(78,64,146)", "rgb(49,71,144)", "rgb(32,83,146)", "rgb(25,105,117)", "rgb(21,111,82)",
    "rgb(146,63,121)", "rgb(106,71,177)", "rgb(64,81,174)", "rgb(40,98,177)", "rgb(30,129,135)", "rgb(25,138,86)"]
  expect(grounds("zoo:magic")).toEqual(night)
  expect(grounds("raz:snorkel")).toEqual(night.map((ground, b) => b === 4 ? "rgb(103,47,57)" : b === 10 ? "rgb(12,49,73)" : ground))

  for (const [id, part, index, colors] of [
    ["raz:cat", "bell", 0, ["#2858A7", "#A855F7", "#00696C"]],
    ["raz:space", "suit", 2, ["#3B82F6", "#EC4899", "#FFCA3D"]],
    ["zoo:bee", "stripes", 1, ["#2AB6B1", "#EC4899", "#22C55E"]],
    ["raz:punk", "mohawk", 1, ["#3B82F6", "#22C55E", "#FFCA3D"]],
  ] as const) {
    const [figure, costume] = id.split(":") as [string, string]
    const svg = source[`../../assets/rz/avatar/rz-avatar-${figure}-${costume}.svg`]!
    const group = new RegExp(`<g data-rz-part="${part}">[^]*?(?=<g data-rz-part=|</svg>)`, "u").exec(svg)![0]
    const paint = [...new Set(group.match(/#[0-9A-F]{6}/gu))][index]!
    colors.forEach((color, c) => {
      const image = decodeURIComponent(renderFigureAvatar(svg, parseFigureAvatar(`dicebear:${id}.b0.l0.c${c + 1}`)!))
      expect(image.toUpperCase(), `${id}.c${c + 1}`).toContain(group.replaceAll(paint, color).toUpperCase())
    })
  }
  const eyes = decodeURIComponent(renderFigureAvatar(cat, parseFigureAvatar("dicebear:raz:cat.b0.l0.c0")!))
  expect(eyes).toContain('r="21.5" fill="#FFCA3D"')
  expect(eyes).toContain('r="15.5" fill="#0D3046"')
})

it("rejects active content and external resources in a drawing", () => {
  const portrait = parseFigureAvatar("dicebear:raz:cat.b3.l2.c1.m")!
  for (const markup of ['<script/>', '<image href="https://example.invalid"/>', '<g onload ="x"/>', '<path fill="url(https://example.invalid)"/>']) {
    expect(() => renderFigureAvatar(cat.replace("</svg>", markup + "</svg>"), portrait)).toThrow()
  }
})

it("coalesces loads of the same drawing and retries a failed request", async () => {
  const id = "dicebear:raz:cat.b3.l2.c1.m"
  const fetchArt = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockImplementation(async () => new Response(cat))
  vi.stubGlobal("fetch", fetchArt)
  try {
    await expect(figureAvatarUrl(id)).rejects.toThrow()
    const [a, b] = await Promise.all([figureAvatarUrl(id), figureAvatarUrl(id)])
    expect(a).toMatch(/^data:image\/svg\+xml,/u)
    expect(a).toBe(b)
    expect(await figureAvatarUrl(id.slice(0, -2))).not.toBe(a)
    expect(fetchArt).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
  }
})
