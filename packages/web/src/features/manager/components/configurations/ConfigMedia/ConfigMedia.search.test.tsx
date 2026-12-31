import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import type { ReactNode } from "react"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import ConfigMedia from "./ConfigMedia"
import { acknowledge, mount, resetHarness } from "../testHarness"

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...actual,
    createDomDocument: () => {
      const document = actual.createDomDocument()
      const createElement = document.createElement
      return Object.assign(document, {
        createElementNS: (_namespace: string, tag: string) => createElement(tag),
      })
    },
  }
})

vi.mock("../../console/workspace/WorkspaceSplit", () => ({
  WorkspaceSplit: ({ children }: { children: (open: () => void) => ReactNode }) => children(() => {}),
}))
vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return { ...actual, createPortal: (children: ReactNode) => children }
})
vi.mock("@radix-ui/react-dialog", async (importOriginal) => {
  const dialog = await importOriginal<typeof import("@radix-ui/react-dialog")>()
  const inline = ({ children }: { children?: ReactNode }) => children
  return { ...dialog, Portal: inline, Content: inline, Overlay: () => null }
})
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ klassenEnabled: false, achievements: [], quizz: [], results: [], submissions: [] }),
}))
vi.mock("../labels/useLabelManager", () => ({
  useLabelManager: () => ({ labels: [] }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/action-footer-host-context", () => ({
  useActionFooterHostOptional: () => ({
    target: {},
    register: vi.fn(() => () => undefined),
    registrationCount: 1,
    setTarget: vi.fn(),
    variant: "compact",
  }),
}))
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => <div>{children}</div> },
  useReducedMotion: () => true,
}))

const find = (node: DomElement, matches: (el: DomElement) => boolean): DomElement | undefined => {
  if (matches(node)) return node
  for (const child of node.children) {
    if ((child as DomElement).nodeType === 1) {
      const hit = find(child as DomElement, matches)
      if (hit) return hit
    }
  }
}

const propsOf = (node: DomElement) => {
  const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))
  return key ? (Reflect.get(node, key) as { onChange?: (e: { target: { value: string } }) => void }) : {}
}

afterEach(resetHarness)

it("finds uploaded media across umlauts, ß, spaces, and hyphens in ConfigMedia search", async () => {
  const container = await mount(<ConfigMedia />)
  await acknowledge(EVENTS.MEDIA.LIST, [
    {
      id: "m1",
      type: "image",
      filename: "bed-finden-santis-fd977569.webp",
      category: "questions",
      source: "upload",
      url: "/media/questions/bed-finden-santis-fd977569.webp",
      size: 1024,
      uploadedAt: "2026-12-24T10:00:00Z",
    },
    {
      id: "m2",
      type: "image",
      filename: "strasse-gross-11223344.webp",
      category: "questions",
      source: "upload",
      url: "/media/questions/strasse-gross-11223344.webp",
      size: 1024,
      uploadedAt: "2026-12-24T10:00:00Z",
    },
  ])

  const searchInput = () => find(container, (el) => el.getAttribute("id") === "media-search")!
  const card = (name: string) =>
    find(container, (el) => el.tagName === "ARTICLE" && el.getAttribute("aria-label") === name)

  for (const query of ["säntis", "bed finden", "bed-finden", "bed säntis"]) {
    await act(async () => propsOf(searchInput()).onChange?.({ target: { value: query } }))
    expect(card("bed-finden-santis"), query).toBeDefined()
    expect(card("strasse-gross-11223344"), query).toBeUndefined()
  }

  await act(async () => propsOf(searchInput()).onChange?.({ target: { value: "groß straße" } }))
  expect(card("strasse-gross-11223344")).toBeDefined()
  expect(card("bed-finden-santis")).toBeUndefined()
})
