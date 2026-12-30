// Which question gets the media: late replies, half-typed URLs, deleted slides.
import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import {
  button,
  choice,
  cleanup,
  click,
  connection,
  editor,
  emitted,
  find,
  findAll,
  fire,
  focused,
  hasText,
  mountEditor,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { act, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuestionEditorMedia from "./QuestionEditorMedia"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("react-hot-toast", () => ({ default: toast }))
vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).socketContextMock,
)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children, footer }: { open: boolean; children: ReactNode; footer?: ReactNode }) =>
    open ? <div role="dialog">{children}{footer}</div> : null,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, title, description, confirmLabel, extraAction, onConfirm, onOpenChange }: {
    open: boolean; title: string; confirmLabel: string; onConfirm: () => void
    description: string; onOpenChange: (open: boolean) => void
    extraAction?: { label: string; onClick: () => void }
  }) => open ? <div role="alertdialog">
    <h2>{title}</h2>
    <p>{description}</p>
    <Button onClick={() => onOpenChange(false)}>Cancel</Button>
    <Button onClick={() => { onConfirm(); onOpenChange(false) }}>{confirmLabel}</Button>
    {extraAction && <Button onClick={() => { extraAction.onClick(); onOpenChange(false) }}>{extraAction.label}</Button>}
  </div> : null,
}))

const { MANAGER } = EVENTS
const GENERATE = "quizz:question.media.generate"
const AI = "quizz:question.media.generateImage"
const DEVICE = "quizz:media.device"
const LINK = "quizz:media.link"
const REMOVE = "quizz:media.remove"
const PROMPT = "quizz:question.media.aiPromptPlaceholder"
const isOpen = () => findAll((p) => p.role === "dialog").length === 1
const openDialog = () => click(find((p) => p.id === "media-picker-trigger"))
const openSource = (label: string) => {
  if (!isOpen()) openDialog()
  click(button(label))
}
const input = (placeholder: string) =>
  find((p) => p.placeholder === placeholder)
const type = (placeholder: string, value: string) => {
  if (!findAll((p) => p.placeholder === placeholder).length) openSource(placeholder === PROMPT ? AI : LINK)
  perform(() => input(placeholder).onChange({ target: { value } }))
}
const typePrompt = (value: string) => type(PROMPT, value)
const typeUrl = (value: string) =>
  type("quizz:question.mediaUrlPlaceholder", value)
const media = () => editor.questions.map((q) => q.media?.url)
const setImageAi = (imageAiConfigured: boolean) =>
  useManagerStore.setState({ config: { imageAiConfigured } as ManagerConfig })

beforeEach(() => {
  setupDom()
  setImageAi(true)
})
afterEach(() => {
  cleanup()
  useManagerStore.setState({ config: null })
  vi.useRealTimers()
})

describe("generated and uploaded images", () => {
  it("reach the question they were requested for", () => {
    mountEditor(<QuestionEditorMedia />, [
      choice("A"),
      choice("B", ["a", "b"], {
        media: { type: "image", url: "/media/b.webp" },
      }),
    ])
    typePrompt("Igel")
    click(button(GENERATE))

    perform(() => editor.setCurrentIndex(1))
    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

    expect(media()).toEqual(["/media/igel.webp", "/media/b.webp"])
  })

  it("close the dialog on arrival, which stays closed when the picture is removed", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    typePrompt("Igel")
    click(button(GENERATE))
    expect(isOpen()).toBe(true)
    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })
    expect(isOpen()).toBe(false)

    click(button(REMOVE))
    expect(editor.currentQuestion.media).toBeUndefined()
    expect(isOpen()).toBe(false)
  })

  it("block a second request on another question until the reply", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    typePrompt("Igel")
    click(button(GENERATE))

    perform(() => editor.setCurrentIndex(1))
    typePrompt("Fuchs")
    expect(button(GENERATE).disabled).toBe(true)
    click(button(GENERATE))
    expect(emitted(MANAGER.GENERATE_IMAGE)).toEqual([{ prompt: "Igel" }])

    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })
    // The prompt being typed for B survives the reply for A.
    expect(input(PROMPT).value).toBe("Fuchs")
    click(button(GENERATE))
    expect(emitted(MANAGER.GENERATE_IMAGE)).toHaveLength(2)
  })

  it("are dropped with a notice when the question was deleted", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    typePrompt("Igel")
    click(button(GENERATE))

    perform(() => editor.removeQuestion(0))
    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

    expect(media()).toEqual([undefined])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:question.media.targetGone",
    )
  })

  const chooseFile = async (name: string, type: string, size = 10) => {
    vi.stubGlobal(
      "FileReader",
      class {
        result = ""
        onload = () => {}
        readAsDataURL(file: File) {
          this.result = `data:${file.type};base64,AA==`
          this.onload()
        }
      },
    )
    const file = new File(["x"], name, { type })
    Object.defineProperty(file, "size", { value: size })
    openSource(DEVICE)
    await act(async () => {
      find((p) => p.type === "file").onChange({ target: { files: [file], value: name } })
    })
  }
  const chooseImage = () => chooseFile("a.png", "image/png")

  it.each([
    ["quizz:dropPin.keepZones", false],
    ["Cancel", false],
    ["quizz:dropPin.keepZones", true],
  ])("keeps the first zone prompt on %s (queued target changed: %s)", async (action, stale) => {
    const zone = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 }
    const oldUrl = "https://example.org/old.png"
    const link = "https://example.org/new.png"
    mountEditor(<QuestionEditorMedia />, ["Map A", "Map B"].map(name =>
      choice(name, [], { type: "drop-pin", media: { type: "image", url: oldUrl }, hotspots: [zone] }),
    ))
    await chooseImage()
    const [{ filename }] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string }[]
    const url = `/media/questions/${filename.slice(0, -4)}-9ce1f56a.webp`
    perform(() => editor.setCurrentIndex(1))
    typeUrl(link)
    click(button("quizz:question.media.image"))
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })

    expect(media()).toEqual([oldUrl, oldUrl])
    if (stale) perform(() => editor.updateQuestion(0, { media: { type: "image", url: "/media/changed.webp" } }))
    click(button(action))
    const expectedB = action === "Cancel" ? oldUrl : link
    expect(editor.questions[1].hotspots).toEqual([zone])
    if (stale) {
      expect(media()).toEqual(["/media/changed.webp", expectedB])
      expect(toast.error).toHaveBeenCalledWith("quizz:question.media.targetChanged")
    } else {
      expect(media()).toEqual([oldUrl, expectedB])
      click(button("quizz:dropPin.resetZones"))
      expect(media()).toEqual([url, expectedB])
      expect(editor.questions[0].hotspots).toEqual([])
    }
    expect(hasText("quizz:dropPin.replaceImageTitle")).toBe(false)
  })

  it.each(["link", "library", "upload", "ai"])("asks about zones before applying a replacement via %s", async (source) => {
    const oldUrl = "https://example.org/old.png"
    const zone = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 }
    mountEditor(<QuestionEditorMedia />, [
      choice("Map", [], { type: "drop-pin", media: { type: "image", url: oldUrl }, hotspots: [zone] }),
      choice("Other"),
    ])
    click(button("quizz:dropPin.change"))
    let url = "https://example.org/new.png"
    if (source === "link") {
      typeUrl(url)
      click(button("quizz:question.media.image"))
    } else if (source === "library") {
      openSource("quizz:media.library")
      fire(EVENTS.MEDIA.DATA, [{ id: "map", type: "image", filename: "map.png", url }])
      perform(() => find((p) => p.src === url).onLoad())
      click(find((p) => p.title === "map"))
      click(button("quizz:media.useSelected"))
    } else if (source === "upload") {
      await chooseImage()
      const [{ filename }] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string }[]
      url = `/media/questions/${filename.slice(0, -4)}-9ce1f56a.webp`
      perform(() => editor.setCurrentIndex(1))
      fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
    } else {
      typePrompt("New map")
      click(button(GENERATE))
      fire(MANAGER.IMAGE_GENERATED, { url })
    }
    expect(media()).toEqual([oldUrl, undefined])
    expect(hasText("quizz:dropPin.replaceImageTitle")).toBe(true)
    click(button(source === "link" ? "quizz:dropPin.keepZones" : "quizz:dropPin.resetZones"))
    expect(media()).toEqual([url, undefined])
    expect(editor.questions[0].hotspots).toEqual(source === "link" ? [zone] : [])
  })

  it("uploads manager images to the library and applies the matching asset to the original question", async () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    await chooseImage()

    const uploads = emitted(EVENTS.MEDIA.UPLOAD)
    expect(uploads).toEqual([
      expect.objectContaining({
        category: "questions",
        dataUrl: "data:image/png;base64,AA==",
      }),
    ])
    expect(emitted(MANAGER.SUBMIT_UPLOAD_IMAGE)).toEqual([])
    const { filename } = uploads[0] as { filename: string }
    const savedFilename = `${filename.slice(0, -4)}-9ce1f56a.webp`
    const url = `/media/questions/${savedFilename}`

    perform(() => editor.setCurrentIndex(1))
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    expect(emitted(EVENTS.MEDIA.LIST)).toHaveLength(1)
    const other = {
      filename: "a-20da061b.webp",
      url: "/media/questions/a-20da061b.webp",
      category: "questions",
      type: "image",
    }
    fire(EVENTS.MEDIA.DATA, [other])
    expect(media()).toEqual([undefined, undefined])

    fire(EVENTS.MEDIA.DATA, [other, { ...other, filename: savedFilename, url }])

    expect(media()).toEqual([url, undefined])
  })

  it("applies a stored upload although the library cannot be read", async () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    await chooseImage()
    const [{ filename }] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string }[]
    const url = `/media/questions/${filename.slice(0, -4)}-9ce1f56a.webp`

    // The confirmation of another upload and a failed list change nothing.
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url: "/media/generated/b-1.webp" })
    fire(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
    expect(media()).toEqual([undefined])

    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
    fire(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
    expect(media()).toEqual([url])
    expect(emitted(EVENTS.MEDIA.LIST)).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("sends a sound file without a category and attaches it to the question it was chosen for", async () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    await chooseFile("vogel.mp3", "audio/mpeg")
    expect(isOpen()).toBe(false)

    const [upload] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string }[]
    expect(upload).toEqual({ filename: expect.stringMatching(/-vogel\.mp3$/), dataUrl: "data:audio/mpeg;base64,AA==" })

    perform(() => editor.setCurrentIndex(1))
    const url = `/media/audio/${upload.filename.slice(0, -4)}-9ce1f56a.mp3`
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
    expect(editor.questions.map((q) => q.media)).toEqual([{ type: "audio", url }, undefined])
  })

  it("does not attach a sound to a question that has become a place in a picture", async () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    await chooseFile("vogel.mp3", "audio/mpeg")
    const [upload] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string }[]
    perform(() => editor.updateQuestion(0, { type: "drop-pin" }))

    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url: `/media/audio/${upload.filename.slice(0, -4)}-9ce1f56a.mp3` })
    expect(editor.currentQuestion.media).toBeUndefined()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.invalidDataUrl")

    // A picture still arrives there.
    await chooseImage()
    const [, picture] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string }[]
    const url = `/media/questions/${picture.filename.slice(0, -4)}-9ce1f56a.webp`
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
    expect(editor.currentQuestion.media).toEqual({ type: "image", url })
  })

  it("refuses a picture of too many pixels that the browser cannot make smaller", async () => {
    vi.stubGlobal("Image", class {
      onload = () => {}
      naturalWidth = 3000
      naturalHeight = 2000
      set src(_url: string) { queueMicrotask(() => this.onload()) }
    })
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    // The canvas of the test page cannot draw.
    await chooseImage()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("quizz:media.unreadable")
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toEqual([])
  })

  it("finds a stored sound in the list of an older server", async () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    // iOS and Firefox have names of their own for WAV.
    await chooseFile("vogel.wav", "audio/vnd.wave")
    const [upload] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string; dataUrl: string }[]
    expect(upload.dataUrl).toBe("data:audio/wav;base64,AA==")

    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    const filename = `${upload.filename.slice(0, -4)}-9ce1f56a.wav`
    const url = `/media/audio/${filename}`
    fire(EVENTS.MEDIA.DATA, [{ filename, url, category: "audio", type: "audio" }])
    expect(editor.currentQuestion.media).toEqual({ type: "audio", url })
  })

  it.each([
    ["a sound over 8 MB", "a.mp3", "audio/mpeg", 8_000_001, "manager:media.tooLarge"],
    ["a picture over 8 MB that cannot be shrunk", "a.png", "image/png", 8_000_001, "quizz:media.unreadable"],
    ["another format", "a.pdf", "application/pdf", 10, "quizz:media.wrongType"],
  ])("refuses %s and lets the next file through", async (_name, name, type, size, message) => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    await chooseFile(name, type, size)
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(message)
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toEqual([])

    await chooseImage()
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toHaveLength(1)
  })

  it("takes no sound for the place in a picture", async () => {
    mountEditor(<QuestionEditorMedia />, [choice("A", [], { type: "drop-pin" })])
    openDialog()
    expect(find((p) => p.type === "file").accept).toBe("image/png,image/jpeg,image/webp")
    await chooseFile("vogel.mp3", "audio/mpeg")
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.invalidDataUrl")
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toEqual([])
  })

  it("sends nothing when the connection drops while the photo is made smaller", async () => {
    const image = { onload: () => {}, naturalWidth: 100, naturalHeight: 50 }
    vi.stubGlobal("Image", function Image() { return image })
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    await chooseImage()

    connection.isConnected = false
    perform(() => editor.setSubject("x"))
    await act(async () => image.onload())

    expect(emitted(EVENTS.MEDIA.UPLOAD)).toEqual([])
  })

  it("releases a manager upload when its asset does not arrive", async () => {
    vi.useFakeTimers()
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    await chooseImage()
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    fire(EVENTS.MEDIA.DATA, [])

    perform(() => vi.runOnlyPendingTimers())

    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
    await chooseImage()
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toHaveLength(2)
  })

  it("keeps the public submission upload path", async () => {
    render(
      <QuizzEditorProvider isManager={false}>
        <QuestionEditorMedia />
      </QuizzEditorProvider>,
    )
    await chooseImage()

    expect(emitted(MANAGER.SUBMIT_UPLOAD_IMAGE)).toEqual([
      { filename: "a.png", dataUrl: "data:image/png;base64,AA==" },
    ])
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toEqual([])
  })

  it("can be requested again after the connection dropped", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    typePrompt("Igel")
    click(button(GENERATE))

    connection.isConnected = false
    perform(() => editor.setSubject("x"))
    connection.isConnected = true
    perform(() => editor.setSubject("y"))
    click(button(GENERATE))

    expect(emitted(MANAGER.GENERATE_IMAGE)).toHaveLength(2)
  })

  it("does not overwrite manually added media when a late AI image or upload arrives", async () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    typePrompt("Igel")
    click(button(GENERATE))

    // User manually sets an image URL before the AI image arrives.
    typeUrl("https://example.org/manual.png")
    click(button("quizz:question.media.image"))
    expect(editor.currentQuestion.media).toEqual({
      type: "image",
      url: "https://example.org/manual.png",
    })

    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

    expect(editor.currentQuestion.media).toEqual({
      type: "image",
      url: "https://example.org/manual.png",
    })
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:question.media.targetChanged",
    )

    // Subsequent upload that gets replaced manually before completion is also rejected.
    toast.error.mockClear()
    await chooseImage()
    const uploads = emitted(EVENTS.MEDIA.UPLOAD)
    const { filename } = uploads[0] as { filename: string }
    const savedFilename = `${filename.slice(0, -4)}-11112222.webp`
    const url = `/media/questions/${savedFilename}`

    click(button(REMOVE))
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    fire(EVENTS.MEDIA.DATA, [
      { filename: savedFilename, url, category: "questions", type: "image" },
    ])

    expect(editor.currentQuestion.media).toBeUndefined()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:question.media.targetChanged",
    )
  })
})

it.each([
  [GENERATE, GENERATE],
  ["quizz:question.media.enhanceButton", "quizz:question.media.enhancing"],
])("shows a running AI request (%s) again after a look at another slide", (start, running) => {
  mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
  typePrompt("Igel")
  click(button(start))

  perform(() => editor.setCurrentIndex(1))
  expect(isOpen()).toBe(false)
  perform(() => editor.setCurrentIndex(0))
  openDialog()

  expect(button(running).disabled).toBe(true)
})

it("only shows an improvement for the input it was requested for", () => {
  mountEditor(<QuestionEditorMedia />, [choice("A")])
  const enhance = () => click(button("quizz:question.media.enhanceButton"))
  const preview = () => findAll((p) => p.children === "quizz:question.media.enhancedLabel")

  typePrompt("Igel")
  enhance()
  fire(MANAGER.PROMPT_ENHANCED, { prompt: "Ein Igel im Wald" })
  expect(preview()).toHaveLength(1)
  typePrompt("Fuchs")
  expect(preview()).toHaveLength(0)

  enhance()
  typePrompt("Dachs")
  typePrompt("Fuchs")
  fire(MANAGER.PROMPT_ENHANCED, { prompt: "Ein Fuchs im Wald" })
  expect(preview()).toHaveLength(0)
})

it("offers AI pictures only with a provider, and never on the public page", () => {
  const picture = { media: { type: "image" as const, url: "/media/a.webp" } }
  const CHANGE = "quizz:question.media.editButton"
  mountEditor(<QuestionEditorMedia />, [choice("A", ["a", "b"], picture)])
  openDialog()
  expect(hasText(AI)).toBe(true)
  expect(hasText(CHANGE)).toBe(true)

  perform(() => setImageAi(false))
  expect(hasText(AI)).toBe(false)
  expect(hasText(CHANGE)).toBe(false)

  setImageAi(true)
  render(
    <QuizzEditorProvider key="public" isManager={false} initialData={{ id: "q", subject: "", questions: [choice("A", ["a", "b"], picture)] }}>
      <QuestionEditorMedia />
    </QuizzEditorProvider>,
  )
  openDialog()
  for (const text of [AI, CHANGE, "quizz:media.library"]) expect(hasText(text), text).toBe(false)
  click(button(LINK))
  expect(hasText("quizz:question.media.video")).toBe(true)
  expect(hasText("quizz:question.media.audio")).toBe(false)
})

it.each(["image", "video", "audio"] as const)("offers to replace and to remove an attached %s", (type) => {
  mountEditor(<QuestionEditorMedia />, [choice("A", ["a", "b"], { media: { type, url: "/media/a" } })])
  expect(hasText("quizz:media.add")).toBe(false)
  click(button("quizz:media.replace"))
  expect(isOpen()).toBe(true)
  click(button("common:cancel"))
  click(button(REMOVE))
  expect(editor.currentQuestion.media).toBeUndefined()
  expect(hasText("quizz:media.add")).toBe(true)
})

it("gives the picture an alternative text", () => {
  mountEditor(<QuestionEditorMedia />, [choice("A", ["a", "b"], { media: { type: "image", url: "/media/a.webp" } })])
  expect(find((p) => p.src === "/media/a.webp").alt).toBe("quizz:question.media.alt")
})

describe("a link without a type", () => {
  const PENDING = "errors:quizz.mediaTypePending"
  const url = "https://example.org/a.png"
  const draft = { mediaUrlDraft: url } as Partial<Question>

  const FIELD = "quizz:question.mediaUrlPlaceholder"

  it("from a restored draft says what is missing and opens at the link", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A", ["a", "b"], draft)])
    expect(hasText(PENDING)).toBe(true)

    // Looking at it, or typing and leaving, changes nothing.
    const before = editor.questions
    openDialog()
    click(button("common:cancel"))
    expect(editor.questions).toBe(before)
    typeUrl("https://example.org/b.png")
    click(button("common:cancel"))
    expect(editor.questions).toBe(before)

    openDialog()
    expect(input(FIELD).value).toBe(url)
    click(button("quizz:question.media.image"))

    expect(isOpen()).toBe(false)
    expect(editor.currentQuestion).toMatchObject({ media: { type: "image", url }, mediaUrlDraft: undefined })
    expect(hasText(PENDING)).toBe(false)
  })

  it("from a restored draft can be removed", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A", ["a", "b"], draft)])
    click(button(REMOVE))
    expect(editor.currentQuestion.mediaUrlDraft).toBeUndefined()
    expect(hasText(PENDING)).toBe(false)
    expect(findAll((p) => p.children === REMOVE)).toEqual([])
  })

  it("stays in the dialog until a type is chosen, and is gone after cancelling", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    const before = editor.questions
    typeUrl(url)
    expect(editor.questions).toBe(before)
    click(button("common:cancel"))

    expect(isOpen()).toBe(false)
    expect(editor.isDirty).toBe(false)
    expect(hasText(PENDING)).toBe(false)
    openSource(LINK)
    expect(input(FIELD).value).toBe("")
  })
})

describe("media URL", () => {
  it("attaches nothing without an address, and an old address once its type is chosen", () => {
    mountEditor(<QuestionEditorMedia />, [
      choice("A"),
      choice("B", ["a", "b"], { media: { url: "/media/sample.webp" } }),
    ])
    typeUrl(" ")
    click(button("quizz:question.media.image"))
    expect(editor.currentQuestion.media).toBeUndefined()

    perform(() => editor.setCurrentIndex(1))
    openDialog()
    click(button("quizz:question.media.image"))
    expect(editor.currentQuestion.media).toEqual({ type: "image", url: "/media/sample.webp" })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each(["image", "video", "audio"] as const)("shows no URL field for an attached %s", (type) => {
    const media = { type, url: "https://example.org/media" }
    mountEditor(<QuestionEditorMedia />, [choice("A", ["a", "b"], { media })])

    expect(findAll((props) => props["data-testid"] === "media-url-input")).toEqual([])
    expect(editor.currentQuestion.media).toEqual(media)
  })

  it("is not part of the question before a type is chosen", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])

    typeUrl("https://example.org/a.mp3")
    expect(editor.currentQuestion.media).toBeUndefined()
    expect(editor.isDirty).toBe(false)

    click(button("quizz:question.media.audio"))
    expect(editor.currentQuestion.media).toEqual({
      type: "audio",
      url: "https://example.org/a.mp3",
    })
  })

  it("keeps a legacy medium while its URL field is being cleared", () => {
    mountEditor(<QuestionEditorMedia />, [
      choice("A", ["a", "b"], { media: { url: "https://example.org/a" } }),
    ])
    openDialog()
    expect(input("quizz:question.mediaUrlPlaceholder").value).toBe(
      "https://example.org/a",
    )

    typeUrl("")

    expect(editor.currentQuestion.media).toEqual({ url: "https://example.org/a" })
    expect(input("quizz:question.mediaUrlPlaceholder").value).toBe("")

    click(button(REMOVE))
    expect(editor.currentQuestion.media).toBeUndefined()
    expect(editor.currentQuestion.mediaUrlDraft).toBeUndefined()
  })

  it("does not carry the draft over to another question", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    typeUrl("https://example.org/a.png")

    perform(() => editor.setCurrentIndex(1))
    openSource(LINK)

    expect(input("quizz:question.mediaUrlPlaceholder").value).toBe("")
    expect(
      findAll((p) => p.children === "quizz:question.media.chooseTypeHint"),
    ).toEqual([])
  })
})

it.each([
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "https://youtu.be/dQw4w9WgXcQ",
  "https://m.youtube.com/shorts/dQw4w9WgXcQ",
])("refuses the YouTube page %s and says why", (url) => {
  const REASON = "quizz:question.media.youtubeUnsupported"
  mountEditor(<QuestionEditorMedia />, [choice("A")])

  typeUrl(url)
  // The reason is there before any button is pressed, without an alarm.
  expect(find((p) => p.children === REASON).role).toBe("status")
  click(button("quizz:question.media.video"))

  expect(editor.currentQuestion.media).toBeUndefined()
  expect(find((p) => p.children === REASON).role).toBe("alert")
  expect(focused).toHaveLength(1)
})

it("only offers an image for the place in a picture", () => {
  mountEditor(<QuestionEditorMedia />, [choice("A", [], { type: "drop-pin" })])
  typeUrl("https://example.org/a.png")

  for (const type of ["video", "audio"]) expect(hasText(`quizz:question.media.${type}`)).toBe(false)
  click(button("quizz:question.media.image"))

  expect(editor.currentQuestion.media).toEqual({ type: "image", url: "https://example.org/a.png" })
  // The zones are drawn on the picture itself.
  expect(findAll((p) => p.src === "https://example.org/a.png")).toEqual([])
})

describe("broken media and rejected URL", () => {
  const image = (url: string) => ({ media: { type: "image" as const, url } })
  const alerts = () => findAll((p) => p.role === "alert")
  const shows = (url: string) => findAll((p) => p.src === url).length > 0

  it("replaces a medium that fails to load with a message until the URL changes", () => {
    mountEditor(<QuestionEditorMedia />, [
      choice("A", ["a", "b"], image("/media/gone.webp")),
    ])
    expect(alerts()).toEqual([])

    perform(() => find((p) => !!p.onErrorCapture).onErrorCapture())

    expect(alerts()).toHaveLength(1)
    expect(shows("/media/gone.webp")).toBe(false)
    // The way out stays.
    expect(button(REMOVE)).toBeDefined()

    perform(() => editor.updateQuestion(0, image("/media/ok.webp")))

    expect(alerts()).toEqual([])
    expect(shows("/media/ok.webp")).toBe(true)
  })

  it("marks the URL field instead of asking to carry on", () => {
    const URL_FIELD = "quizz:question.mediaUrlPlaceholder"
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    typeUrl("abc")

    click(button("quizz:question.media.image"))

    const field = input(URL_FIELD)
    expect(field["aria-invalid"]).toBe(true)
    expect(find((p) => p.id === field["aria-describedby"]).children).toBe(
      "errors:quizz.invalidMediaUrl",
    )
    expect(
      findAll((p) => p.children === "quizz:question.media.chooseTypeHint"),
    ).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
    expect(focused).toHaveLength(1)

    typeUrl("abcd")

    expect(input(URL_FIELD)["aria-invalid"]).toBeFalsy()
    expect(alerts()).toEqual([])
  })
})
