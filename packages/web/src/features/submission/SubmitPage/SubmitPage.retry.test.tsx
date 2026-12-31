import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import {
  acknowledge, FakeFileReader, io, mount, reconnect, reply, resetHarness, sent, setConnected, toast,
} from "@razzoozle/web/features/manager/components/configurations/testHarness"
import { act, type ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"

import SubmitPage from "./SubmitPage"

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...actual,
    createDomDocument: () => {
      const doc = actual.createDomDocument()
      const create = doc.createElement
      doc.createElement = (tag) => {
        const node = create(tag)
        return Object.assign(node, {
          focus() { doc.activeElement = node },
          insertBefore(child: DomElement, before: DomElement) {
            node.appendChild(child)
            node.children.pop()
            node.children.splice(node.children.indexOf(before), 0, child)
            return child
          },
        })
      }
      return Object.assign(doc, { createElementNS: (_ns: string, tag: string) => doc.createElement(tag) })
    },
  }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext,
)
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).i18n,
)
vi.mock("react-hot-toast", async () => ({
  default: (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).toast,
}))
vi.mock("motion/react", () => ({
  motion: {
    section: ({ children }: { children: ReactNode }) => children,
    div: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => true,
}))
vi.mock("@razzoozle/web/features/theme/store", () => ({ useThemeStore: () => ({ theme: {} }) }))
vi.mock("@razzoozle/web/components/LanguageSwitcher", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
}))
vi.mock("@razzoozle/web/components/Loader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/quizz/contexts/quizz-editor-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/features/quizz/contexts/quizz-editor-context")>()
  return {
    ...actual,
    QuizzEditorProvider: ({ children }: { children: ReactNode }) => (
      <actual.QuizzEditorProvider isManager={false} initialData={{
        id: "draft", subject: "Math", questions: [{
          question: "Build a sentence", type: "sentence-builder", chunks: ["The", "cat", "sleeps."],
          answers: [], solutions: [], cooldown: 5, time: 20,
        }],
      }}>
        {children}
      </actual.QuizzEditorProvider>
    ),
  }
})

function* elements(root: DomElement): Generator<DomElement> {
  yield root
  for (const child of root.children as DomElement[]) {
    if (child.nodeType === 1) yield* elements(child)
  }
}

function props(element: DomElement) {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))!
  return Reflect.get(element, key)
}

afterEach(resetHarness)

async function openForm(token?: string) {
  vi.useFakeTimers()
  const root = await mount(<SubmitPage token={token} />)
  Object.assign(window, { setTimeout, clearTimeout })
  const buttonWith = (node: DomElement, label: string) =>
    node.tagName === "BUTTON" && [...elements(node)].some((child) => [props(child).children].flat().includes(label))
  const button = (label: string) => props([...elements(root)].find((node) => buttonWith(node, label))!)
  const submit = () => props([...elements(root)].find((node) =>
    buttonWith(node, "submit:form.submitButton") || buttonWith(node, "submit:form.submitting") ||
    buttonWith(node, "submit:form.retryButton"),
  )!)
  const unconfirmed = () => [...elements(root)].some((node) =>
    props(node)?.role === "alert" && props(node).children === "submit:form.unconfirmed",
  )
  const sentBodies = () => sent(EVENTS.MANAGER.SUBMIT_QUESTION) as { id: string }[]
  const expire = () => act(async () => { vi.advanceTimersByTime(10_000) })
  const field = (tag: string) => [...elements(root)].find((node) => node.tagName === tag)
  const type = (value: string) => act(async () =>
    props([...elements(root)].find(node => props(node)?.id === "submit-submitted-by")!).onChange({ target: { value } }),
  )

  await type("Anna")
  const input = (placeholder: string) => [...elements(root)].find((node) =>
    node.tagName === "INPUT" && props(node).placeholder === placeholder,
  )
  const chooseFile = async (file: File) => {
    const picker = [...elements(root)].find((node) => node.tagName === "INPUT" && props(node).type === "file")!
    await act(async () => props(picker).onChange({ target: { files: [file], value: file.name } }))
  }
  return { root, button, submit, sentBodies, expire, field, chooseFile, input, type, unconfirmed }
}

it("locks the real sentence field and custom controls until the matching reply", async () => {
  const { submit, sentBodies, field, input, unconfirmed } = await openForm()
  const sentence = input("quizz:sentenceBuilder.sentencePlaceholder")!
  expect(props(sentence).value).toBe("The cat sleeps.")
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  expect(first.id).toBeTruthy()
  expect(submit().disabled).toBe(true)
  expect(submit()["aria-busy"]).toBe(true)
  const lock = field("FIELDSET")!
  expect(lock).toBeDefined()
  expect([...elements(lock)]).toContain(sentence)
  expect(props(lock)).toMatchObject({ disabled: true, inert: true })
  for (const handler of [props(lock).onPointerDownCapture, props(lock).onKeyDownCapture]) {
    const event = { stopPropagation: vi.fn(), preventDefault: vi.fn() }
    handler(event)
    expect(event.stopPropagation).toHaveBeenCalledOnce()
  }

  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: "other" })
  await act(async () => { vi.advanceTimersByTime(9_999) })
  expect(submit().disabled).toBe(true)
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  expect(field("INPUT")).toBeUndefined()
  const heading = [...elements(lock)].find(node => node.tagName === "H2" && props(node).tabIndex === -1)!
  expect(props(heading)).toMatchObject({ tabIndex: -1, children: "submit:success.title" })
  expect(document.activeElement).toBe(heading)
  await act(async () => { vi.advanceTimersByTime(1) })
  expect(unconfirmed()).toBe(false)
})

it.each(["timeout", "disconnect"])("unlocks after %s and ignores a late success while typing a sentence", async (reason) => {
  const { submit, sentBodies, expire, field, input, unconfirmed } = await openForm()
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  if (reason === "timeout") await expire()
  else await setConnected(false)
  expect(submit().disabled).toBe(false)
  expect(unconfirmed()).toBe(true)
  expect(props(field("FIELDSET")!)).toMatchObject({ disabled: false, inert: false })
  const sentence = () => input("quizz:sentenceBuilder.sentencePlaceholder")!
  expect(props(sentence()).value).toBe("The cat sleeps.")
  await act(async () => props(sentence()).onChange({ target: { value: "The dog barks." } }))
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  expect(props(sentence()).value).toBe("The dog barks.")
  expect(toast.success).not.toHaveBeenCalled()
})

it("sends the token of the teacher's link and none without a link", async () => {
  const linked = await openForm("teacher-token")
  await act(async () => linked.submit().onClick())
  expect(linked.sentBodies()).toEqual([expect.objectContaining({ token: "teacher-token" })])
  await resetHarness()

  const plain = await openForm()
  await act(async () => plain.submit().onClick())
  expect(plain.sentBodies()).toHaveLength(1)
  expect(plain.sentBodies()[0]).not.toHaveProperty("token")
})

it("offline_send_goes_out_once", async () => {
  const { submit, sentBodies, expire } = await openForm()
  await act(async () => submit().onClick())
  await expire()
  const [original] = sentBodies()
  await setConnected(false)
  await act(async () => submit().onClick())
  expect(sentBodies()).toHaveLength(1)
  await setConnected(true)
  expect(sentBodies()).toEqual([original, original])
  await setConnected(false)
  await setConnected(true)
  expect(sentBodies()).toHaveLength(2)
})

it("back_to_question_cancels_automatic_delivery", async () => {
  const { submit, sentBodies, button } = await openForm()
  await setConnected(false)
  await act(async () => submit().onClick())
  await act(async () => button("submit:form.cancelOffline").onClick())
  await setConnected(true)
  expect(sentBodies()).toHaveLength(0)
})

it("invalid_link_stays_visible_without_losing_the_question", async () => {
  const { submit, sentBodies, input, root } = await openForm("invalid")
  expect(sent(EVENTS.MANAGER.CHECK_SUBMIT_LINK)).toEqual([{ token: "invalid" }])
  await acknowledge(EVENTS.MANAGER.CHECK_SUBMIT_LINK, { ok: false })
  const sentence = () => input("quizz:sentenceBuilder.sentencePlaceholder")!
  await act(async () => props(sentence()).onChange({ target: { value: "The dog barks." } }))
  expect(props(sentence()).value).toBe("The dog barks.")
  expect([...elements(root)].some(node => props(node)?.children === "errors:submission.unknownLink")).toBe(true)
  expect(submit().disabled).toBe(true)
  expect(sentBodies()).toHaveLength(0)
})

it("retries with the same id and ignores old replies after a change", async () => {
  const { submit, sentBodies, expire, type, unconfirmed } = await openForm()
  await act(async () => submit().onClick())
  await expire()
  await act(async () => submit().onClick())
  const [first, retry] = sentBodies()
  expect(retry).toEqual(first)
  await expire()
  await type("Anna B.")
  await act(async () => submit().onClick())
  const fresh = sentBodies()[2]
  expect(fresh.id).not.toBe(first.id)
  expect(fresh).toMatchObject({ submittedBy: "Anna B." })
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  await reply(EVENTS.MANAGER.SUBMISSION_ERROR, "errors:submission.invalid", first.id)
  expect(submit().disabled).toBe(true)
  await reply(EVENTS.MANAGER.SUBMISSION_ERROR, "errors:submission.saveFailed", fresh.id)
  expect(submit().disabled).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:submission.saveFailed")
  await expire()
  expect(unconfirmed()).toBe(false)
})

it("reuses the same id when an unchanged retry was rate limited", async () => {
  const { submit, sentBodies, expire, unconfirmed } = await openForm()
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  await expire()
  await act(async () => submit().onClick())
  expect(sentBodies()[1]).toEqual(first)

  await reply(EVENTS.MANAGER.SUBMISSION_ERROR, "errors:submission.rateLimited", first.id)
  expect(submit().disabled).toBe(false)
  expect(unconfirmed()).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:submission.rateLimited")
  await act(async () => submit().onClick())
  expect(sentBodies()[2]).toEqual(first)
})

it("blocks submission during an upload and sends the question once with the image", async () => {
  const { submit, sentBodies, chooseFile } = await openForm()
  vi.stubGlobal("FileReader", FakeFileReader)
  const file = new File(["AA=="], "quiz.png", { type: "image/png" })
  await chooseFile(file)
  expect(sent(EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE)).toHaveLength(1)

  expect(submit().disabled).toBe(true)
  await act(async () => submit().onClick())
  expect(sentBodies()).toHaveLength(0)

  const url = "/media/quiz.webp"
  await reply(EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS, { url })
  expect(submit().disabled).toBe(false)
  await act(async () => submit().onClick())
  expect(sentBodies()).toMatchObject([{ question: { media: { type: "image", url } } }])
})

it("only offers a device image and keeps the name until the page closes", async () => {
  const { root, submit, sentBodies, button, input } = await openForm()
  expect(input("quizz:question.mediaUrlPlaceholder")).toBeUndefined()
  expect([...elements(root)].some(node => props(node)?.type === "file")).toBe(true)
  await act(async () => submit().onClick())
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: sentBodies()[0].id })
  await act(async () => button("submit:success.again").onClick())
  expect([...elements(root)].some(node => props(node)?.id === "submit-submitted-by" && props(node).value === "Anna")).toBe(true)
})

it("keeps the media upload alive when an earlier submission is confirmed", async () => {
  const { submit, sentBodies, expire, field, chooseFile } = await openForm()
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  await expire()

  vi.stubGlobal("FileReader", FakeFileReader)
  const file = new File(["AA=="], "quiz.png", { type: "image/png" })
  await chooseFile(file)
  expect(sent(EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE)).toHaveLength(1)
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  expect(field("TEXTAREA")).toBeDefined()

  const url = "/media/quiz.webp"
  await reply(EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS, { url })
  await act(async () => submit().onClick())
  expect(sentBodies()[1]).toMatchObject({ question: { media: { type: "image", url } } })
  expect(sentBodies()[1].id).not.toBe(first.id)
})

async function startUpload() {
  const form = await openForm()
  vi.stubGlobal("FileReader", FakeFileReader)
  const choose = () => form.chooseFile(new File(["AA=="], "quiz.png", { type: "image/png" }))
  await choose()
  return { ...form, choose }
}

const uploads = () => sent(EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE)
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })

it("gives up on an unanswered image upload and drops the connection that could still answer it", async () => {
  const { submit, sentBodies, choose } = await startUpload()
  await wait(59_999)
  expect(submit().disabled).toBe(true)
  expect(reconnect).not.toHaveBeenCalled()
  await wait(1)
  expect(submit().disabled).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
  // The reply carries no request id, so only a new socket keeps it away from the next upload.
  expect(reconnect).toHaveBeenCalledOnce()

  await setConnected(true)
  await reply(EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS, { url: "/media/questions/late.webp" })
  await choose()
  expect(uploads()).toHaveLength(2)
  await reply(EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS, { url: "/media/questions/new.webp" })
  await act(async () => submit().onClick())
  expect(sentBodies()).toMatchObject([{ question: { media: { url: "/media/questions/new.webp" } } }])
})

it("can send the question without the image after an unanswered upload", async () => {
  const { submit, sentBodies } = await startUpload()
  await wait(60_000)
  await setConnected(true)
  await act(async () => submit().onClick())
  expect(sentBodies()).toHaveLength(1)
  expect(sentBodies()[0]).not.toHaveProperty("question.media")
})

it("reports a connection lost during an image upload and frees the form", async () => {
  const { submit } = await startUpload()
  await setConnected(false)
  expect(submit().disabled).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
  await wait(60_000)
  expect(toast.error).toHaveBeenCalledOnce()
  expect(reconnect).not.toHaveBeenCalled()
})

it("holds an image chosen while offline until the connection is back", async () => {
  io.connected = false
  await startUpload()
  // socket.io would keep a buffered packet beyond the time limit and send it later.
  expect(uploads()).toHaveLength(0)
  await setConnected(true)
  expect(uploads()).toHaveLength(1)
})

it("never sends an image that waited for the connection past the time limit", async () => {
  io.connected = false
  const { submit } = await startUpload()
  await wait(60_000)
  expect(submit().disabled).toBe(false)
  await setConnected(true)
  expect(uploads()).toHaveLength(0)
})
