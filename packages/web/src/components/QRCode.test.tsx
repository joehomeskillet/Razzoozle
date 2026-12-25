import { mount, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import QRCode from "./QRCode"

const { loadLibrary, append } = vi.hoisted(() => ({ loadLibrary: vi.fn(), append: vi.fn() }))
vi.mock("qr-code-styling", () => {
  loadLibrary()
  class Renderer {
    append = append
    update = vi.fn()
  }
  return { default: Renderer }
})

afterEach(resetHarness)

it("reserves the QR space and loads the renderer only on mount", async () => {
  const node = <QRCode value="https://quiz.example" size={240} />
  const html = renderToStaticMarkup(node)
  expect(html).toContain("width:240px")
  expect(html).toContain("aspect-ratio:1")
  expect(loadLibrary).not.toHaveBeenCalled()

  const container = await mount(node)
  const frame = container.children[0]!
  Object.assign(frame, { replaceChildren: vi.fn() })
  await vi.dynamicImportSettled()
  expect(loadLibrary).toHaveBeenCalledTimes(1)
  expect(append).toHaveBeenCalledWith(frame)
})
