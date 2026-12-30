import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import { attachTrenchPixiApplication } from "../../deep-sea/attachTrenchPixiApplication"
import { attachGardenPixiApplication } from "../../flower-battle/attachGardenPixiApplication"
import { attachPyramidPixiApplication } from "../../pyramid/attachPyramidPixiApplication"
import { ClimberView, POSE_CONFIG } from "../../pyramid/rendering/ClimberView"
import { ExperienceCanvasHost } from "../pixi-host"

// The design can switch motion off while the system still allows it.
vi.mock("@razzoozle/web/features/theme/preferences", () => ({ isMotionReduced: () => true }))

const environment = {
  devicePixelRatio: 1,
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  document: { visibilityState: "visible" as const, addEventListener() {}, removeEventListener() {} },
}
const app = () => ({
  canvas: {} as HTMLCanvasElement,
  renderer: { resize() {}, width: 800, height: 600 },
  stage: { addChild() {} },
  ticker: { start() {}, stop() {} },
  destroy() {},
})
const scene = () => ({ updateSnapshot() {}, updateLayout() {}, destroy() {} }) as never

it.each([
  ["Tiefsee", attachTrenchPixiApplication],
  ["Pyramide", attachPyramidPixiApplication],
  ["Blüten-Battle", attachGardenPixiApplication],
])("%s starts still when motion is off", async (_world, attach) => {
  const canvas = { clientWidth: 800, clientHeight: 600 } as HTMLCanvasElement
  const result = await attach(
    canvas, { background: 0, createApplication: async () => app(), createScene: scene }, environment)
  expect(result.prefersReducedMotion).toBe(true)
  result.dispose()
})

it("the canvas host reports it and lowers the quality", () => {
  const html = renderToStaticMarkup(
    <ExperienceCanvasHost
      testId="host" canvasTestId="canvas" ariaLabel="Szene" defaultRecipeVersion={1}
      backgroundToken="--pyramid-sky" attach={vi.fn()} snapshot={null} fallback={null}
      e2eProbeQueryParam="probe" e2eProbePropertyName="__probe" quality="high" collectLayoutDiagnostics={() => ({})}
    />,
  )
  expect(html).toContain('data-reduced-motion="true"')
  expect(html).toContain('data-quality="low"')
})

it("a climber takes its pose at once", () => {
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
  const view = new ClimberView({ teamTint: 0, teamName: "Fuchs", teamSymbol: "▲", ink: 0 })
  view.setPose("climb")
  expect(view.root.getChildByLabel("climber-figure")!.rotation).toBe(POSE_CONFIG.climb.rotation)
  view.destroy()
  vi.unstubAllGlobals()
})
