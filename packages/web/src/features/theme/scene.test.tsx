import { STATUS } from "@razzoozle/common/types/game/status"
import { createDomDocument, flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { StrictMode, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { sceneFromStatus, useScene, type Scene, type Surface } from "./scene"
import { registerScene } from "./apply"

it("maps_scene_from_real_status", () => {
  expect(Object.fromEntries(Object.values(STATUS).map((status) => [status, sceneFromStatus(status)]))).toEqual({
    SHOW_ROOM: "lobby",
    SHOW_START: "lobby",
    PAUSED: "lobby",
    SHOW_PREPARED: "question",
    SHOW_QUESTION: "question",
    SELECT_ANSWER: "question",
    SHOW_RESULT: "reveal",
    SHOW_RESPONSES: "reveal",
    SHOW_ROUND_RECAP: "reveal",
    SHOW_LEADERBOARD: "ranking",
    FINISHED: "podium",
    WAIT: "lobby",
  })
  expect(["question", "answering", "result", "finished", "idle", "loading", "name", "toString", undefined].map(sceneFromStatus)).toEqual([
    "question", "question", "reveal", "podium", "work", "work", "work", "work", "work",
  ])
})

function SceneRoute({ scene, surface, children }: {
  scene: Scene
  surface: Surface
  children?: ReactNode
}) {
  useScene(scene, surface)
  return children
}

it.each([false, true])("restores_attributes_across_nested_routes (StrictMode=%s)", async (strict) => {
  const dom = createDomDocument()
  const html = dom.createElement("html")
  html.setAttribute("data-scene", "work")
  vi.stubGlobal("document", Object.assign(dom, { documentElement: html }))
  vi.stubGlobal("window", dom.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const root = createRoot(dom.createElement("div") as unknown as HTMLElement)

  const render = (content: ReactNode) => flushAct(() => root.render(
    strict ? <StrictMode>{content}</StrictMode> : content,
  ))
  const read = () => [html.getAttribute("data-scene"), html.getAttribute("data-surface")]
  const phone = (scene: Scene) => <SceneRoute key="phone" scene={scene} surface="phone" />
  const stage = <SceneRoute key="stage" scene="ranking" surface="stage" />
  const nested = (children?: ReactNode) => <section>{children}</section>

  try {
    await render(nested(phone("start")))
    expect(read()).toEqual(["start", "phone"])
    await render(nested(phone("question")))
    expect(read()).toEqual(["question", "phone"])
    await render(nested(phone("lobby")))
    expect(read()).toEqual(["lobby", "phone"])
    await render(nested([phone("lobby"), stage]))
    expect(read()).toEqual(["ranking", "stage"])
    await render(nested([phone("question"), stage]))
    expect(read()).toEqual(["ranking", "stage"])
    await render(nested([stage]))
    expect(read()).toEqual(["ranking", "stage"])
    await render(nested())
    expect(read()).toEqual(["work", null])
  } finally {
    await flushAct(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it("ignores a repeated cleanup after a newer route takes over", () => {
  const dom = createDomDocument()
  const html = dom.createElement("html")
  html.setAttribute("data-scene", "work")
  vi.stubGlobal("document", Object.assign(dom, { documentElement: html }))
  const leavePhone = registerScene(["question", "phone"])!
  leavePhone()
  const leaveStage = registerScene(["ranking", "stage"])!

  try {
    leavePhone()
    expect(html.getAttribute("data-scene")).toBe("ranking")
    expect(html.getAttribute("data-surface")).toBe("stage")
  } finally {
    leaveStage()
    vi.unstubAllGlobals()
  }
  expect(html.getAttribute("data-scene")).toBe("work")
  expect(html.getAttribute("data-surface")).toBeNull()
})
