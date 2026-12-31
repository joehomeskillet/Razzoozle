import { EVENTS, MEDIA_UPLOAD_MAX_BYTES } from "@razzoozle/common/constants"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import {
  acknowledge,
  FakeFileReader,
  mountHook,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
} from "../testHarness"
import { useAckQueue } from "../useAckQueue"
import { useMediaUpload } from "./useMediaUpload"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))

afterEach(resetHarness)

const useUpload = () => useMediaUpload(vi.fn(), useAckQueue(EVENTS.MEDIA.ERROR))
const upload = async (media: () => ReturnType<typeof useUpload>, ...files: File[]) => {
  vi.stubGlobal("FileReader", FakeFileReader)
  await act(async () => {
    media().enqueueFiles(files)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}
const png = (name: string) => new File(["x"], name, { type: "image/png" })

it("M09 identifies each file in a mixed upload at the exact byte limit", async () => {
  const media = await mountHook(useUpload)
  const limit = png("limit.png")
  const huge = png("huge.png")
  Object.defineProperty(limit, "size", { value: 8_000_000 })
  Object.defineProperty(huge, "size", { value: 8_000_001 })
  await upload(media, limit, huge, new File(["x"], "film.mp4", { type: "video/mp4" }))
  expect(sent(EVENTS.MEDIA.UPLOAD)).toEqual([expect.objectContaining({ filename: "limit.png" })])
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  expect(toast.error.mock.calls).toEqual([["manager:media.tooLarge"], ["manager:media.unsupported"]])
  expect(toast.success).toHaveBeenCalledWith("manager:media.uploaded · limit.png")
})

it("sends only formats the server accepts", async () => {
  const media = await mountHook(useUpload)
  await upload(media, new File(["x"], "film.mp4", { type: "video/mp4" }), png("a.png"))

  expect(toast.error).toHaveBeenCalledExactlyOnceWith("manager:media.unsupported")
  expect(sent(EVENTS.MEDIA.UPLOAD)).toEqual([expect.objectContaining({ filename: "a.png" })])
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:media.uploaded · a.png")
  expect(media().uploading).toBe(false)
})

it("accepts the size limit and includes the filename when a file is one byte larger", async () => {
  const media = await mountHook(useUpload)
  const huge = png("riesig.png")
  const limit = png("limit.png")
  Object.defineProperty(huge, "size", { value: MEDIA_UPLOAD_MAX_BYTES + 1 })
  Object.defineProperty(limit, "size", { value: MEDIA_UPLOAD_MAX_BYTES })
  const i18nMod = await import("react-i18next")
  const spy = vi.spyOn(i18nMod, "useTranslation")
  await upload(media, huge, limit)

  expect(toast.error).toHaveBeenCalledExactlyOnceWith("manager:media.tooLarge")
  expect(sent(EVENTS.MEDIA.UPLOAD)).toEqual([expect.objectContaining({ filename: "limit.png" })])
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  spy.mockRestore()
  const locales = ["de", "en", "es", "fr", "it", "zh"] as const
  for (const locale of locales) {
    const mod = await import(`@razzoozle/web/locales/${locale}/manager.json`)
    expect(mod.default.media.tooLarge).toContain("{{name}}")
  }
})

it("counts only upload acknowledgements and reports failed filenames in a partial batch", async () => {
  const media = await mountHook(useUpload)
  await upload(media, png("a.png"), png("b.png"))
  await reply(EVENTS.MEDIA.UPLOAD_SUCCESS, { url: "/media/generated/a-1.webp" })
  await reply(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
  expect(sent(EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  await vi.waitFor(() => expect(sent(EVENTS.MEDIA.UPLOAD)).toHaveLength(2))

  await acknowledge(EVENTS.MEDIA.UPLOAD, "errors:media.saveFailed")
  expect(media().uploading).toBe(false)
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(
    "manager:bulk.resultSucceeded=1 · manager:bulk.resultFailed=1 · errors:media.saveFailed · b.png",
  )
})

it("reports failed filenames on FileReader read errors and socket timeouts", async () => {
  const media = await mountHook(useUpload)
  vi.stubGlobal("FileReader", class {
    result = "data:image/png;base64,"
    onload = () => undefined
    onerror = () => undefined
    abort = vi.fn()
    readAsDataURL(file: File) {
      queueMicrotask(() => {
        if (file.name === "kaputt.png") this.onerror()
        else this.onload()
      })
    }
  })

  await act(async () => {
    media().enqueueFiles([png("ok.png"), png("kaputt.png"), png("langsam.png")])
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  await vi.waitFor(() => expect(sent(EVENTS.MEDIA.UPLOAD)).toHaveLength(2))

  // Simulate timeout on the third upload via socket.timeout callback error.
  const { io } = await import("../testHarness")
  const lastCall = io.emit.mock.calls.at(-1)
  const cb = lastCall?.[2] as ((err: Error | null, reply?: unknown) => void)
  await act(async () => cb(new Error("timeout")))

  expect(toast.error).toHaveBeenCalledExactlyOnceWith(
    "manager:bulk.resultSucceeded=1 · manager:bulk.resultFailed=2 · manager:media.uploadFailed · kaputt.png, langsam.png",
  )
})

it("stops reading a file whose upload has already failed", async () => {
  const readers: { onload: () => void; onerror: () => void; abort: () => void }[] = []
  const media = await mountHook(useUpload)
  vi.stubGlobal("FileReader", class {
    result = "data:image/png;base64,"
    onload = () => undefined
    onerror = () => undefined
    abort = vi.fn()
    constructor() {
      readers.push(this)
    }
    readAsDataURL() {}
  })
  await act(async () => media().enqueueFiles([png("old.png")]))
  await setConnected(false)
  await setConnected(true)
  await act(async () => media().enqueueFiles([png("new.png")]))
  expect(readers[0].abort).toHaveBeenCalled()

  // The old read ends while the new file is under way.
  await act(async () => readers[0].onload())
  await act(async () => readers[0].onerror())
  expect(sent(EVENTS.MEDIA.UPLOAD)).toEqual([])
  expect(media().uploading).toBe(true)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.interrupted · old.png")

  await act(async () => readers[1].onload())
  expect(sent(EVENTS.MEDIA.UPLOAD)).toEqual([expect.objectContaining({ filename: "new.png" })])
})

it("releases the upload button when the connection drops", async () => {
  const media = await mountHook(useUpload)
  await upload(media, png("a.png"), png("b.png"))
  expect(media().uploading).toBe(true)
  expect(sent(EVENTS.MEDIA.UPLOAD)).toHaveLength(1)

  await setConnected(false)
  expect(media().uploading).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(
    "manager:bulk.resultFailed=2 · errors:connection.interrupted · a.png, b.png",
  )
})
