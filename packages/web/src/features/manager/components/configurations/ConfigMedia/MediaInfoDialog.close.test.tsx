import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ReactNode, useState } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { mount, resetHarness } from "../testHarness"
import MediaInfoDialog from "./MediaInfoDialog"

// The DOM shim has no portal and no focus trap. Root and Close stay Radix's own.
vi.mock("@radix-ui/react-dialog", async (importOriginal) => {
  const dialog = await importOriginal<typeof import("@radix-ui/react-dialog")>()
  const inline = ({ children }: { children?: ReactNode }) => children
  const Root = (props: React.ComponentProps<typeof dialog.Root>) =>
    props.open ? <dialog.Root {...props} /> : null
  return { ...dialog, Root, Portal: inline, Content: inline, Overlay: () => null }
})
// The DOM shim has no createElementNS.
vi.mock("lucide-react", async importOriginal => ({ ...await importOriginal<typeof import("lucide-react")>(), Eye: () => null, X: () => null }))
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ klassenEnabled: false }),
}))
vi.mock("../labels/useLabelManager", () => ({ useLabelManager: () => ({ labels: [] }) }))

const Opened = () => {
  const [open, setOpen] = useState(true)
  return (
    <MediaInfoDialog open={open} onOpenChange={setOpen} onLabelsChange={() => {}} item={{
      id: "photo", filename: "photo.webp", url: "/media/questions/photo.webp",
      category: "questions", source: "upload", type: "image", size: 2048,
      uploadedAt: "2026-01-01T00:00:00Z",
    }} />
  )
}

const buttons = (node: DomElement): DomElement[] => [
  ...(node.tagName === "BUTTON" ? [node] : []),
  ...(node.children as DomElement[]).filter((child) => child.nodeType === 1).flatMap(buttons),
]

const click = (node: DomElement) => {
  const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))!
  const props = Reflect.get(node, key) as { onClick: (event: object) => void }
  return act(async () => props.onClick({ defaultPrevented: false, preventDefault() {} }))
}

afterEach(resetHarness)

it("closing the preview leaves the details and their preview button in place", async () => {
  const container = await mount(<Opened />)
  const [preview, close] = buttons(container)

  expect(close.getAttribute("aria-label")).toBe("common:close")
  await click(close)
  expect(buttons(container)).toEqual([preview])
})
