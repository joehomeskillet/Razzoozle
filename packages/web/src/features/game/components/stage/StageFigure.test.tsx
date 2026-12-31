import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { StageFigure } from "./StageFigure"

// A static render reads the initial state of the real store, so the theme is a stand-in.
const store = vi.hoisted(() => ({ theme: {} as object }))
vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: Object.assign((select: (state: typeof store) => unknown) => select(store), { getState: () => store }),
}))

const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0

afterEach(() => { store.theme = DEFAULT_THEME })

describe("StageFigure", () => {
  it.each([
    ["start", 2, "figure-flag"],
    ["pause", 0, "figure-steam"],
    ["wait", 2, "figure-glass"],
  ] as const)("%s: one figure with two eyes and something in its hands, in the colours of the theme", (pose, pupils, prop) => {
    const html = renderToStaticMarkup(<StageFigure pose={pose} />)
    expect(count(html, /<svg [^>]*aria-hidden="true" focusable="false"/gu)).toBe(1)
    expect(count(html, /r="35"/gu)).toBe(2)
    // Closed eyes have no pupils.
    expect(count(html, /r="15\.5"/gu)).toBe(pupils)
    expect(html).toContain(prop)
    const colours = [...html.matchAll(/(?:fill|stroke)="([^"]*)"/gu)].map(([, colour]) => colour!)
    expect(colours.filter((colour) => !/^(?:none|var\(--(?:raz|zoo|sonne|schaum|figure-(?:cream|gold|line))\))$/u.test(colour))).toEqual([])
  })

  it("moves only for somebody who saw the change, and never without motion", () => {
    expect(renderToStaticMarkup(<StageFigure pose="start" />)).not.toContain("figure-plays")
    expect(renderToStaticMarkup(<StageFigure pose="start" moves />)).toContain("figure-plays")
    store.theme = { ...DEFAULT_THEME, motionMode: "off" }
    expect(renderToStaticMarkup(<StageFigure pose="start" moves />)).not.toContain("figure-plays")
  })
})
