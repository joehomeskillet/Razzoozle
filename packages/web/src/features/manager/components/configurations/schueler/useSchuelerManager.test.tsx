import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, Children, isValidElement, type ReactNode } from "react"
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
    GraduationCap: Icon,
    KeyRound: Icon,
    MoreVertical: Icon,
    Plus: Icon,
    Power: Icon,
    PowerOff: Icon,
    Printer: Icon,
    RefreshCw: Icon,
    Search: Icon,
    Trash2: Icon,
    Users: Icon,
    X: Icon,
  }
})
vi.mock("@razzoozle/web/components/ui", () => ({
  ActionFooterCompact: ({ actions }: { actions: { key: string; testId?: string; onClick: () => void }[] }) =>
    actions.map(({ key, testId, onClick }) => <button key={key} data-testid={testId} onClick={onClick} />),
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
        focus() {},
      })
      return el
    }
    return {
      ...actual,
      createDomDocument: () => {
        const doc = actual.createDomDocument()
        patchElement(doc.body)
        const origCreate = doc.createElement
        doc.createElement = (tag: string) =>
          // React reads the options of a select. The shim has none.
          Object.assign(patchElement(origCreate(tag)), tag === "select" ? { options: [] } : {})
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
vi.mock("@radix-ui/react-alert-dialog", () => {
  const Pass = ({ children }: { children: ReactNode }) => <>{children}</>
  const Trigger = ({ children }: { children: ReactNode }) => <>{children}</>
  return {
    Root: ({ open, children }: { open?: boolean; children: ReactNode }) =>
      open ? <>{children}</> : Children.map(children, child => isValidElement(child) && child.type === Trigger ? child : null),
    Trigger, Portal: Pass, Content: Pass, Title: Pass, Description: Pass, Cancel: Pass, Action: Pass,
    Overlay: () => null,
  }
})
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

  it("finds students and classes without accents and in any word order", async () => {
    const manager = await mountHook(() => useSchuelerManager())
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [
        { id: 1, displayName: "Zoé Rochat", classes: [{ id: 1, name: "Forêt 4b" }] },
        { id: 2, displayName: "Levin Frei", classes: [] },
      ],
    })
    for (const [search, ids] of [["zoe ", [1]], ["Rochat Zoé", [1]], ["foret", [1]], ["frei", [2]], ["Zoe Frei", []], [" ", [1, 2]]] as const) {
      await act(async () => manager().setSearch(search))
      expect(manager().filteredStudents.map(({ id }) => id), search).toEqual(ids)
    }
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
      { displayName: "Ada Alt", firstName: "Ada", lastName: "Alt", requestId: expect.any(String) },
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
        regenOpen={false}
        onRegenOpenChange={vi.fn()}
        onConfirmRegen={vi.fn()}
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

interface ElementProps {
  id?: string
  className?: string
  type?: string
  value?: string
  checked?: boolean
  disabled?: boolean
  onChange: (event?: unknown) => void
  onSubmit: (event: unknown) => void
  onClick: () => void
}

const propsOf = (node: Record<string, unknown>) => {
  const key = Object.keys(node).find((name) => name.startsWith("__reactProps"))
  return (key ? node[key] : {}) as ElementProps
}

const allNodes = (node: unknown): Record<string, unknown>[] => {
  if (!node || typeof node !== "object") return []
  const el = node as Record<string, unknown> & { children?: unknown[] }
  return [el, ...(el.children ?? []).flatMap(allNodes)]
}

const textOf = (node: unknown) =>
  allNodes(node)
    .flatMap((el) => [el.nodeValue, el.textContent])
    .filter((text) => typeof text === "string")
    .join(" ")

describe("creating several students", () => {
  const classA = { id: 4, name: "4a" }
  const mia = { id: 1, displayName: "Mia Muster", firstName: "Mia", lastName: "Muster", classes: [classA] }

  const openList = async () => {
    const container = await mount(<ConfigSchueler />)
    await reply(EVENTS.CLASS.DATA, [classA, { id: 5, name: "5b" }, { id: 6, name: "Old", active: false }])
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [mia] })
    await clickTestId(container, "schueler-create-many-btn")
    const field = (id: string) => propsOf(findTestId(container, `schueler-create-many-${id}`)!)
    const type = (id: string, value: string) => act(async () => field(id).onChange({ target: { value } }))
    const submit = () =>
      act(async () => {
        const form = allNodes(container).find((el) => el.tagName === "FORM")!
        void propsOf(form).onSubmit({ preventDefault() {} })
      })
    return { container, field, type, submit }
  }
  const confirm = (id: number, firstName: string, lastName: string) =>
    reply(EVENTS.CLASS.STUDENT_CREATED, {
      ...created(id, firstName, lastName, "🐸🐵🐔🐧"),
      classes: [classA],
    })

  it("creates one name after the other, marks duplicates and prints all sheets together", async () => {
    const { container, field, type, submit } = await openList()
    expect(field("submit").disabled).toBe(true)
    await type("names", "Ada Alt\n\n  Mia   Muster \nada alt\nLea von Arx")
    expect(field("submit").disabled).toBe(true)
    await type("class", "4")
    expect(field("submit").disabled).toBe(false)
    expect(textOf(container)).toContain("manager:schueler.createManyDuplicates=2")
    expect(textOf(container)).toContain("manager:schueler.createManyExisting")
    expect(textOf(container)).toContain("manager:schueler.createManyRepeated")

    await type("names", "Ada Alt\nLea von Arx")
    expect(textOf(container)).not.toContain("manager:schueler.createManyDuplicates")
    await submit()
    const requestId = expect.any(String)
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toEqual([
      { displayName: "Ada Alt", firstName: "Ada", lastName: "Alt", classIds: [4], requestId },
    ])
    await confirm(11, "Ada", "Alt")
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)[1]).toEqual(
      { displayName: "Lea von Arx", firstName: "Lea", lastName: "von Arx", classIds: [4], requestId },
    )
    await confirm(12, "Lea", "von Arx")
    expect(toast.success).not.toHaveBeenCalled()
    expect(textOf(container)).not.toContain("manager:schueler.pinTitle")
    expect(textOf(container)).toContain("manager:schueler.createManyDone=2")
    // The sorted list comes from the server.
    expect(sent(EVENTS.CLASS.LIST_ALL_STUDENTS)).toHaveLength(2)

    await clickTestId(container, "schueler-create-many-print")
    expect(sent(EVENTS.CLASS.GET_PINS)).toEqual([{ classId: 4 }])
    expect(propsOf(findTestId(container, "print-scope-selected")!).checked).toBe(true)
    const sheets = allNodes(container).filter((el) =>
      propsOf(el).className?.startsWith("print-sheet"))
    expect(sheets.map((sheet) => textOf(sheet))).toEqual([
      expect.stringContaining("Lea von Arx"),
      expect.stringContaining("Ada Alt"),
    ])
  })

  it("prints the PIN of every created student in one job", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    const { container, type, submit } = await openList()
    await type("class", "4")
    await type("names", "Ada Alt\nLea von Arx")
    await submit()
    await confirm(11, "Ada", "Alt")
    await confirm(12, "Lea", "von Arx")
    await clickTestId(container, "schueler-create-many-print")

    const sheets = () =>
      allNodes(container)
        .filter((el) => propsOf(el).className?.startsWith("print-sheet"))
        .map((sheet) => textOf(sheet))
    const printed: string[][] = []
    Object.assign(window, {
      print: () => printed.push(sheets()),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    const printButton = () =>
      allNodes(container)
        .filter((el) => el.tagName === "BUTTON" && textOf(el).includes("manager:schueler.printCredentials"))
        .map(propsOf)
        .at(-1)!
    expect(printButton().disabled).toBe(true)
    await reply(EVENTS.CLASS.PINS_DATA, {
      classId: 4,
      pins: [
        { studentId: 1, pin: "🐶🐭🐹🐰", active: true },
        { studentId: 11, pin: "🐸🐵🐔🐧", active: true },
        { studentId: 12, pin: "🦊🐻🐼🐨", active: true },
      ],
    })
    expect(printButton().disabled).toBe(false)
    await act(async () => printButton().onClick())
    await act(async () => vi.advanceTimersByTime(100))

    expect(printed).toHaveLength(1)
    const [lea, ada] = printed[0]!
    expect(printed[0]).toHaveLength(2)
    for (const text of ["Lea von Arx", "🦊", "🐻", "🐼", "🐨"]) expect(lea).toContain(text)
    for (const text of ["Ada Alt", "🐸", "🐵", "🐔", "🐧"]) expect(ada).toContain(text)
  })

  it("prints nobody instead of the class when the created student left it meanwhile", async () => {
    const { container, type, submit } = await openList()
    await type("class", "4")
    await type("names", "Ada Alt")
    await submit()
    await confirm(11, "Ada", "Alt")
    await clickTestId(container, "schueler-create-many-print")

    // Another tab took the student out of the class. The reconnect loads the new list.
    await setConnected(false)
    await setConnected(true)
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [mia, { ...created(11, "Ada", "Alt", ""), classes: [] }],
    })
    await reply(EVENTS.CLASS.PINS_DATA, {
      classId: 4, pins: [{ studentId: 1, pin: "🐶🐭🐹🐰", active: true }],
    })

    expect(propsOf(findTestId(container, "print-scope-selected")!).checked).toBe(true)
    expect(allNodes(container).filter((el) => propsOf(el).className?.startsWith("print-sheet"))).toEqual([])
    const print = allNodes(container)
      .filter((el) => el.tagName === "BUTTON" && textOf(el).includes("manager:schueler.printCredentials"))
      .map(propsOf)
      .at(-1)!
    expect(print.disabled).toBe(true)
    expect(textOf(container)).toContain("manager:schueler.printSelectionEmpty")

    // Only the teacher widens the scope.
    await act(async () => propsOf(findTestId(container, "print-scope-active")!).onChange({ target: { value: "active" } }))
    expect(allNodes(container).filter((el) => propsOf(el).className?.startsWith("print-sheet"))).toHaveLength(1)
  })

  const closeDialog = (container: unknown) =>
    act(async () => allNodes(container)
      .filter((el) => el.tagName === "BUTTON" && /common:(cancel|close)/.test(textOf(el)))
      .map(propsOf)
      .at(-1)!
      .onClick())

  it.each([1, 0])("keeps the rest of a list after printing or closing (%i created)", async (count) => {
    const { container, field, type, submit } = await openList()
    await type("class", "4")
    await type("names", "Ada Alt\nBea Neu\nCem Gut")
    await submit()
    if (count) await confirm(11, "Ada", "Alt")
    await reply(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
    const rest = count ? "Bea Neu\nCem Gut" : "Ada Alt\nBea Neu\nCem Gut"
    expect(field("names").value).toBe(rest)

    if (count) await clickTestId(container, "schueler-create-many-print")
    await closeDialog(container)
    expect(findTestId(container, "schueler-create-many-names")).toBeUndefined()

    await clickTestId(container, "schueler-create-many-btn")
    expect(field("names").value).toBe(rest)
    expect(field("class").value).toBe("4")
    await submit()
    const names = rest.split("\n").map((name) => name.split(" ") as [string, string])
    for (const [index, name] of names.entries()) await confirm(20 + index, ...name)
    expect(textOf(container)).toContain("manager:schueler.createManyDone=3")

    // The finished list makes room for the next one.
    await closeDialog(container)
    await clickTestId(container, "schueler-create-many-btn")
    expect(field("names").value).toBe("")
    expect(textOf(container)).not.toContain("manager:schueler.createManyDone")
  })

  it("drops the rest of a list only after a confirmation", async () => {
    const { container, field, type, submit } = await openList()
    expect(findTestId(container, "schueler-create-many-discard")).toBeUndefined()
    await type("names", "Ada Alt\nBea Neu")
    // A typed list survives closing, so it needs its way out before it is sent.
    expect(findTestId(container, "schueler-create-many-discard")).toBeDefined()
    await type("class", "4")
    await submit()
    await confirm(11, "Ada", "Alt")
    await reply(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")

    await clickTestId(container, "schueler-create-many-discard")
    expect(field("names").value).toBe("Bea Neu")
    const confirmButton = allNodes(container)
      .filter((el) => el.tagName === "BUTTON" && textOf(el).includes("manager:editor.discard"))
      .map(propsOf)
      .at(-1)!
    await act(async () => confirmButton.onClick())
    expect(field("names").value).toBe("")
    expect(field("class").disabled).toBe(false)
    expect(textOf(container)).not.toContain("manager:schueler.createManyDone")
  })

  it("repeats a student with the same request id when the reply was lost", async () => {
    const { container, field, type, submit } = await openList()
    await type("class", "4")
    await type("names", "Ada Alt\nAda Alt")
    await submit()
    // The server stored the first student, but the connection broke before its reply.
    await setConnected(false)
    await setConnected(true)
    await reply(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [mia, { ...created(11, "Ada", "Alt", ""), classes: [classA] }],
    })
    expect(field("names").value).toBe("Ada Alt\nAda Alt")
    // That is the student being repeated, not a double name to take out.
    expect(textOf(container)).not.toContain("manager:schueler.createManyExisting")

    await submit()
    await confirm(11, "Ada", "Alt")
    await confirm(12, "Ada", "Alt")
    const ids = sent(EVENTS.CLASS.CREATE_STUDENT).map((payload) => (payload as { requestId: string }).requestId)
    expect(ids).toHaveLength(3)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
    expect(textOf(container)).toContain("manager:schueler.createManyDone=2")
    await clickTestId(container, "schueler-create-many-print")
    const sheets = allNodes(container).filter((el) => propsOf(el).className?.startsWith("print-sheet"))
    expect(sheets).toHaveLength(2)
  })

  it.each([1, 0])("never moves the rest of a list to another class (%i confirmed)", async (confirmed) => {
    const { container, field, type, submit } = await openList()
    await type("class", "4")
    await type("names", "Ada Alt\nBea Neu")
    await submit()
    if (confirmed) await confirm(11, "Ada", "Alt")
    await setConnected(false)
    await setConnected(true)
    const before = sent(EVENTS.CLASS.CREATE_STUDENT).length
    // Only one other class is still active. It must not become the target.
    await reply(EVENTS.CLASS.DATA, [{ ...classA, active: false }, { id: 5, name: "5b" }])
    expect(field("class").value).toBe("4")
    expect(field("submit").disabled).toBe(true)
    expect(textOf(container)).toContain("manager:schueler.createManyClassGone")
    await submit()
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toHaveLength(before)

    await reply(EVENTS.CLASS.DATA, [classA, { id: 5, name: "5b" }])
    expect(textOf(container)).not.toContain("manager:schueler.createManyClassGone")
    await submit()
    expect(sent(EVENTS.CLASS.CREATE_STUDENT).at(-1)).toMatchObject({
      firstName: confirmed ? "Bea" : "Ada",
      classIds: [4],
    })
  })

  it("prints the created students of a class that is no longer active", async () => {
    const { container, type, submit } = await openList()
    await type("class", "4")
    await type("names", "Ada Alt\nBea Neu")
    await submit()
    await confirm(11, "Ada", "Alt")
    await reply(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
    await reply(EVENTS.CLASS.DATA, [{ ...classA, active: false }, { id: 5, name: "5b" }])
    await clickTestId(container, "schueler-create-many-print")
    expect(sent(EVENTS.CLASS.GET_PINS)).toEqual([{ classId: 4 }])
  })

  it.each(["error", "disconnect"])("keeps the names that were not created after an %s", async (reason) => {
    const { container, field, type, submit } = await openList()
    await type("class", "4")
    await type("names", "Ada Alt\nBea Neu\nCem Gut")
    await submit()
    await confirm(11, "Ada", "Alt")
    if (reason === "error") await reply(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
    else await setConnected(false)

    expect(field("names").value).toBe("Bea Neu\nCem Gut")
    expect(textOf(container)).toContain("manager:schueler.createManyDone=1")
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toHaveLength(2)
    await setConnected(true)
    await submit()
    await confirm(12, "Bea", "Neu")
    await confirm(13, "Cem", "Gut")
    expect(textOf(container)).toContain("manager:schueler.createManyDone=3")
  })

  it("takes 40 names at once and refuses 41", async () => {
    const { container, field, type } = await openList()
    await type("class", "4")
    const names = Array.from({ length: 41 }, (_, i) => `Kind ${i}`)
    await type("names", names.slice(1).join("\n"))
    expect(field("submit").disabled).toBe(false)
    await type("names", names.join("\n"))
    expect(field("submit").disabled).toBe(true)
    expect(textOf(container)).toContain("manager:schueler.createManyTooMany=41")
  })

  it("offers the classes of the last student again and drops a deleted one", async () => {
    const container = await mount(<ConfigSchueler />)
    await reply(EVENTS.CLASS.DATA, [classA, { id: 5, name: "5b" }])
    const boxes = () =>
      allNodes(container)
        .filter((el) => el.tagName === "INPUT" && propsOf(el).type === "checkbox")
        .map((el) => propsOf(el))
    const createOne = async (id: number, firstName: string) => {
      const input = allNodes(container).find((el) => propsOf(el).id === "schueler-create-first-name")!
      await act(async () => propsOf(input).onChange({ target: { value: firstName } }))
      await act(async () =>
        propsOf(allNodes(container).find((el) => el.tagName === "FORM")!).onSubmit({ preventDefault() {} }))
      await reply(EVENTS.CLASS.STUDENT_CREATED, {
        ...created(id, firstName, "", "🐸🐵🐔🐧"),
        lastName: null,
      })
    }
    await clickTestId(container, "schueler-create-btn")
    await act(async () => boxes()[0].onChange())
    await act(async () => boxes()[1].onChange())
    await createOne(11, "Ada")
    await reply(EVENTS.CLASS.DATA, [{ id: 5, name: "5b" }])
    await clickTestId(container, "schueler-create-btn")
    // The list below the dialog has its own boxes.
    const inDialog = boxes().slice(-1)
    expect(inDialog.map((box) => box.checked)).toEqual([true])
    await createOne(12, "Bea")
    expect(sent(EVENTS.CLASS.CREATE_STUDENT)).toEqual([
      expect.objectContaining({ firstName: "Ada", classIds: [4, 5] }),
      expect.objectContaining({ firstName: "Bea", classIds: [5] }),
    ])
  })
})
