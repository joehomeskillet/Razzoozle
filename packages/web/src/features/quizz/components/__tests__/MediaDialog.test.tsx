import { EVENTS } from "@razzoozle/common/constants"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest"

import { mediaDisplayName } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/acceptedMedia"

import { MediaDialog } from "../MediaDialog"
import {
  button,
  cleanup,
  click,
  emit,
  find,
  findAll,
  fire,
  focused,
  hasText,
  mountEditor,
  perform,
  setupDom,
} from "./editorHarness"

vi.mock("react-i18next", async () => (await import("./editorHarness")).i18nMock)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./editorHarness")).socketContextMock,
)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children, footer }: { open: boolean; children: ReactNode; footer?: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}))

beforeEach(setupDom)
afterEach(cleanup)

const LIBRARY = "quizz:media.library"
const ADD = "quizz:media.useSelected"
const dialog = (open: boolean, onPick = vi.fn(), onOpenChange = vi.fn()) =>
  mountEditor(<MediaDialog open={open} onOpenChange={onOpenChange} onPick={onPick} onFile={() => {}} />)
const openLibrary = (onPick?: Mock, onOpenChange?: Mock) => {
  dialog(true, onPick, onOpenChange)
  click(button(LIBRARY))
}
const image = { id: "1", type: "image", filename: "hedgehog.webp", category: "questions", url: "/media/hedgehog.webp" }
const name = mediaDisplayName(image.filename)
const search = () => find((p) => p.id === "media-picker-search")

it("releases an image for picking only once it has loaded", () => {
  const onPick = vi.fn()
  const onOpenChange = vi.fn()
  openLibrary(onPick, onOpenChange)
  fire(EVENTS.MEDIA.DATA, [image])
  const tile = () => find((p) => p.type === "button" && p.title === name)

  // Still loading: it may yet turn out to be missing.
  expect(tile()["aria-disabled"]).toBe(true)
  expect(findAll((p) => p.role === "status" && p["aria-label"] === "common:loading")).toHaveLength(1)
  perform(() => tile().onClick?.({}))
  expect(button(ADD).disabled).toBe(true)

  perform(() => find((p) => p.src === image.url).onLoad())
  expect(tile()["aria-disabled"]).toBeUndefined()
  expect(findAll((p) => p.role === "status")).toHaveLength(0)
  click(tile())
  expect(tile()["aria-pressed"]).toBe(true)
  expect(onPick).not.toHaveBeenCalled()
  click(button(ADD))
  expect(onPick).toHaveBeenCalledExactlyOnceWith({ type: "image", url: image.url })
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
})

it("asks for the library only once it is looked at", () => {
  dialog(true)
  expect(acks()).toEqual([])
  click(button(LIBRARY))
  expect(acks()).toHaveLength(1)
})

it("adds the chosen picture only while its tile shows it", () => {
  const onPick = vi.fn()
  openLibrary(onPick)
  fire(EVENTS.MEDIA.DATA, [image])
  const tile = () => find((p) => p.type === "button" && p.title === name)
  const picture = () => find((p) => p.src === image.url)
  perform(() => picture().onLoad())
  click(tile())
  expect(button(ADD).disabled).toBe(false)

  // Back from another source, the file is loaded anew.
  click(button("quizz:media.link"))
  click(button(LIBRARY))
  expect(button(ADD).disabled).toBe(true)
  perform(() => picture().onLoad())
  expect(button(ADD).disabled).toBe(false)

  click(button("quizz:media.link"))
  click(button(LIBRARY))
  perform(() => picture().onError())
  expect(button(ADD).disabled).toBe(true)
  expect(tile()["aria-pressed"]).toBe(false)
  click(button(ADD))
  expect(onPick).not.toHaveBeenCalled()
})

it("adds no picture that the search has hidden since", () => {
  openLibrary()
  fire(EVENTS.MEDIA.DATA, [image])
  perform(() => find((p) => p.src === image.url).onLoad())
  click(find((p) => p.type === "button" && p.title === name))
  expect(button(ADD).disabled).toBe(false)
  perform(() => search().onChange({ target: { value: "zzz" } }))
  expect(button(ADD).disabled).toBe(true)
})

it("shows the file name without the ID that the editor puts in front", () => {
  openLibrary()
  fire(EVENTS.MEDIA.DATA, [{ ...image, filename: "01a2aef4-d3ad-7634-8f0e-1b2c3d4e5f60-igel-9ce1f56a.webp" }])

  expect(findAll((p) => p.title === mediaDisplayName("igel-9ce1f56a.webp"))).toHaveLength(2)
  expect(hasText("igel")).toBe(true)
  expect(hasText("01a2aef4")).toBe(false)
})

it("shows a loading state until the first reply, not an empty library", () => {
  openLibrary()

  expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")
  expect(hasText("manager:media.emptyHeadline")).toBe(false)

  fire(EVENTS.MEDIA.DATA, [])
  expect(hasText("manager:media.emptyHeadline")).toBe(true)
})

it("shows the load error and lets the user clear the search when a matching file is missing", () => {
  openLibrary()
  fire(EVENTS.MEDIA.DATA, [image])
  perform(() => search().onChange({ target: { value: "hedge" } }))
  perform(() => find((p) => p.src === image.url).onError())

  expect(find((p) => p.type === "button" && p.title === name).disabled).toBe(true)
  expect(hasText("quizz:question.media.loadError")).toBe(true)
  click(button("quizz:picker.clearSearch"))
  expect(search().value).toBe("")
  expect(hasText("quizz:question.media.loadError")).toBe(true)
})

it("says that the library could not be read instead of loading forever", () => {
  openLibrary()

  fire(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
  expect(hasText("errors:media.loadFailed")).toBe(true)
  expect(findAll((p) => p.role === "status")).toEqual([])
  expect(hasText("manager:media.emptyHeadline")).toBe(false)

  fire(EVENTS.MEDIA.DATA, [image])
  expect(hasText("errors:media.loadFailed")).toBe(false)
  expect(findAll((p) => p.src === image.url)).toHaveLength(1)
})

// What socket.io calls on a reply, or with an error once the time limit is up.
const acks = () =>
  emit.mock.calls.filter(([event]) => event === EVENTS.MEDIA.LIST).map((call) => call[2])
const timedOut = new Error("operation has timed out")

it("offers to try again when the server never answers", () => {
  openLibrary()
  perform(() => acks()[0](timedOut))

  expect(hasText("errors:media.loadFailed")).toBe(true)
  expect(findAll((p) => p.role === "status")).toEqual([])
  expect(hasText("manager:media.emptyHeadline")).toBe(false)

  click(button("common:offlinePage.retry"))
  expect(acks()).toHaveLength(2)
  expect(hasText("errors:media.loadFailed")).toBe(false)
  expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")

  perform(() => acks()[1](null, [image]))
  expect(findAll((p) => p.src === image.url)).toHaveLength(1)
})

it("shows the load error for a refused request", () => {
  openLibrary()
  perform(() => acks()[0](null, "errors:class.unauthorized"))

  expect(hasText("errors:media.loadFailed")).toBe(true)
  expect(findAll((p) => p.role === "status")).toEqual([])
})

it("ignores the time limit of a request that was replaced on reopening", () => {
  openLibrary()
  dialog(false)
  openLibrary()
  perform(() => acks()[0](timedOut))

  expect(hasText("errors:media.loadFailed")).toBe(false)
  perform(() => acks()[1](null, [image]))
  expect(findAll((p) => p.src === image.url)).toHaveLength(1)
})

it("clears a search without hits and brings the images back", () => {
  openLibrary()
  fire(EVENTS.MEDIA.DATA, [image])
  perform(() => search().onChange({ target: { value: "zzz" } }))
  expect(findAll((p) => p.src === image.url)).toEqual([])
  expect(hasText("manager:mediaPicker.noResults")).toBe(true)

  click(button("quizz:picker.clearSearch"))

  expect(search().value).toBe("")
  expect(focused).toEqual(["media-picker-search"])
  expect(findAll((p) => p.src === image.url)).toHaveLength(1)
})

it("finds normalized uploaded filenames across umlauts, ß, spaces, and hyphens", () => {
  const santis = {
    id: "2",
    type: "image",
    filename: "bed-finden-santis-fd977569.webp",
    category: "questions",
    url: "/media/bed-finden-santis-fd977569.webp",
  }
  const strasse = {
    id: "3",
    type: "image",
    filename: "grosse-strasse-12345678.webp",
    category: "questions",
    url: "/media/grosse-strasse-12345678.webp",
  }
  openLibrary()
  fire(EVENTS.MEDIA.DATA, [image, santis, strasse])

  for (const query of ["säntis", "bed finden", "bed-finden", "bed säntis"]) {
    perform(() => search().onChange({ target: { value: query } }))
    expect(findAll((p) => p.src === santis.url), query).toHaveLength(1)
    expect(findAll((p) => p.src === image.url), query).toHaveLength(0)
  }

  perform(() => search().onChange({ target: { value: "große straße" } }))
  expect(findAll((p) => p.src === strasse.url)).toHaveLength(1)
  expect(findAll((p) => p.src === santis.url)).toHaveLength(0)
})
