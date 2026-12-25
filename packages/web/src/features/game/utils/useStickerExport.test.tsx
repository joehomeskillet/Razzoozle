import { mountHook, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"
import useStickerExport from "./useStickerExport"

const loadExporter = vi.hoisted(() => vi.fn())
vi.mock("./stickerExport", async (original) => {
  loadExporter()
  return original()
})
vi.mock("modern-screenshot", () => ({
  domToBlob: async () => new Blob(["test"], { type: "image/png" }),
}))

afterEach(resetHarness)

it("loads the exporter on the first tap and starts sharing synchronously on the second", async () => {
  const get = await mountHook(useStickerExport)
  const share = vi.fn(async (_data: ShareData) => undefined)
  vi.stubGlobal("navigator", { share, canShare: () => true })
  expect(loadExporter).not.toHaveBeenCalled()

  await act(async () => { await get().generateSticker(document.createElement("div")) })
  expect(loadExporter).toHaveBeenCalledTimes(1)
  expect(get().hasGenerated).toBe(true)
  expect(share).not.toHaveBeenCalled()

  await act(async () => {
    const outcome = get().shareGenerated()
    expect(share).toHaveBeenCalledWith({ files: [expect.objectContaining({ type: "image/png" })] })
    await expect(outcome).resolves.toBe("shared")
  })
})
