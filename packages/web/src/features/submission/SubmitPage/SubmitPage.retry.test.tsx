import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import {
  FakeFileReader, mount, reply, resetHarness, sent, setConnected, toast,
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
vi.mock("@razzoozle/web/features/submission/QuestionMarksField", () => ({ default: () => null }))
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
vi.mock("./RevealSection", () => ({
  default: ({ index, children }: { index: number; children: ReactNode }) =>
    [0, 2, 3, 4].includes(index) ? children : null,
}))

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
  const type = (tag: string, value: string) => act(async () =>
    props(field(tag)!).onChange({ target: { value } }),
  )

  await type("INPUT", "Anna")
  const input = (placeholder: string) => [...elements(root)].find((node) =>
    node.tagName === "INPUT" && props(node).placeholder === placeholder,
  )
  const chooseFile = async (file: File) => {
    await act(async () => button("quizz:media.add").onClick())
    const picker = [...elements(root)].find((node) => node.tagName === "INPUT" && props(node).type === "file")!
    await act(async () => props(picker).onChange({ target: { files: [file], value: file.name } }))
  }
  return { button, submit, sentBodies, expire, field, chooseFile, input, type, unconfirmed }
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
  const heading = field("H2")!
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

it("does not queue an offline submission for automatic delivery on reconnect", async () => {
  const { submit, sentBodies, unconfirmed } = await openForm()
  await setConnected(false)
  await act(async () => submit().onClick())
  expect(unconfirmed()).toBe(true)
  expect(submit().disabled).toBe(false)
  await setConnected(true)
  expect(sentBodies()).toHaveLength(0)
  await act(async () => submit().onClick())
  expect(sentBodies()).toHaveLength(1)
})

it("retries with the same id and ignores old replies after a change", async () => {
  const { submit, sentBodies, expire, type, unconfirmed } = await openForm()
  await act(async () => submit().onClick())
  await expire()
  await act(async () => submit().onClick())
  const [first, retry] = sentBodies()
  expect(retry).toEqual(first)
  await expire()
  await type("INPUT", "Anna B.")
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

it.each(["timeout", "success"])("sends an image uploaded during submission under a new id after %s", async (result) => {
  const { submit, sentBodies, expire, field, chooseFile } = await openForm()
  vi.stubGlobal("FileReader", FakeFileReader)
  const file = new File(["AA=="], "quiz.png", { type: "image/png" })
  await chooseFile(file)
  expect(sent(EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE)).toHaveLength(1)

  await act(async () => submit().onClick())
  const [first] = sentBodies()
  expect(first).not.toHaveProperty("question.media")
  expect(submit().disabled).toBe(true)

  const url = "/media/quiz.webp"
  await act(async () => {
    await reply(EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS, { url })
    if (result === "success") await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  })
  if (result === "timeout") await expire()

  expect(field("TEXTAREA")).toBeDefined()
  expect(submit().disabled).toBe(false)
  await act(async () => submit().onClick())
  const second = sentBodies()[1]
  expect(second).toMatchObject({ question: { media: { type: "image", url } } })
  expect(second.id).not.toBe(first.id)
})

it("keeps the URL being edited in the media field when a submission is confirmed", async () => {
  const { button, submit, sentBodies, expire, input } = await openForm()
  await act(async () => submit().onClick())
  const [first] = sentBodies()
  await expire()

  const url = "https://example.com/quiz.png"
  const urlInput = () => input("quizz:question.mediaUrlPlaceholder")
  await act(async () => button("quizz:media.add").onClick())
  await act(async () => button("quizz:media.link").onClick())
  await act(async () => props(urlInput()!).onChange({ target: { value: url } }))
  await reply(EVENTS.MANAGER.SUBMIT_SUCCESS, { id: first.id })
  expect(urlInput()).toBeDefined()
  expect(props(urlInput()!).value).toBe(url)
  expect(toast.success).not.toHaveBeenCalled()

  await act(async () => button("quizz:question.media.image").onClick())
  await act(async () => submit().onClick())
  expect(sentBodies()[1]).toMatchObject({ question: { media: { type: "image", url } } })
  expect(sentBodies()[1].id).not.toBe(first.id)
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
