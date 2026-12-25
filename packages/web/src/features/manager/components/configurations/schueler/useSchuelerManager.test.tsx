import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  mount,
  mountHook,
  reconnect,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
  unmount,
} from "../testHarness"
import ConfigSchueler from "./ConfigSchueler"
import PinDialog from "./PinDialog"
import { useSchuelerManager } from "./useSchuelerManager"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => {
  const harness = await import("../testHarness")
  const baseOn = harness.io.on
  const unsubs = new Map<string, Map<(...args: unknown[]) => void, () => void>>()
  const socket = Object.assign(harness.io, {
    on(event: string, cb: (...args: unknown[]) => void) {
      const unsub = baseOn(event, cb)
      let byEvent = unsubs.get(event)
      if (!byEvent) {
        byEvent = new Map()
        unsubs.set(event, byEvent)
      }
      byEvent.set(cb, unsub)
      return unsub
    },
    off(event: string, cb: (...args: unknown[]) => void) {
      unsubs.get(event)?.get(cb)?.()
      unsubs.get(event)?.delete(cb)
    },
  })
  return {
    useSocket: () => ({
      ...harness.socketContext.useSocket(),
      socket,
    }),
    useEvent: harness.socketContext.useEvent,
  }
})
vi.mock("lucide-react", () => {
  const Icon = () => null
  return {
    Check: Icon,
    ChevronDown: Icon,
    KeyRound: Icon,
    MoreVertical: Icon,
    Plus: Icon,
    Power: Icon,
    Printer: Icon,
    RefreshCw: Icon,
    Search: Icon,
    Trash2: Icon,
    Users: Icon,
    X: Icon,
  }
})
vi.mock("@razzoozle/web/components/ui", () => ({
  ActionFooterCompact: () => null,
}))
vi.mock(
  "@razzoozle/web/experiences/shared/test-utils/dom-shim",
  async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")
    >()
    const patchElement = (el: DomElement): DomElement => {
      const origAppend = el.appendChild.bind(el)
      Object.assign(el, {
        appendChild(child: unknown) {
          return origAppend(child)
        },
        insertBefore(child: unknown, refChild: unknown) {
          const idx = refChild ? el.children.indexOf(refChild) : -1
          if (idx >= 0) {
            el.children.splice(idx, 0, child)
            return child
          }
          return origAppend(child)
        },
        replaceChildren(...nodes: unknown[]) {
          el.children.length = 0
          for (const node of nodes) origAppend(node)
        },
      })
      return el
    }
    return {
      ...actual,
      createDomDocument: () => {
        const doc = actual.createDomDocument()
        patchElement(doc.body)
        const origCreate = doc.createElement
        doc.createElement = (tag: string) => patchElement(origCreate(tag))
        Object.assign(doc.defaultView, {
          location: { origin: "https://example.test" },
        })
        return doc
      },
    }
  },
)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({
  default: (await import("../testHarness")).toast,
}))
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock("qr-code-styling", () => ({
  default: class {
    append() {}
  },
}))
vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({ open, children }: { open?: boolean; children: ReactNode }) =>
    open ? <>{children}</> : null,
  Portal: ({ children }: { children: ReactNode }) => <>{children}</>,
  Overlay: () => null,
  Content: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Title: ({ children, ...props }: { children: ReactNode }) => (
    <h2 {...props}>{children}</h2>
  ),
  Close: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock("@radix-ui/react-select", () => ({
  Root: ({ children }: { children: ReactNode }) => <>{children}</>,
  Trigger: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  Value: () => null,
  Portal: ({ children }: { children: ReactNode }) => <>{children}</>,
  Content: ({ children }: { children: ReactNode }) => <>{children}</>,
  Viewport: ({ children }: { children: ReactNode }) => <>{children}</>,
  Item: ({ children }: { children: ReactNode }) => <>{children}</>,
  ItemText: ({ children }: { children: ReactNode }) => <>{children}</>,
  ItemIndicator: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

afterEach(resetHarness)

const created = (
  id: number,
  firstName: string,
  lastName: string,
  pin: string,
) => ({
  id,
  displayName: `${firstName} ${lastName}`,
  firstName,
  lastName,
  pin,
  labels: ["Frog", "Monkey", "Chicken", "Penguin"],
  classes: [],
})

const clickTestId = async (node: unknown, testId: string) => {
  const found = findTestId(node, testId)
  if (!found) throw new Error(`missing ${testId}`)
  const key = Object.keys(found).find((name) => name.startsWith("__reactProps"))
  const onClick = key
    ? (Reflect.get(found, key) as { onClick?: () => void }).onClick
    : undefined
  if (!onClick) throw new Error(`no click handler on ${testId}`)
  await act(async () => onClick())
}

const findTestId = (node: unknown, testId: string): Record<string, unknown> | undefined => {
  if (!node || typeof node !== "object") return undefined
  const el = node as Record<string, unknown> & {
    getAttribute?: (name: string) => string | null
    children?: unknown[]
  }
  if (el.getAttribute?.("data-testid") === testId) return el
  for (const child of el.children ?? []) {
    const hit = findTestId(child, testId)
    if (hit) return hit
  }
  return undefined
}

describe("useSchuelerManager PIN dialog & listener hygiene", () => {
  it("ignores delayed STUDENT_PIN_DATA for student A after requesting student B", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 1,
          displayName: "Ada Example",
          firstName: "Ada",
          lastName: "Example",
          classes: [],
        },
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })

    await act(async () => manager().handleShowPin(1))
    await act(async () => manager().handleShowPin(2))

    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    expect(manager().pinView?.studentId).toBe(2)
    expect(manager().pinView?.pin).toBe("🐶🐱🐭🐹")
    expect(manager().pinView?.studentName).toBe("Lin Example")

    // Delayed response for student A must not overwrite student B's dialog.
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 1,
      pin: "🦊🐻🐼🐨",
      labels: ["Fox", "Bear", "Panda", "Koala"],
    })
    expect(manager().pinView?.studentId).toBe(2)
    expect(manager().pinView?.pin).toBe("🐶🐱🐭🐹")
    expect(manager().pinView?.studentName).toBe("Lin Example")
  })

  it("ignores delayed STUDENT_PIN_DATA after closing the dialog or creating a student", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await act(async () => manager().handleShowPin(1))
    await act(async () => manager().clearPinView())

    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 1,
      pin: "🦊🐻🐼🐨",
      labels: ["Fox", "Bear", "Panda", "Koala"],
    })
    expect(manager().pinView).toBeNull()

    await act(async () => manager().handleShowPin(1))
    await act(async () => manager().handleCreateStudent("Mia", "Neu"))
    await reply(EVENTS.CLASS.STUDENT_CREATED, {
      id: 3,
      displayName: "Mia Neu",
      firstName: "Mia",
      lastName: "Neu",
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
      classes: [],
    })
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 1,
      pin: "🦊🐻🐼🐨",
      labels: ["Fox", "Bear", "Panda", "Koala"],
    })
    expect(manager().pinView?.studentId).toBe(3)
    expect(manager().pinView?.studentName).toBe("Mia Neu")
  })

  it("applies an older STUDENT_CREATED only to the list and keeps the requested pin name", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 1,
          displayName: "Ada Example",
          firstName: "Ada",
          lastName: "Example",
          classes: [],
        },
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })

    await act(async () => manager().handleCreateStudent("Mia", "Alt"))
    await act(async () => manager().handleShowPin(2))
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 2,
          displayName: "Renamed",
          firstName: "Renamed",
          lastName: "Person",
          classes: [],
        },
      ],
    })
    await reply(EVENTS.CLASS.STUDENT_CREATED, {
      id: 3,
      displayName: "Mia Alt",
      firstName: "Mia",
      lastName: "Alt",
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
      classes: [],
    })

    expect(manager().allStudents.some((student) => student.id === 3)).toBe(true)
    expect(manager().pinView).toBeNull()

    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    expect(manager().pinView?.studentId).toBe(2)
    expect(manager().pinView?.pin).toBe("🐶🐱🐭🐹")
    expect(manager().pinView?.studentName).toBe("Lin Example")
  })

  it("keeps the created student's name after a later list update replaces them", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })
    await act(async () => manager().handleShowPin(2))
    await act(async () => manager().handleCreateStudent("Mia", "Neu"))
    await reply(EVENTS.CLASS.STUDENT_CREATED, {
      id: 3,
      displayName: "Mia Neu",
      firstName: "Mia",
      lastName: "Neu",
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
      classes: [],
    })
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [] })
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })

    expect(manager().pinView?.studentId).toBe(3)
    expect(manager().pinView?.pin).toBe("🐸🐵🐔🐧")
    expect(manager().pinView?.studentName).toBe("Mia Neu")
  })

  it("shows the regenerated PIN even if the PIN dialog was closed meanwhile", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 4,
          displayName: "Ada Example",
          firstName: "Ada",
          lastName: "Example",
          classes: [],
        },
      ],
    })
    await act(async () => manager().handleShowPin(4))
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 4,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    await act(async () => manager().setPendingRegenPin({ studentId: 4 }))
    await act(async () => manager().handleRegenPin())
    await act(async () => manager().clearPinView())
    expect(manager().pinView).toBeNull()
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [] })

    await reply(EVENTS.CLASS.PIN_REGENERATED, {
      studentId: 4,
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
    })
    expect(sent(EVENTS.CLASS.REGEN_PIN)).toEqual([{ studentId: 4 }])
    expect(manager().pinView?.studentId).toBe(4)
    expect(manager().pinView?.pin).toBe("🐸🐵🐔🐧")
    expect(manager().pinView?.studentName).toBe("Ada Example")
  })

  it("keeps a newer pin query ahead of a regenerated PIN", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 4,
          displayName: "Ada Example",
          firstName: "Ada",
          lastName: "Example",
          classes: [],
        },
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })
    await act(async () => manager().handleShowPin(4))
    await act(async () => manager().setPendingRegenPin({ studentId: 4 }))
    await act(async () => manager().handleRegenPin())
    await act(async () => manager().handleShowPin(2))

    await reply(EVENTS.CLASS.PIN_REGENERATED, {
      studentId: 4,
      pin: "🐸🐵🐔🐧",
      labels: ["Frog", "Monkey", "Chicken", "Penguin"],
    })
    expect(manager().pinView).toBeNull()

    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    expect(manager().pinView?.studentId).toBe(2)
    expect(manager().pinView?.studentName).toBe("Lin Example")
  })

  it.each(["success", "error"])("serializes creates around an earlier %s reply", async (earlier) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const manager = await mountHook(() => useSchuelerManager())
    await act(async () => manager().handleCreateStudent("Ada", "Alt"))
    await act(async () => manager().handleCreateStudent("Cora", "Neu"))
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toEqual([
      { displayName: "Ada Alt", firstName: "Ada", lastName: "Alt" },
    ])

    if (earlier === "success") {
      await reply(EVENTS.CLASS.STUDENT_CREATED, created(3, "Ada", "Alt", "🦊🐻🐼🐨"))
      expect(manager().pinView?.studentId).toBe(3)
    } else {
      await reply(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
    }
    await act(async () => manager().handleCreateStudent("Cora", "Neu"))
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toHaveLength(2)

    if (earlier === "success") {
      await reply(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
      await act(async () => manager().handleCreateStudent("Cora", "Neu"))
      expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toHaveLength(3)
    }
    await reply(EVENTS.CLASS.STUDENT_CREATED, created(8, "Cora", "Neu", "🐸🐵🐔🐧"))
    expect(manager().pinView?.studentName).toBe("Cora Neu")
    await act(async () => vi.advanceTimersByTime(10_000))
    expect(reconnect).not.toHaveBeenCalled()
  })

  it("settles a create when the response omits the assigned classes", async () => {
    const onCreateSucceeded = vi.fn()
    const manager = await mountHook(() => useSchuelerManager({ onCreateSucceeded }))
    await act(async () => manager().handleCreateStudent("Ada", "Alt", [4]))

    await reply(EVENTS.CLASS.STUDENT_CREATED, created(3, "Ada", "Alt", "🦊🐻🐼🐨"))
    expect(manager().pinView?.studentId).toBe(3)
    expect(manager().createPending).toBe(false)
    expect(onCreateSucceeded).toHaveBeenCalledOnce()
  })

  it("reconnects after 10 seconds before allowing another create", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const manager = await mountHook(() => useSchuelerManager())
    await act(async () => manager().handleCreateStudent("Ada"))
    await act(async () => vi.advanceTimersByTime(9_999))
    expect(reconnect).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTime(1))
    expect(reconnect).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith("errors:connection.timeout")
    await act(async () => manager().handleCreateStudent("Cora"))
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toHaveLength(1)
    await setConnected(true)
    await act(async () => manager().handleCreateStudent("Cora"))
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toHaveLength(2)
  })

  it("reconnects if the student tab unmounts with an unanswered create", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const manager = await mountHook(() => useSchuelerManager())
    await act(async () => manager().handleCreateStudent("Ada"))
    await unmount()
    await act(async () => vi.advanceTimersByTime(10_000))
    expect(reconnect).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("drops a failed create so a later create of the same name can open the dialog", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })
    await act(async () => manager().handleCreateStudent("Ada", "Alt"))
    await act(async () => manager().handleShowPin(2))
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    await reply(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
    await act(async () => manager().handleCreateStudent("Ada", "Alt"))

    await reply(
      EVENTS.CLASS.STUDENT_CREATED,
      created(9, "Ada", "Alt", "🐸🐵🐔🐧"),
    )
    expect(manager().pinView?.studentId).toBe(9)
    expect(manager().pinView?.pin).toBe("🐸🐵🐔🐧")
    expect(manager().pinView?.studentName).toBe("Ada Alt")
  })

  it("does not let a pin failure retire an in-flight create", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await act(async () => manager().handleShowPin(2))
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    await act(async () => manager().handleCreateStudent("Mia", "Neu"))
    await reply(EVENTS.CLASS.ERROR, "errors:class.studentPinFailed")

    await reply(
      EVENTS.CLASS.STUDENT_CREATED,
      created(3, "Mia", "Neu", "🐸🐵🐔🐧"),
    )
    expect(manager().pinView?.studentId).toBe(3)
    expect(manager().pinView?.studentName).toBe("Mia Neu")
  })

  it("drops creates abandoned at disconnect so a swapped reply cannot open the old PIN", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 2,
          displayName: "Lin Example",
          firstName: "Lin",
          lastName: "Example",
          classes: [],
        },
      ],
    })
    await act(async () => manager().handleCreateStudent("Ada", "Alt"))
    await setConnected(false)
    await reply(
      EVENTS.CLASS.STUDENT_CREATED,
      created(3, "Ada", "Alt", "🦊🐻🐼🐨"),
    )
    expect(manager().pinView).toBeNull()

    await setConnected(true)
    await act(async () => manager().handleShowPin(2))
    await reply(EVENTS.CLASS.STUDENT_PIN_DATA, {
      studentId: 2,
      pin: "🐶🐱🐭🐹",
      labels: ["Dog", "Cat", "Mouse", "Hamster"],
    })
    await act(async () => manager().handleCreateStudent("Ada", "Alt"))
    await reply(
      EVENTS.CLASS.STUDENT_CREATED,
      created(8, "Ada", "Alt", "🐸🐵🐔🐧"),
    )
    await reply(
      EVENTS.CLASS.STUDENT_CREATED,
      created(3, "Ada", "Alt", "🦊🐻🐼🐨"),
    )
    expect(manager().pinView?.studentId).toBe(8)
    expect(manager().pinView?.pin).toBe("🐸🐵🐔🐧")
  })

  it("renders the student's name inside PinDialog", () => {
    const html = renderToStaticMarkup(
      <PinDialog
        data={{
          studentId: 2,
          studentName: "Lin Example",
          pin: "🐶🐱🐭🐹",
          labels: ["Dog", "Cat", "Mouse", "Hamster"],
        }}
        onClose={vi.fn()}
        onRequestRegen={vi.fn()}
      />,
    )
    expect(html).toContain("Lin Example")
  })

  it("registers socket listeners and fetches lists only once when ConfigSchueler mounts", async () => {
    await mount(<ConfigSchueler />)
    await reply(EVENTS.CLASS.DATA, [{ id: 1, name: "1a" }])
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [{ id: 1, displayName: "Ada Example", classes: [{ id: 1, name: "1a" }] }],
    })

    expect(sent(EVENTS.CLASS.LIST_ALL_STUDENTS)).toHaveLength(1)
    expect(sent(EVENTS.CLASS.LIST)).toHaveLength(1)

    await reply(EVENTS.CLASS.ERROR, "errors:class.studentPinFailed")
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it("preselects the newest class with students in the print dialog", async () => {
    const container = await mount(<ConfigSchueler />)
    await reply(EVENTS.CLASS.DATA, [
      { id: 9, name: "Zebra" },
      { id: 5, name: "Adler" },
    ])
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        {
          id: 1,
          displayName: "Zoe Zebra",
          classes: [{ id: 9, name: "Zebra" }],
        },
        {
          id: 2,
          displayName: "Ann Adler",
          classes: [{ id: 5, name: "Adler" }],
        },
      ],
    })

    await clickTestId(container, "print-credentials-button")
    expect(sent(EVENTS.CLASS.GET_PINS)).toEqual([{ classId: 9 }])
  })
})
