import { EVENTS } from "@razzoozle/common/constants"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import {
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
  await reply(EVENTS.MEDIA.UPLOAD_SUCCESS)
  await reply(EVENTS.MEDIA.DATA, [])
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:media.uploaded")
  expect(media().uploading).toBe(false)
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
