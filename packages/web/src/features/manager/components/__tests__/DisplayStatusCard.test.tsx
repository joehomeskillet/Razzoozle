import { EVENTS } from "@razzoozle/common/constants"
import {
  createDomDocument,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import deManager from "@razzoozle/web/locales/de/manager.json"
import type { PropsWithChildren } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import DisplayStatusCard from "../DisplayStatusCard"

type DisplayStatus = {
  displays: { socketId: string; name: string; lastPingAt: number }[]
}

const hooks = vi.hoisted(() => ({
  status: vi.fn<(data: DisplayStatus) => void>(),
  open: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: (event: string, callback: (data: DisplayStatus) => void) => {
    if (event === EVENTS.DISPLAY.STATUS) hooks.status.mockImplementation(callback)
  },
}))
vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({ children, onClick }: PropsWithChildren<{ onClick: () => void }>) => {
    hooks.open.mockImplementation(onClick)
    return <div>{children}</div>
  },
}))
vi.mock("lucide-react", () => ({ Monitor: () => null }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { seconds?: number }) => {
      const name = key.split(".").at(-1) as keyof typeof deManager.display.status
      return deManager.display.status[name].replace(
        "{{seconds}}",
        String(options?.seconds),
      )
    },
  }),
}))

type Node = { children?: Node[]; textContent?: string }

const textOf = (node: Node): string =>
  [node.textContent ?? "", ...(node.children ?? []).map(textOf)].join(" ")

let root: Root
let container: Node

beforeEach(async () => {
  const doc = createDomDocument()
  const { createElement } = doc
  Object.assign(doc, {
    createElement: (tag: string) => {
      const element = createElement(tag)
      return Object.assign(element, {
        focus: () => { doc.activeElement = element },
      })
    },
    createTextNode: (text: string) => ({ nodeType: 3, textContent: text }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000)
  const element = doc.createElement("div")
  container = element as Node
  root = createRoot(element as unknown as HTMLElement)
  await flushAct(() => root.render(<DisplayStatusCard />))
  await flushAct(() => hooks.open())
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("shows a 40-second-old display as offline immediately after an empty period", async () => {
  vi.mocked(Date.now).mockReturnValue(1_800_000_060_000)
  await flushAct(() =>
    hooks.status({
      displays: [{ socketId: "screen", name: "Aula-Rechner", lastPingAt: 1_800_000_020 }],
    }),
  )
  expect(textOf(container)).toContain("Offline")
  expect(textOf(container)).toContain("zuletzt vor 40\u00a0s")

  await flushAct(() => hooks.status({ displays: [] }))
  expect(textOf(container)).toContain(deManager.display.status.empty)
  expect(textOf(container)).not.toContain("Aula-Rechner")
})
