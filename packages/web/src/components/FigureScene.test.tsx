import duoCurious from "@razzoozle/web/assets/rz/duo/rz-duo-curious.svg?raw"
import razCurious from "@razzoozle/web/assets/rz/raz/rz-raz-curious.svg?raw"
import razNeutral from "@razzoozle/web/assets/rz/raz/rz-raz-neutral.svg?raw"
import zooCurious from "@razzoozle/web/assets/rz/zoo/rz-zoo-curious.svg?raw"
import zooNeutral from "@razzoozle/web/assets/rz/zoo/rz-zoo-neutral.svg?raw"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FigureScene } from "./FigureScene"

const pictures = (props: Parameters<typeof FigureScene>[0]) =>
  renderToStaticMarkup(<FigureScene {...props} />).match(/<svg[\s\S]*?<\/svg>/gu) ?? []
const all = (svg: string, pattern: RegExp) => [...svg.matchAll(pattern)].map(([, value]) => value!)
const paths = (svg: string) => all(svg, / d="([^"]+)"/gu)
const tilts = (svg: string) => all(svg, /"(translate\([-\d. ]+\)(?: rotate\([-\d. ]+\))?)"/gu)
/** Pupils: the last circle of an eye. */
const pupils = (svg: string) => all(svg, /cx="([-\d.]+)" cy="[-\d.]+" r="15\.5"/gu)

describe("FigureScene", () => {
  it.each([
    ["duo", 1],
    ["pair", 2],
  ] as const)("draws %s as decoration in the colours of the theme, never stretched", (figures, count) => {
    const html = renderToStaticMarkup(<FigureScene figures={figures} question />)
    expect(html).toContain(`data-figures="${figures}"`)
    expect(html).toMatch(/^<div [^>]*aria-hidden="true"/u)
    const roots = html.match(/<svg [^>]*>/gu)!
    expect(roots).toHaveLength(count)
    for (const root of roots) {
      expect(root).toMatch(/preserveAspectRatio="x(?:Min|Mid|Max)YMax meet"/u)
      expect(root).toContain('focusable="false"')
    }
    expect(html).not.toMatch(/<style|<text|<title|#[\da-f]{3}|class="[^"]*\bpupil\b/iu)
    const colours = all(html, /(?:fill|stroke)="([^"]*)"/gu)
    expect(colours.length).toBeGreaterThan(10)
    expect(colours.filter((colour) => !/^var\(--(?:raz|zoo|figure-(?:cream|gold|line))\)$/u.test(colour))).toEqual([])
  })

  it.each([
    ["Raz, curious", { figures: "pair" }, 0, razCurious],
    ["Zoo, curious", { figures: "pair" }, 1, zooCurious],
    ["Raz at the sign-in", { figures: "pair", neutral: true }, 0, razNeutral],
    ["Zoo at the sign-in", { figures: "pair", neutral: true }, 1, zooNeutral],
    ["both on a phone", { figures: "duo", question: true }, 0, duoCurious],
  ] as const)("shows the figure of the library: %s", (_, props, index, asset) => {
    const svg = pictures(props)[index]!
    expect(paths(svg)).toEqual(paths(asset))
    expect(tilts(asset)).toEqual(expect.arrayContaining(tilts(svg)))
    expect(pupils(svg)).toEqual(pupils(asset))
  })

  it("asks only above the PIN and leaves the figures where they are", () => {
    const [asking] = pictures({ figures: "duo", question: true })
    const [waiting] = pictures({ figures: "duo" })
    const viewBox = (svg: string) => /viewBox="([^"]+)"/u.exec(svg)![1]
    expect(viewBox(waiting!)).toBe(viewBox(asking!))
    expect(paths(asking!).slice(0, paths(waiting!).length)).toEqual(paths(waiting!))
    expect(paths(asking!).length).toBeGreaterThan(paths(waiting!).length)
    for (const svg of pictures({ figures: "pair", question: true })) {
      expect(pictures({ figures: "pair" })).toContain(svg)
    }
  })
})
