import { EVENTS } from "@razzoozle/common/constants"
import type { ReactNode } from "react"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import ConfigSchueler from "./ConfigSchueler"
import { io, mount, reply, resetHarness } from "../testHarness"

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...actual,
    createDomDocument: () => {
      const document = actual.createDomDocument()
      const createElement = document.createElement
      return Object.assign(document, {
        createElementNS: (_namespace: string, tag: string) => createElement(tag),
      })
    },
  }
})

const ui = vi.hoisted(() => ({
  onRemoveFromClass: undefined as
    | undefined
    | ((data: { studentId: number; classId: number; displayName: string; className: string }) => void),
  removeConfirmLabel: undefined as string | undefined,
  removeOpen: false,
}))

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return { ...actual, createPortal: (children: ReactNode) => children }
})
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const { socketContext, io: harnessIo } = await import("../testHarness")
  Object.assign(harnessIo, { off: vi.fn() })
  return socketContext
})
vi.mock("@razzoozle/web/features/manager/contexts/action-footer-host-context", () => ({
  useActionFooterHostOptional: () => ({
    target: {},
    register: vi.fn(() => () => undefined),
    registrationCount: 1,
    setTarget: vi.fn(),
    variant: "compact",
  }),
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: { open?: boolean; title?: string; confirmLabel?: string }) => {
    if (props.title === "manager:schueler.removeFromClassTitle") {
      ui.removeOpen = Boolean(props.open)
      if (props.open) ui.removeConfirmLabel = props.confirmLabel
    }
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/BulkActionToolbar", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/SelectAllControl", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/FilterPill", () => ({ default: () => null }))
vi.mock("./CreateStudentDialog", () => ({ default: () => null }))
vi.mock("./CreateStudentsDialog", () => ({ default: () => null }))
vi.mock("./PinDialog", () => ({ default: () => null }))
vi.mock("./PrintCredentialsTrigger", () => ({ default: () => null }))
vi.mock("./StudentList", () => ({
  default: (props: { onRemoveFromClass: typeof ui.onRemoveFromClass }) => {
    ui.onRemoveFromClass = props.onRemoveFromClass
    return null
  },
}))

afterEach(() => {
  ui.onRemoveFromClass = undefined
  ui.removeConfirmLabel = undefined
  ui.removeOpen = false
  Object.assign(io, { off: vi.fn() })
  return resetHarness()
})

it("labels the remove-from-class confirmation button Entfernen instead of Löschen", async () => {
  await mount(<ConfigSchueler />)
  await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
    students: [{ id: 1, displayName: "Mia", classes: [{ id: 2, name: "7a" }] }],
  })
  await act(async () => {
    ui.onRemoveFromClass?.({
      studentId: 1,
      classId: 2,
      displayName: "Mia",
      className: "7a",
    })
  })

  expect(ui.removeOpen).toBe(true)
  expect(ui.removeConfirmLabel).toBe("manager:classes.removeStudent")
})
