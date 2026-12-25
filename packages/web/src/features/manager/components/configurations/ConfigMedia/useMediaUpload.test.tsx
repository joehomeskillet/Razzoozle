import { EVENTS } from "@razzoozle/common/constants"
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

it("sends only formats the server accepts", async () => {
  const media = await mountHook(useUpload)
  await upload(media, new File(["x"], "film.mp4", { type: "video/mp4" }), png("a.png"))

  expect(toast.error).toHaveBeenCalledExactlyOnceWith("manager:media.unsupported")
  expect(sent(EVENTS.MEDIA.UPLOAD)).toEqual([expect.objectContaining({ filename: "a.png" })])
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:media.uploaded")
  expect(media().uploading).toBe(false)
})

it("counts only upload acknowledgements and reports a partial batch", async () => {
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
    "manager:bulk.resultSucceeded=1 · manager:bulk.resultFailed=1 · errors:media.saveFailed",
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
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.interrupted")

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
    "manager:bulk.resultFailed=2 · errors:connection.interrupted",
  )
})
