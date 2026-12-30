import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Landscape } from "./Landscape"

describe("Landscape", () => {
  it.each([
    ["stage", "0 0 1366 176"],
    ["phone", "0 0 390 214"],
  ] as const)("renders_decorative_surface_geometry: %s", (surface, viewBox) => {
    const html = renderToStaticMarkup(<Landscape surface={surface} />)
    const root = html.slice(0, html.indexOf(">") + 1)
    expect(root).toMatch(/^<svg /)
    expect(root).toContain(`viewBox="${viewBox}"`)
    // A lower slot squeezes the picture instead of cutting off the peaks.
    expect(root).toContain('preserveAspectRatio="none"')
    expect(root).toContain('aria-hidden="true"')
    expect(root).toContain('focusable="false"')
    // index.css moves or hides the ship per scene.
    expect(html.match(/class="landscape-ship"/g)).toHaveLength(1)
    // A drawing for the caller's slot: no position of its own, no workbench CSS, no text.
    expect(html).not.toMatch(/position|fixed|absolute|<style|<text|<title|animat/)
    const fills = [...html.matchAll(/fill="([^"]*)"/g)].map((match) => match[1])
    expect(fills.length).toBeGreaterThan(10)
    expect(fills.filter((fill) => !/^var\(--[a-z]+\)$/.test(fill))).toEqual([])
  })
})
