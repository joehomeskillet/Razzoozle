import { TEAMS } from "@razzoozle/common/constants"
import { ACHIEVEMENTS_REGISTRY } from "@razzoozle/common/achievements"
import { POWERUP_TYPES } from "@razzoozle/web/features/game/components/player/flower-battle.types"
import { EXPERIENCE_MODES } from "@razzoozle/web/features/manager/components/configurations/play/playOptions"
import { describe, expect, it } from "vitest"
import { avatarArt } from "./art/avatar"
import { QUIZ_COVERS } from "@razzoozle/common/validators/quizz"
import { quizCoverUrl, suggestedCover, titleCoverUrl } from "./art/cover"
import { crestArt, crestRatio } from "./art/crest"
import * as duo from "./art/duo"
import * as full from "./art/full"
import { gestureArt } from "./art/gesture"
import * as live from "./art/live"
import * as phone from "./art/phone"
import { powerArt } from "./art/power"
import * as raz from "./art/raz"
import { recapArt } from "./art/recap"
import * as story from "./art/story"
import { teamArt } from "./art/team"
import { trophyArt, trophyAssets } from "./art/trophy"
import { worldArt, worldRatio } from "./art/world"
import { zeichenArt } from "./art/zeichen"
import * as zoo from "./art/zoo"

const nameOf = (path: string) => path.replace(/^.*\/rz\/([a-z]+)\/rz-\1-(.*)\.svg$/u, "$1/$2")
const sources = Object.entries(import.meta.glob<string>("../../assets/rz/*/*.svg", { eager: true, import: "default", query: "?raw" }))
  .map(([path, svg]) => [nameOf(path), svg] as const)

// The same file has another address with ?inline and ?no-inline.
const names = new Map([
  import.meta.glob<string>("../../assets/rz/*/*.svg", { eager: true, import: "default" }),
  import.meta.glob<string>("../../assets/rz/*/*.svg", { eager: true, import: "default", query: "?inline" }),
  import.meta.glob<string>("../../assets/rz/*/*.svg", { eager: true, import: "default", query: "?no-inline" }),
  import.meta.glob<string>("../../assets/rz/*/*.svg", { eager: true, import: "default", query: "?raw" }),
].flatMap((files) => Object.entries(files).map(([path, url]) => [url, nameOf(path)] as const)))

const numbers = (text: string) => (text.match(/-?(?:\d+\.?\d*|\.\d+)/gu) ?? []).map(Number)
/** Four curves from tip to tip that come close to the centre in between. */
function isFourPointedStar(d: string) {
  const curves = (d.match(/[a-y][^a-z]*/giu) ?? []).slice(1)
  if (curves.length !== 4 || curves.some((curve) => !/^[CQ]/u.test(curve))) return false
  const points = curves.map((curve) => {
    const n = numbers(curve)
    return Array.from({ length: n.length / 2 }, (_, i) => [n[i * 2]!, n[i * 2 + 1]!] as const)
  })
  const tips = points.map((curve) => curve.at(-1)!)
  const centre = [0, 1].map((axis) => tips.reduce((sum, tip) => sum + tip[axis]!, 0) / 4)
  const distance = (point: readonly number[]) => Math.hypot(point[0]! - centre[0]!, point[1]! - centre[1]!)
  const reach = Math.min(...tips.map(distance))
  return points.every((curve) => curve.slice(0, -1).every((control) => distance(control) < reach * 0.5))
}

describe("drawings of Raz and Zoo", () => {
  it("knows a four-pointed star from a circle and a five-pointed star", () => {
    expect(isFourPointedStar("M0 -22C3 -5 5 -3 22 0C5 3 3 5 0 22C-3 5 -5 3 -22 0C-5 -3 -3 -5 0 -22Z")).toBe(true)
    expect(isFourPointedStar("M40 9Q41.3 18.7 50 20Q41.3 21.3 40 30Q38.7 21.3 30 20Q38.7 18.7 40 9Z")).toBe(true)
    expect(isFourPointedStar("M0 -10C6 -10 10 -6 10 0C10 6 6 10 0 10C-6 10 -10 6 -10 0C-10 -6 -6 -10 0 -10Z")).toBe(false)
    expect(isFourPointedStar("M0 -24L7 -8L24 -7L11 5L15 23L0 13L-15 23L-11 5L-24 -7L-7 -8Z")).toBe(false)
  })

  it.each(sources)("%s is free of names, active content and AI stars", (_, svg) => {
    expect(svg).not.toMatch(/<(?:title|desc|text|script|image|use|foreignObject)\b/u)
    expect(svg).not.toMatch(/\s(?:id|role|aria-[a-z]+|on[a-z]+|(?:xlink:)?href)=/u)
    expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(/url\(|@import|https?:|\/\//u)
    expect(/<svg [^>]*>/u.exec(svg)![0]).not.toMatch(/ (?:width|height)=/u)
    expect([...svg.matchAll(/ d="([^"]+)"/gu)].map(([, d]) => d!).filter(isFourPointedStar)).toEqual([])
  })

  it("keeps fixed ID suggestions and falls back for unknown motifs", () => {
    expect(suggestedCover("a")).toBe("rz:books")
    expect(suggestedCover("abc")).toBe("rz:computer")
    expect(suggestedCover("quiz-1")).toBe("rz:space")
    expect(suggestedCover("geografie-e329aA")).toBe("rz:lab")
    expect(quizCoverUrl("abc", "rz:future")).toBe(quizCoverUrl("abc"))
    expect(quizCoverUrl("abc", "/media/a.png")).toBe("/media/a.png")
    for (const cover of QUIZ_COVERS) {
      expect(names.get(quizCoverUrl("abc", cover))).toBe(`cover/${cover.slice(3)}`)
    }
  })

  it("takes the picture of a title only from the one quiz with that title", () => {
    const first = { id: "a", subject: "Brüche", cover: "rz:space" }
    const second = { id: "b", subject: "Brüche", cover: "rz:lab" }
    expect(titleCoverUrl("Brüche", [first])).toBe(quizCoverUrl("a", "rz:space"))
    const neutral = titleCoverUrl("Brüche", [])
    expect(titleCoverUrl("Brüche", [first, second])).toBe(neutral)
    expect(titleCoverUrl("Brüche", [second, first])).toBe(neutral)
  })

  it("registers every file", async () => {
    const urls = [
      ...QUIZ_COVERS.map((cover) => quizCoverUrl("", cover)),
      ...[raz, zoo, duo, full, story, live, phone].flatMap((group) => Object.values(group)),
      ...[teamArt, trophyAssets, recapArt, powerArt, worldArt, zeichenArt].flatMap((group) => Object.values(group)),
      ...avatarArt.map(({ src }) => src),
      ...(await Promise.all(Object.values(crestArt).map((load) => load()))).map((file) => file.default),
      ...(await Promise.all(Object.values(gestureArt).map(({ load }) => load()))).map((file) => file.default),
    ].filter((value) => typeof value === "string")
    expect(new Set(urls.map((url) => names.get(url)))).toEqual(new Set(sources.map(([name]) => name)))
  })

  it("gives every key its own drawing", async () => {
    const drawn = (art: Record<string, string>) => Object.fromEntries(Object.entries(art).map(([key, url]) => [key, names.get(url)]))
    const expected = (group: string, keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, `${group}/${key}`]))
    expect(drawn(teamArt)).toEqual(expected("team", TEAMS))
    expect(drawn(trophyArt)).toEqual(expected("trophy", ACHIEVEMENTS_REGISTRY.map(({ id }) => id)))
    expect(drawn(powerArt)).toEqual(expected("power", POWERUP_TYPES))
    for (const key of POWERUP_TYPES) expect(names.get(zeichenArt[key])).toBe(`zeichen/${key}`)
    expect(drawn(recapArt)).toEqual(expected("recap", Object.keys(recapArt)))
    expect(drawn(worldArt)).toEqual(Object.fromEntries(EXPERIENCE_MODES.map(({ mode, key }) => [mode, `world/${key}`])))
    expect(avatarArt.map(({ figure, costume, src }) => [names.get(src), `avatar/${figure}-${costume}`]).filter(([a, b]) => a !== b)).toEqual([])
    for (const [key, load] of Object.entries(crestArt)) expect(names.get((await load()).default)).toBe(`crest/${key}`)
    for (const [key, { load }] of Object.entries(gestureArt)) expect(names.get((await load()).default)).toBe(`gesture/${key}`)
    for (const [group, art] of Object.entries({ raz, zoo, duo, full, story, live, phone })) {
      for (const [key, url] of Object.entries(art)) {
        if (typeof url !== "string") continue
        expect(names.get(url)!.replace(/[/-](\w)/gu, (_, letter: string) => letter.toUpperCase())).toBe(key)
        expect(names.get(url)).toMatch(new RegExp(`^${group}/`, "u"))
      }
    }
  })

  it("keeps the keys and the order of the avatars that saved results refer to", () => {
    expect(avatarArt.slice(0, 24).map(({ figure, costume }) => `${figure}:${costume}`)).toEqual([
      "raz:beanie", "raz:bunny", "raz:cat", "raz:chef", "raz:dragon", "raz:headphones",
      "raz:pirate", "raz:punk", "raz:robot", "raz:snorkel", "raz:space", "raz:sport",
      "zoo:bee", "zoo:crown", "zoo:explorer", "zoo:flowers", "zoo:hero", "zoo:magic",
      "zoo:mushroom", "zoo:pilot", "zoo:ramen", "zoo:shark", "zoo:sleepy", "zoo:viking",
    ])
  })

  it("states the shape of every drawing that is not square", () => {
    const ratios: Record<string, number> = {
      cover: 16 / 9,
      raz: raz.razRatio, zoo: zoo.zooRatio, duo: duo.duoRatio, story: story.storyRatio, live: live.liveRatio, crest: crestRatio, world: worldRatio,
    }
    for (const [name, svg] of sources) {
      const [, , width, height] = numbers(/viewBox="([^"]+)"/u.exec(svg)![1]!)
      const [group, key] = name.split("/") as [string, keyof typeof gestureArt]
      const ratio = group === "gesture" ? gestureArt[key].ratio
        : group === "phone" ? phone.phoneRatio[key] : ratios[group] ?? 1
      expect(width! / height!, name).toBeCloseTo(ratio)
    }
  })

  it("plays every gesture once and only for people who want motion", async () => {
    for (const { load } of Object.values(gestureArt)) {
      const svg = (await load()).default
      const played = [...svg.matchAll(/animation:[^}]+/gu)].map(([rule]) => rule)
      expect(played.length).toBeGreaterThan(0)
      expect(played.every((rule) => / 1 both$/u.test(rule))).toBe(true)
      expect(svg.replace(/^@media \(prefers-reduced-motion:no-preference\).*$/gmu, "")).not.toContain("animation:")
    }
  })
})
