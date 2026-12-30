import { EVENTS } from "@razzoozle/common/constants"
import { assignmentCreateRequestValidator } from "@razzoozle/common/validators/assignment"
import examples from "../../../../../../../common/src/contracts/assignment-examples.json"
import type { DialogPanelProps } from "@razzoozle/web/components/manager/DialogPanel"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ComponentProps } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { mount, reply, resetHarness, sent } from "../testHarness"
import AssignmentCreateDialog from "./AssignmentCreateDialog"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ children, footer }: DialogPanelProps) => <>{children}{footer}</>,
}))
vi.mock("./AssignmentShareDialog", () => ({
  default: ({ assignment }: ComponentProps<typeof import("./AssignmentShareDialog").default>) => <p>{assignment.id}</p>,
}))
vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...actual,
    createDomDocument: () => {
      const document = actual.createDomDocument()
      const createElement = document.createElement
      document.createElement = (tag) => {
        const element = createElement(tag)
        return tag === "select" ? Object.assign(element, { options: element.children }) : element
      }
      return document
    },
  }
})

const getElement = (node: DomElement, tag: string): DomElement | undefined => {
  if (node.tagName === tag) return node
  for (const child of node.children) {
    const match = getElement(child as DomElement, tag)
    if (match) return match
  }
}
const propsOf = (node: DomElement | undefined) => {
  if (!node) throw new Error("Missing form control")
  return Reflect.get(node, Object.keys(node).find((key) => key.startsWith("__reactProps$"))!)
}
const readBody = (options?: RequestInit) => {
  if (typeof options?.body !== "string") throw new Error("Expected a JSON request body")
  return assignmentCreateRequestValidator.parse(JSON.parse(options.body))
}

afterEach(resetHarness)

it("reads formulas in unscored questions as plain text", async () => {
  const quiz = { id: "quiz", subject: "Quiz" }
  const container = await mount(<AssignmentCreateDialog quiz={quiz} classes={[]} onClose={vi.fn()} />)
  await reply(EVENTS.QUIZZ.DATA, { ...quiz, questions: [
    { type: "micro-lesson", question: "Berechne \\(\\frac{3}{4}\\)" },
  ] })
  const item = getElement(container, "LI") as (DomElement & { textContent?: string }) | undefined
  expect(item?.textContent).toBe("Berechne 3/4")
})

it("posts the contract defaults and retries an uncertain request with the identical body", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2027, 0, 11, 12))
  const summary = examples.create.success[0].body
  const fetchMock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("Offline"))
    .mockImplementationOnce(async (_url, options) => {
      const { id } = readBody(options)
      return Response.json({ ...summary, id })
    })
  vi.stubGlobal("fetch", fetchMock)
  const classroom = { id: summary.classId, name: summary.className }
  const quiz = { id: summary.quizzId, subject: summary.quizSubject }
  const container = await mount(<AssignmentCreateDialog quiz={quiz} classes={[classroom]} onClose={vi.fn()} />)
  expect(sent(EVENTS.QUIZZ.GET)).toEqual([quiz.id])
  await reply(EVENTS.QUIZZ.DATA, { ...quiz, questions: [{ type: "choice", question: "½ + ¼?" }] })
  await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [{ active: true, displayName: "Mia Keller", classes: [classroom] }] })
  await act(async () => propsOf(getElement(container, "SELECT")).onChange({ target: { value: String(classroom.id) } }))
  const submit = () => act(async () => propsOf(getElement(container, "FORM")).onSubmit({ preventDefault() {} }))
  await submit()
  const [path, options] = fetchMock.mock.calls[0]
  const body = readBody(options)
  expect(path).toBe("/api/assignment")
  expect(options?.method).toBe("POST")
  expect(body).toEqual({
    ...examples.create.request.body,
    id: expect.stringMatching(/^[0-9a-f]{32}$/),
    deadline: new Date(2027, 0, 18, 18).getTime(),
    maxAttempts: 1,
  })

  vi.setSystemTime(new Date(2027, 0, 19, 12))
  await submit()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(fetchMock.mock.calls[1][1]?.body).toBe(options?.body)
  expect(getElement(container, "FORM")).toBeUndefined()
})
