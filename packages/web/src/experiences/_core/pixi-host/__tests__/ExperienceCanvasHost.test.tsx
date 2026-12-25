import {
  cleanup,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { afterEach, expect, it } from "vitest"
import { ExperienceCanvasHost } from "../ExperienceCanvasHost"
import type { ExperienceAttachFn, ExperienceScene } from "../experience-pixi.types"

const scene: ExperienceScene<null> = { updateLayout() {}, destroy() {} }

const sceneRunning = () => document.body.hasAttribute("data-scene-running")

afterEach(cleanup)

// index.css pauses the backdrop on this attribute; Chrome 100 has no :has().
it("tells the page while a scene is running", async () => {
  setupDom()
  let ready = () => {}
  const attach: ExperienceAttachFn<ExperienceScene<null>, unknown, unknown> = async (
    _canvas,
    { onReady },
  ) => {
    ready = () => onReady({}, scene)
    return { scene, dispose() {} }
  }
  const host = (quality: "high" | "static") => (
    <ExperienceCanvasHost
      quality={quality}
      testId="host"
      canvasTestId="canvas"
      ariaLabel="Scene"
      defaultRecipeVersion={1}
      fallback={null}
      backgroundToken="--color-field-cream"
      attach={attach}
      snapshot={null}
      e2eProbeQueryParam="probe"
      e2eProbePropertyName="__probe"
      collectLayoutDiagnostics={() => null}
    />
  )

  render(host("high"))
  expect(sceneRunning()).toBe(false)
  await flushAct(() => ready())
  expect(sceneRunning()).toBe(true)
  render(host("static"))
  expect(sceneRunning()).toBe(false)

  render(host("high"))
  await flushAct(() => ready())
  expect(sceneRunning()).toBe(true)
  render(null)
  expect(sceneRunning()).toBe(false)
})
